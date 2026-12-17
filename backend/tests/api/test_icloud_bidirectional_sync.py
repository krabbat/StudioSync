"""CalDAV regression coverage: recurring import, matching, idempotence and edits."""
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.utils import timezone
from icalendar import Calendar, Event

from apps.lessons.icloud_sync import LOCAL_TZ, _expand, sync_icloud_user
from apps.lessons.models import Lesson, ICloudCalendarSeries, ICloudCalendarOccurrence

CALENDAR_URL = "https://p12-caldav.icloud.com/abc/calendars/unterricht/"
EVENT_URL = CALENDAR_URL + "weekly.ics"


def _ical(start, *, count=3, student_name="Student Test", moved=False):
    result = Calendar()
    result.add("prodid", "-//MUSart tests//DE")
    result.add("version", "2.0")
    master = Event()
    master.add("uid", "recurring-test-123@example.org")
    master.add("dtstamp", start)
    master.add("dtstart", start)
    master.add("dtend", start + timedelta(minutes=45))
    master.add("summary", student_name + " – Klavier")
    master.add("rrule", {"freq": "weekly", "count": count})
    result.add_component(master)
    if moved:
        exception = Event()
        exception.add("uid", "recurring-test-123@example.org")
        exception.add("recurrence-id", start + timedelta(days=7))
        exception.add("dtstart", start + timedelta(days=7, hours=2))
        exception.add("dtend", start + timedelta(days=7, hours=2, minutes=45))
        exception.add("summary", student_name + " – verschoben")
        result.add_component(exception)
    return result.to_ical().decode("utf-8")


def _remote(raw):
    remote = MagicMock()
    remote.url = EVENT_URL
    remote.data = raw
    remote.load.side_effect = lambda: None
    return remote


def _connect_mock(remote):
    calendar = MagicMock()
    calendar.url = CALENDAR_URL
    calendar.get_display_name.return_value = "MUSart Unterricht"
    client = MagicMock()
    client.principal.return_value.calendars.return_value = [calendar]
    client.calendar.return_value.events.return_value = [remote]
    # A local lesson that is moved away from a conflict can be exported to iCloud.
    # Fake that server creation with a valid event rather than an empty MagicMock.
    def create_event(content):
        result = _remote(content)
        result.url = CALENDAR_URL + "export-" + str(len(content)) + ".ics"
        return result
    client.calendar.return_value.save_event.side_effect = create_event
    context = MagicMock()
    context.__enter__.return_value = client
    return context


@pytest.mark.django_db
def test_weekly_icloud_series_is_imported_without_duplicates(
    admin_user, studio, student, teacher
):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        first = sync_icloud_user(admin_user)
        second = sync_icloud_user(admin_user)
    assert first["imported"] == 3
    assert second["imported"] == 0
    assert Lesson.objects.filter(studio=studio, student=student).count() == 3
    assert ICloudCalendarSeries.objects.count() == 1
    assert ICloudCalendarOccurrence.objects.count() == 3


@pytest.mark.django_db
def test_ambiguous_icloud_title_waits_for_student_assignment(
    admin_user, studio, student, teacher
):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now() + timedelta(days=3)
    remote = _remote(_ical(start, student_name="Unbekannt"))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        result = sync_icloud_user(admin_user)
    assert result["unassigned"] == 1
    assert Lesson.objects.count() == 0
    record = ICloudCalendarSeries.objects.get()
    assert record.student is None
    assert record.last_error == "Schüler zuordnen"


def test_one_occurrence_can_move_without_shifting_whole_apple_series():
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    expanded = _expand(_ical(start, moved=True))
    assert len(expanded) == 3
    assert expanded[0]["start"] == start
    assert expanded[1]["start"] == start + timedelta(days=7, hours=2)
    assert expanded[2]["start"] == start + timedelta(days=14)


