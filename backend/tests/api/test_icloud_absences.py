"""Regression coverage for the separate, optional iCloud absence calendar."""
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.utils import timezone
from icalendar import Calendar

from apps.core.views.icloud_calendar import ICloudSetupError, _absence_calendar_url
from apps.lessons.icloud_absences import marker_uid, is_absence
from apps.lessons.icloud_sync import sync_icloud_user, _expand
from apps.lessons.models import Lesson
from .test_icloud_bidirectional_sync import CALENDAR_URL, _ical, _remote

ABSENCE_URL = "https://p12-caldav.icloud.com/abc/calendars/absence/"


def test_same_calendar_is_rejected():
    with pytest.raises(ICloudSetupError):
        _absence_calendar_url({"icloud_absence_calendar_url": CALENDAR_URL.rstrip("/")}, CALENDAR_URL)


@pytest.mark.django_db
def test_recurring_cancellation_projection_and_restore(admin_user, studio, student, teacher):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL, "icloud_absence_calendar_url": ABSENCE_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    regular = MagicMock()
    absence = MagicMock()
    regular.url = CALENDAR_URL
    absence.url = ABSENCE_URL
    remote = _remote(_ical(start))
    regular.events.return_value = [remote]
    markers = []
    absence.events.side_effect = lambda: list(markers)

    def create_marker(content):
        item = _remote(content)
        markers.append(item)
        item.delete.side_effect = lambda: markers.remove(item)
        return item

    absence.save_event.side_effect = create_marker
    client = MagicMock()
    client.principal.return_value.calendars.return_value = [regular, absence]
    client.calendar.side_effect = lambda url: regular if url == CALENDAR_URL else absence
    context = MagicMock()
    context.__enter__.return_value = client
    with patch("apps.lessons.icloud_sync._connect", return_value=context):
        sync_icloud_user(admin_user)
        lesson = Lesson.objects.order_by("scheduled_start")[1]
        lesson.status = "cancelled"
        lesson.save(update_fields=["status"])
        sync_icloud_user(admin_user)
        sync_icloud_user(admin_user)
        assert len(markers) == 1
        assert absence.save_event.call_count == 1
        event = Calendar.from_ical(markers[0].data).walk("VEVENT")[0]
        assert str(event["UID"]) == marker_uid(studio.pk, lesson.pk)
        assert str(event["STATUS"]) == "CONFIRMED"
        assert sum(not row["cancelled"] for row in _expand(remote.data)) == 2
        lesson.refresh_from_db()
        assert lesson.status == "cancelled"
        lesson.status = "scheduled"
        lesson.save(update_fields=["status"])
        sync_icloud_user(admin_user)
        assert not markers
        assert sum(not row["cancelled"] for row in _expand(remote.data)) == 3
        assert Lesson.objects.filter(studio=studio).count() == 3
        lesson.refresh_from_db()
        assert lesson.status == "scheduled"
        lesson.status = "no_show"
        lesson.save(update_fields=["status"])
        sync_icloud_user(admin_user)
        assert len(markers) == 1
        lesson.refresh_from_db()
        assert lesson.status == "no_show"
        lesson.status = "completed"
        lesson.save(update_fields=["status"])
        sync_icloud_user(admin_user)
        assert not markers
        lesson.refresh_from_db()
        assert lesson.status == "completed"


@pytest.mark.django_db
def test_unlinked_no_show_is_never_exported_to_regular_calendar(admin_user, studio, student, teacher):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL, "icloud_absence_calendar_url": ABSENCE_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now() - timedelta(days=1)
    lesson = Lesson.objects.create(studio=studio, student=student, teacher=teacher,
                                   scheduled_start=start, scheduled_end=start+timedelta(minutes=45),
                                   status="no_show")
    regular, absence = MagicMock(), MagicMock()
    regular.url, absence.url = CALENDAR_URL, ABSENCE_URL
    regular.events.return_value = []
    markers = []
    absence.events.side_effect = lambda: list(markers)

    def create_marker(content):
        item = _remote(content)
        markers.append(item)
        return item

    absence.save_event.side_effect = create_marker
    client = MagicMock()
    client.principal.return_value.calendars.return_value = [regular, absence]
    client.calendar.side_effect = lambda url: regular if url == CALENDAR_URL else absence
    context = MagicMock()
    context.__enter__.return_value = client
    with patch("apps.lessons.icloud_sync._connect", return_value=context):
        sync_icloud_user(admin_user)
    regular.save_event.assert_not_called()
    assert len(markers) == 1
    lesson.refresh_from_db()
    assert lesson.status == "no_show"
    assert is_absence(lesson)
    lesson.ha_attendance = {"absence_resolution": {"reason": "tracking_error"}}
    assert not is_absence(lesson)


@pytest.mark.django_db
def test_regular_event_is_not_removed_if_absence_calendar_write_fails(admin_user, studio, student, teacher):
    admin_user.preferences = {"technical": {
        "icloud_username": "user@icloud.com", "icloud_app_password": "secret",
        "icloud_calendar_url": CALENDAR_URL, "icloud_absence_calendar_url": ABSENCE_URL,
    }}
    admin_user.save(update_fields=["preferences"])
    start = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(days=3)
    regular, absence = MagicMock(), MagicMock()
    regular.url, absence.url = CALENDAR_URL, ABSENCE_URL
    remote = _remote(_ical(start))
    regular.events.return_value = [remote]
    absence.events.return_value = []
    client = MagicMock()
    client.principal.return_value.calendars.return_value = [regular, absence]
    client.calendar.side_effect = lambda url: regular if url == CALENDAR_URL else absence
    context = MagicMock()
    context.__enter__.return_value = client
    with patch("apps.lessons.icloud_sync._connect", return_value=context):
        sync_icloud_user(admin_user)
        lesson = Lesson.objects.order_by("scheduled_start")[1]
        lesson.status = "cancelled"
        lesson.save(update_fields=["status"])
        absence.save_event.side_effect = RuntimeError("Write rejected")
        before = remote.data
        with pytest.raises(RuntimeError, match="Write rejected"):
            sync_icloud_user(admin_user)
        assert remote.data == before
        remote.delete.assert_not_called()
        lesson.refresh_from_db()
        assert lesson.status == "cancelled"