@pytest.mark.django_db
def test_local_single_occurrence_change_is_pushed_as_exception(
    admin_user, studio, student, teacher
):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start))
    context = _connect_mock(remote)
    with patch("apps.lessons.icloud_sync._connect", return_value=context):
        sync_icloud_user(admin_user)
        second = Lesson.objects.order_by("scheduled_start")[1]
        second.scheduled_start += timedelta(hours=2)
        second.scheduled_end += timedelta(hours=2)
        second.save(update_fields=["scheduled_start", "scheduled_end"])
        stats = sync_icloud_user(admin_user)
    assert stats["exported"] == 1
    parsed = Calendar.from_ical(remote.data)
    exceptions = [part for part in parsed.walk("VEVENT") if part.get("RECURRENCE-ID")]
    assert len(exceptions) == 1
    assert exceptions[0]["DTSTART"].dt == second.scheduled_start.astimezone(
        exceptions[0]["DTSTART"].dt.tzinfo
    )


@pytest.mark.django_db
def test_collision_names_exact_blocking_lesson_and_clears_after_rebooking(
    admin_user, studio, student, teacher
):
    """A weekly import must identify the OTHER student and the actual time."""
    from apps.core.models import Student, User

    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com",
        "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])

    # A different pupil of the same teacher already occupies the iCloud slot.
    other_user = User.objects.create_user(
        email="other@test.com", password=None,
        role="student", first_name="Lina", last_name="Becker",
    )
    other_student = Student.objects.create(
        user=other_user, studio=studio, primary_teacher=teacher, instrument="Gitarre"
    )
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    blocker = Lesson(
        studio=studio, teacher=teacher, student=other_student,
        scheduled_start=start, scheduled_end=start + timedelta(minutes=45),
        lesson_type="private", status="scheduled",
    )
    Lesson.objects.bulk_create([blocker])  # no notification signal
    remote = _remote(_ical(start, count=1))

    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        first = sync_icloud_user(admin_user)
        series = ICloudCalendarSeries.objects.get()
        assert first["conflicts"] == 1
        assert "Terminkollision:" in series.last_error
        assert "Lina Becker" in series.last_error
        assert start.astimezone(LOCAL_TZ).strftime("%d.%m.%Y") in series.last_error
        assert "Lehrkraft bereits belegt" in series.last_error

        # The original blocker is moved to a different time.
        Lesson.objects.filter(pk=blocker.pk).update(
            scheduled_start=start + timedelta(hours=3),
            scheduled_end=start + timedelta(hours=3, minutes=45),
        )
        second = sync_icloud_user(admin_user)

    series.refresh_from_db()
    assert second["conflicts"] == 0
    assert second["imported"] == 1
    assert series.last_error == ""
    assert Lesson.objects.filter(student=student, scheduled_start=start).count() == 1


@pytest.mark.django_db
def test_old_collision_error_does_not_block_studiosync_move(
    admin_user, studio, student, teacher
):
    """A local move must export even after an earlier stored collision warning."""
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com",
        "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start, count=2))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        first = sync_icloud_user(admin_user)
        assert first["imported"] == 2

        lesson = Lesson.objects.filter(student=student).order_by("scheduled_start").first()
        Lesson.objects.filter(pk=lesson.pk).update(
            scheduled_start=lesson.scheduled_start + timedelta(hours=2),
            scheduled_end=lesson.scheduled_end + timedelta(hours=2),
        )
        ICloudCalendarSeries.objects.update(last_error="Terminkollision: veralteter Hinweis")
        second = sync_icloud_user(admin_user)

    series = ICloudCalendarSeries.objects.get()
    assert series.last_error == ""
    assert second["exported"] == 1
    assert second["conflicts"] == 0


@pytest.mark.django_db
def test_local_cancellation_reason_does_not_recolour_another_icloud_lesson(
    admin_user, studio, student, teacher,
):
    """Cancelling one linked occurrence must not modify a sibling's status."""
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com",
        "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start, count=2))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        first = sync_icloud_user(admin_user)
        assert first["imported"] == 2

        edited, untouched = list(
            Lesson.objects.filter(studio=studio).order_by("scheduled_start")
        )
        reason = "Schüler musste den Unterricht wegen Krankheit absagen."
        Lesson.objects.filter(pk=edited.pk).update(
            status="cancelled", cancellation_reason=reason,
        )
        second = sync_icloud_user(admin_user)
        assert second["exported"] == 1
        assert second["conflicts"] == 0

        # A later automatic sync must preserve both the reason and the
        # neighbouring lesson's original status/colour.
        third = sync_icloud_user(admin_user)
        assert third["conflicts"] == 0
        edited.refresh_from_db()
        untouched.refresh_from_db()

    assert edited.status == "cancelled"
    assert edited.cancellation_reason == reason
    assert untouched.status == "scheduled"
    assert untouched.cancellation_reason == ""


def _apple_group_event(start, title, description, *, count=1, location=""):
    cal = Calendar()
    cal.add("prodid", "-//MUSart calendar notes tests//DE")
    cal.add("version", "2.0")
    event = Event()
    event.add("uid", "apple-native-group@example.org")
    event.add("dtstamp", start)
    event.add("dtstart", start)
    event.add("dtend", start + timedelta(minutes=45))
    event.add("summary", title)
    event.add("description", description)
    if location:
        event.add("location", location)
    if count > 1:
        event.add("rrule", {"freq": "weekly", "count": count})
    cal.add_component(event)
    return cal.to_ical().decode("utf-8")


def _apple_group_fixture(studio, student, *, family=True):
    from apps.core.models import Family, TeachingGroup, Student, User
    student.user.first_name = "Anna Maria"
    student.user.save(update_fields=["first_name"])
    student.instrument = "Gitarre"
    student.save(update_fields=["instrument"])
    user = User.objects.create_user(email="apple-group-member@example.org", password="Test123456!",
                                    role="student", first_name="Max", last_name="Beispiel")
    second = Student.objects.create(studio=studio, user=user, instrument="Gitarre")
    if family:
        source = Family.objects.create(studio=studio, name="Familie Beispiel", ha_zone_entity_id="Familie Beispiel")
        Student.objects.filter(pk__in=[student.pk, second.pk]).update(family=source)
    else:
        source = TeachingGroup.objects.create(studio=studio, name="Gitarrengruppe")
        source.members.set([student, second])
    return source, second


@pytest.mark.django_db
@pytest.mark.parametrize("family,count", [(True, 1), (True, 3), (False, 1)])
def test_apple_native_group_import(admin_user, studio, student, teacher, family, count):
    from apps.lessons.icloud_sync import _import_series, _ical_for_lesson
    source, second = _apple_group_fixture(studio, student, family=family)
    start = timezone.now() + timedelta(days=3)
    remote = _remote(_apple_group_event(start, str(source), "Gitarre\nAnna Maria, Max\nNeue Stücke",
                                      count=count, location="Musikraum"))
    stats = {"imported":0,"exported":0,"cancelled":0,"unassigned":0,"conflicts":0}
    series = _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    assert not series.last_error, series.last_error
    assert stats["imported"] == count
    assert Lesson.objects.count() == count
    for lesson in Lesson.objects.all():
        assert lesson.lesson_type == "group"
        assert lesson.student_id is None
        assert lesson.summary == "Neue Stücke"
        assert lesson.group_ha_zone == ("" if family else "Musikraum")
        assert set(lesson.participants.values_list("student_id", flat=True)) == {student.pk, second.pk}
        assert set(lesson.participants.values_list("first_name_snapshot", flat=True)) == {"Anna Maria", "Max"}
        assert set(lesson.participants.values_list("instrument_snapshot", flat=True)) == {"Gitarre"}
        event = Calendar.from_ical(_ical_for_lesson(lesson)).walk("VEVENT")[0]
        lines = str(event["DESCRIPTION"]).splitlines()
        assert lines[0] == "Gitarre"
        assert set(lines[1].split(", ")) == {"Anna Maria", "Max"}
        assert lines[2] == "Neue Stücke"
    _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    assert stats["imported"] == count
    assert Lesson.objects.count() == count


@pytest.mark.django_db
@pytest.mark.parametrize("notes", ["Gitarre", "Gitarre\nAnna Maria, Unbekannt", "Klavier\nAnna Maria, Max"])
def test_invalid_apple_group_notes_do_not_create_appointments(admin_user, studio, student, teacher, notes):
    from apps.lessons.icloud_sync import _import_series
    source, _ = _apple_group_fixture(studio, student)
    remote = _remote(_apple_group_event(timezone.now()+timedelta(days=3), str(source), notes))
    stats = {"imported":0,"exported":0,"cancelled":0,"unassigned":0,"conflicts":0}
    series = _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    assert series.last_error
    assert stats["unassigned"] == 1
    assert not Lesson.objects.exists()


@pytest.mark.django_db
def test_apple_group_note_edits_preserve_occurrence_identity(admin_user, studio, student, teacher):
    from apps.lessons.icloud_sync import _import_series
    from apps.core.models import Student, User
    source, second = _apple_group_fixture(studio, student)
    third_user = User.objects.create_user(email="third-apple-member@example.org",password="Test123456!",role="student",first_name="Tom",last_name="Beispiel")
    third = Student.objects.create(studio=studio,user=third_user,family=source,instrument="Gitarre")
    start = timezone.now() + timedelta(days=3)
    remote = _remote(_apple_group_event(start, str(source), "Gitarre\nAnna Maria, Max"))
    stats = {"imported":0,"exported":0,"cancelled":0,"unassigned":0,"conflicts":0}
    _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    lesson = Lesson.objects.get()
    old_id = lesson.pk
    remote.data = _apple_group_event(start, str(source), "Gitarre\nAnna Maria, Tom\nGeändert")
    series = _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    assert not series.last_error, series.last_error
    lesson.refresh_from_db()
    assert lesson.pk == old_id and Lesson.objects.count() == 1
    assert set(lesson.participants.values_list("student_id",flat=True)) == {student.pk,third.pk}
    assert lesson.summary == "Geändert"
    lesson.status = "completed"
    lesson.save(update_fields=["status"])
    # Finish the prior local change through a fresh sync before another Apple edit.
    _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    from apps.lessons.icloud_sync import _push_changes
    _push_changes(series,remote,stats)
    remote.data = _apple_group_event(start, str(source), "Gitarre\nAnna Maria, Max")
    _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    lesson.refresh_from_db()
    assert lesson.status == "completed"
    assert set(lesson.participants.values_list("student_id",flat=True)) == {student.pk,third.pk}


@pytest.mark.django_db
def test_apple_group_recurrence_override_has_own_participants(admin_user, studio, student, teacher):
    from apps.lessons.icloud_sync import _import_series, _push_changes
    from apps.core.models import Student, User
    source, second = _apple_group_fixture(studio, student)
    third_user = User.objects.create_user(email="third-override@example.org",password="Test123456!",role="student",first_name="Tom",last_name="Beispiel")
    third = Student.objects.create(studio=studio,user=third_user,family=source,instrument="Gitarre")
    start = timezone.now().replace(microsecond=0) + timedelta(days=3)
    cal = Calendar.from_ical(_apple_group_event(start, str(source), "Gitarre\nAnna Maria, Max", count=2))
    master = cal.walk("VEVENT")[0]
    override = Event()
    override.add("uid", str(master["UID"]))
    override.add("dtstamp", start)
    override.add("recurrence-id", start + timedelta(days=7))
    override.add("dtstart", start + timedelta(days=7))
    override.add("dtend", start + timedelta(days=7,minutes=45))
    override.add("summary", str(source))
    override.add("description", "Gitarre\nAnna Maria, Tom\nVertretung")
    cal.add_component(override)
    remote = _remote(cal.to_ical().decode("utf-8"))
    stats = {"imported":0,"exported":0,"cancelled":0,"unassigned":0,"conflicts":0}
    series = _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    assert not series.last_error, series.last_error
    one, two = Lesson.objects.order_by("scheduled_start")
    assert set(one.participants.values_list("student_id",flat=True)) == {student.pk, second.pk}
    assert set(two.participants.values_list("student_id",flat=True)) == {student.pk, third.pk}
    assert two.summary == "Vertretung"
    two.summary = "Neuer Kommentar"
    two.save(update_fields=["summary"])
    series = _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    _push_changes(series, remote, stats)
    changed = [e for e in Calendar.from_ical(remote.data).walk("VEVENT") if e.get("RECURRENCE-ID")][0]
    assert str(changed["DESCRIPTION"]) == "Gitarre\nAnna Maria, Tom\nNeuer Kommentar"


@pytest.mark.django_db
@pytest.mark.parametrize("family", [True, False])
@pytest.mark.parametrize("prefixed", [True, False])
def test_group_title_prefix_for_existing_and_apple_created_appointments(admin_user, studio, student, teacher, family, prefixed):
    from apps.lessons.group_titles import group_title
    from apps.lessons.icloud_sync import _import_series, _ical_for_lesson
    from apps.lessons.serializers import LessonListSerializer
    source, _ = _apple_group_fixture(studio, student, family=family)
    source.name = "Koßagk" if family else "Minis"
    source.save(update_fields=["name"])
    expected = "Familie Koßagk" if family else "Gruppe Minis"
    title = expected if prefixed else source.name
    remote = _remote(_apple_group_event(timezone.now()+timedelta(days=3), title, "Gitarre\nAnna Maria, Max"))
    stats = {"imported":0,"exported":0,"cancelled":0,"unassigned":0,"conflicts":0}
    series = _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    assert not series.last_error, series.last_error
    lesson = Lesson.objects.get()
    assert LessonListSerializer(lesson).data["student_name"] == expected
    assert LessonListSerializer(lesson).data["group_name_snapshot"] == expected
    event = Calendar.from_ical(_ical_for_lesson(lesson)).walk("VEVENT")[0]
    assert str(event["SUMMARY"]) == expected
    assert group_title(expected, family=family) == expected
    assert source.name == ("Koßagk" if family else "Minis")
    _import_series(admin_user, studio, CALENDAR_URL, remote, stats)
    assert Lesson.objects.count() == 1


@pytest.mark.django_db
def test_apple_shift_mail_once_for_moved_occurrence(admin_user, studio, student, teacher):
    from apps.lessons.models import LessonShiftMail
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    studio.settings = {**(studio.settings or {}), "lesson_shift_email_enabled": True}
    studio.save(update_fields=["settings"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)), \
         patch("apps.lessons.shift_mail.recipients", return_value=[(student.user, "valid@example.org")]):
        sync_icloud_user(admin_user)
        assert not LessonShiftMail.objects.exists()
        remote.data = _ical(start, moved=True)
        sync_icloud_user(admin_user)
        sync_icloud_user(admin_user)
    assert LessonShiftMail.objects.count() == 1
    assert LessonShiftMail.objects.get().lesson.scheduled_start == start + timedelta(days=7, hours=2)


@pytest.mark.django_db
def test_apple_standalone_move_keeps_lesson_identity(admin_user, studio, student, teacher):
    from apps.lessons.models import LessonShiftMail
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    studio.settings = {**(studio.settings or {}), "lesson_shift_email_enabled": True}
    studio.save(update_fields=["settings"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    def single(dt):
        cal = Calendar.from_ical(_ical(dt, count=1))
        del cal.walk("VEVENT")[0]["RRULE"]
        return cal.to_ical().decode("utf-8")
    remote = _remote(single(start))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)), \
         patch("apps.lessons.shift_mail.recipients", return_value=[(student.user, "valid@example.org")]):
        sync_icloud_user(admin_user)
        pk = Lesson.objects.get().pk
        remote.data = single(start + timedelta(hours=2))
        sync_icloud_user(admin_user)
        sync_icloud_user(admin_user)
    lesson = Lesson.objects.get()
    assert lesson.pk == pk
    assert lesson.scheduled_start == start + timedelta(hours=2)
    assert LessonShiftMail.objects.count() == 1


@pytest.mark.django_db
@pytest.mark.parametrize("same_occurrence", [False, True])
def test_concurrent_edits_only_conflict_for_same_occurrence(
    admin_user, studio, student, teacher, same_occurrence,
):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        assert sync_icloud_user(admin_user)["imported"] == 3
        first, second, third = Lesson.objects.order_by("scheduled_start")
        local = second if same_occurrence else first
        local_start = local.scheduled_start + timedelta(hours=1)
        Lesson.objects.filter(pk=local.pk).update(
            scheduled_start=local_start,
            scheduled_end=local_start + timedelta(minutes=45),
        )
        remote.data = _ical(start, moved=True)
        stats = sync_icloud_user(admin_user)
    local.refresh_from_db()
    second.refresh_from_db()
    assert local.scheduled_start == local_start
    assert Lesson.objects.count() == 3
    if same_occurrence:
        assert stats["conflicts"] == 1
        assert stats["exported"] == 0
    else:
        assert stats["conflicts"] == 0
        assert stats["exported"] == 1
        assert second.scheduled_start == start + timedelta(days=7, hours=2)
        assert not ICloudCalendarSeries.objects.get().last_error


@pytest.mark.django_db
def test_local_completion_does_not_block_apple_move_of_other_occurrence(
    admin_user, studio, student, teacher,
):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        assert sync_icloud_user(admin_user)["imported"] == 3
        first, second, third = Lesson.objects.order_by("scheduled_start")
        Lesson.objects.filter(pk=first.pk).update(status="completed")
        remote.data = _ical(start, moved=True)
        stats = sync_icloud_user(admin_user)
    first.refresh_from_db()
    second.refresh_from_db()
    assert first.status == "completed"
    assert second.scheduled_start == start + timedelta(days=7, hours=2)
    assert stats["conflicts"] == 0
    assert not ICloudCalendarSeries.objects.get().last_error


def test_delete_notice_hides_only_matching_calendar_error():
    from types import SimpleNamespace
    from apps.core.views.icloud_sync import _notice_key, _deleted_notice_key, _notice_fields

    series = SimpleNamespace(
        title="Student Test", last_error="Terminkollision", remote_hash="revision",
        student_id=None, group_booking={}, dismissed_notice="",
    )
    assert _notice_fields(series)["error"] == "Terminkollision"
    series.dismissed_notice = _notice_key(series)
    assert _notice_fields(series)["dismissed"] is True
    series.dismissed_notice = _deleted_notice_key(series)
    hidden = _notice_fields(series)
    assert hidden["error"] == ""
    assert hidden["dismissed"] is False
    assert hidden["requires_assignment"] is False
    assert series.last_error == "Terminkollision"
    series.last_error = "Schüler zuordnen"
    assert _notice_fields(series)["requires_assignment"] is True
    assert _notice_fields(series)["error"] == "Schüler zuordnen"


def test_delete_notice_updates_only_notice_fingerprint_and_rejects_stale_request():
    from types import SimpleNamespace
    from apps.core.views.icloud_sync import ICloudSeriesNoticeView, _notice_key, _deleted_notice_key

    series = SimpleNamespace(
        pk="series", studio="studio", title="Student Test", last_error="Terminkollision",
        remote_hash="revision", student_id=None, group_booking={}, dismissed_notice="",
    )
    request = SimpleNamespace(user="owner", data={"action": "delete", "notice_key": "stale"})
    with patch("apps.core.views.icloud_sync._studio", return_value="studio"), \
         patch("apps.core.views.icloud_sync.ICloudCalendarSeries.objects.filter") as query, \
         patch("apps.core.views.icloud_sync._series_payload", return_value={"series": []}):
        query.return_value.first.return_value = series
        query.return_value.update.return_value = 1
        assert ICloudSeriesNoticeView().post(request, "series").status_code == 409
        query.return_value.update.assert_not_called()
        request.data["notice_key"] = _notice_key(series)
        assert ICloudSeriesNoticeView().post(request, "series").status_code == 200
        query.return_value.update.assert_called_once_with(dismissed_notice=_deleted_notice_key(series))
        assert query.call_args.kwargs["last_error"] == "Terminkollision"
        assert query.call_args.kwargs["user"] == "owner"
        assert series.last_error == "Terminkollision"


def test_identical_move_with_local_utc_and_apple_berlin_timezone():
    from datetime import datetime, timezone as utc
    from types import SimpleNamespace
    from apps.lessons.icloud_sync import _same_remote_move

    old_start = datetime(2026, 12, 18, 15, 0, tzinfo=LOCAL_TZ)
    new_start = datetime(2026, 12, 17, 18, 15, tzinfo=LOCAL_TZ)
    previous = {"rid": "2026-12-18T14:00:00+00:00", "start": old_start,
                "end": old_start + timedelta(minutes=45), "title": "Student Test",
                "location": "Music room", "description": "Klavier", "cancelled": False,
                "structured_notes": False, "online_marker": None}
    incoming = {**previous, "start": new_start, "end": new_start + timedelta(minutes=45)}
    lesson = SimpleNamespace(
        status="scheduled", scheduled_start=new_start.astimezone(utc.utc),
        scheduled_end=(new_start + timedelta(minutes=45)).astimezone(utc.utc),
    )
    link = SimpleNamespace(lesson=lesson)
    assert _same_remote_move(link, previous, incoming)
    assert not _same_remote_move(link, previous, {**incoming, "description": "New notes"})
    assert not _same_remote_move(link, previous, {**incoming, "cancelled": True})
    assert not _same_remote_move(link, previous, {**incoming, "end": new_start + timedelta(minutes=30)})
    lesson.scheduled_start += timedelta(minutes=15)
    assert not _same_remote_move(link, previous, incoming)


@pytest.mark.django_db
def test_same_move_on_both_calendars_clears_previous_conflict(admin_user, studio, student, teacher):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    remote = _remote(_ical(start))
    with patch("apps.lessons.icloud_sync._connect", return_value=_connect_mock(remote)):
        assert sync_icloud_user(admin_user)["imported"] == 3
        lesson = Lesson.objects.order_by("scheduled_start")[1]
        new_start = start + timedelta(days=6, hours=3, minutes=15)
        Lesson.objects.filter(pk=lesson.pk).update(
            scheduled_start=new_start, scheduled_end=new_start + timedelta(minutes=45),
        )
        ICloudCalendarSeries.objects.update(last_error="Konflikt: Termin wurde gleichzeitig in Apple und StudioSync geändert.")
        cal = Calendar.from_ical(_ical(start, moved=True))
        master, override = cal.walk("VEVENT")
        override["SUMMARY"] = master["SUMMARY"]
        del override["DTSTART"]
        override.add("dtstart", new_start)
        del override["DTEND"]
        override.add("dtend", new_start + timedelta(minutes=45))
        remote.data = cal.to_ical().decode("utf-8")
        stats = sync_icloud_user(admin_user)
    lesson.refresh_from_db()
    assert lesson.scheduled_start == new_start
    assert Lesson.objects.count() == 3
    assert stats["conflicts"] == 0
    assert stats["exported"] == 0
    assert not ICloudCalendarSeries.objects.get().last_error
