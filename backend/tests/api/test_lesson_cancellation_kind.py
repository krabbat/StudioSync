"""Calendar cancellation responsibility determines annual tuition quota credit."""
from datetime import datetime, date, time, timedelta

import pytest
from django.utils import timezone

from apps.core.models import TeachingContract
from apps.lessons.models import Lesson
from apps.students.lesson_account import lesson_account_response


@pytest.fixture
def quota_lesson(db, studio, teacher, student):
    # Use a date within the active contractual year regardless of test execution date.
    year_start = date(timezone.localdate().year, 1, 1)
    TeachingContract.objects.create(
        student=student,
        contract_start_date=year_start,
        contract_year_start=year_start,
        lesson_minutes=45,
        monthly_amount="135.00",
    )
    start = timezone.make_aware(datetime.combine(date(year_start.year, 6, 15), time(15, 0)))
    lesson = Lesson(
        studio=studio, student=student, teacher=teacher, lesson_type="private",
        status="scheduled", scheduled_start=start,
        scheduled_end=start + timedelta(minutes=45),
    )
    # Skip unrelated notification hooks.
    Lesson.objects.bulk_create([lesson])
    return lesson, student, year_start


@pytest.mark.django_db
def test_teacher_cancellation_is_visible_but_not_credited(
    authenticated_client, quota_lesson,
):
    lesson, student, year_start = quota_lesson
    reply = authenticated_client.patch(
        f"/api/lessons/{lesson.pk}/",
        {
            "status": "cancelled",
            "cancellation_kind": "teacher_cancelled",
            "cancellation_reason": "Lehrkraft ist verhindert",
        },
        format="json",
    )
    assert reply.status_code == 200, reply.data
    lesson.refresh_from_db()
    assert lesson.status == "cancelled"
    assert lesson.cancellation_kind == "teacher_cancelled"

    account = lesson_account_response(student, year_start.isoformat())
    assert account["summary"]["credited"] == 0
    assert account["summary"]["remaining"] == 44
    assert account["summary"]["teacher_cancelled"] == 1
    assert account["summary"]["student_cancelled"] == 0

    listing = authenticated_client.get("/api/lessons/")
    entries = listing.data.get("results", []) if isinstance(listing.data, dict) else listing.data
    row = next(x for x in entries if str(x["id"]) == str(lesson.id))
    assert row["cancellation_kind"] == "teacher_cancelled"


@pytest.mark.django_db
def test_student_cancellation_counts_as_one_unit_and_can_be_corrected(
    authenticated_client, quota_lesson,
):
    lesson, student, year_start = quota_lesson
    for category, expected_credited in [
        ("student_cancelled", 1),
        ("teacher_cancelled", 0),
    ]:
        reply = authenticated_client.patch(
            f"/api/lessons/{lesson.pk}/",
            {"status": "cancelled", "cancellation_kind": category},
            format="json",
        )
        assert reply.status_code == 200, reply.data
        account = lesson_account_response(student, year_start.isoformat())
        assert account["summary"]["credited"] == expected_credited
        assert account["summary"]["remaining"] == 44 - expected_credited


@pytest.mark.django_db
def test_single_delete_can_record_teacher_cancellation_without_deleting_quota(
    authenticated_client, quota_lesson,
):
    lesson, student, year_start = quota_lesson
    reply = authenticated_client.delete(
        f"/api/lessons/{lesson.pk}/?scope=this&cancellation_kind=teacher_cancelled"
    )
    assert reply.status_code == 200, reply.data
    lesson.refresh_from_db()
    assert lesson.status == "cancelled"
    assert lesson.cancellation_kind == "teacher_cancelled"
    account = lesson_account_response(student, year_start.isoformat())
    assert account["summary"]["teacher_cancelled"] == 1
    assert account["summary"]["credited"] == 0
    assert account["summary"]["remaining"] == 44


@pytest.mark.django_db
def test_rescheduling_clears_old_cancellation_kind(authenticated_client, quota_lesson):
    lesson, student, year_start = quota_lesson
    cancelled = authenticated_client.patch(
        f"/api/lessons/{lesson.pk}/",
        {"status": "cancelled", "cancellation_kind": "teacher_cancelled"},
        format="json",
    )
    assert cancelled.status_code == 200, cancelled.data
    revived = authenticated_client.patch(
        f"/api/lessons/{lesson.pk}/", {"status": "scheduled"}, format="json",
    )
    assert revived.status_code == 200, revived.data
    lesson.refresh_from_db()
    assert lesson.cancellation_kind == ""
    assert lesson.status == "scheduled"
    assert lesson_account_response(student, year_start.isoformat())["summary"]["teacher_cancelled"] == 0


@pytest.mark.django_db
def test_invalid_cancellation_kind_is_rejected(authenticated_client, quota_lesson):
    lesson, _student, _year_start = quota_lesson
    reply = authenticated_client.patch(
        f"/api/lessons/{lesson.pk}/",
        {"status": "cancelled", "cancellation_kind": "invalid"},
        format="json",
    )
    assert reply.status_code == 400
    lesson.refresh_from_db()
    assert lesson.status == "scheduled"


@pytest.mark.django_db
@pytest.mark.parametrize("method", ["patch", "delete"])
def test_non_teaching_day_is_neutral(authenticated_client, quota_lesson, method):
    from apps.billing.travel_billing import lesson_state
    from apps.lessons.icloud_absences import marker_content, original_marker_title
    from icalendar import Calendar
    lesson, student, year_start = quota_lesson
    if method == "patch":
        result = authenticated_client.patch(f"/api/lessons/{lesson.pk}/",
            {"status": "cancelled", "cancellation_kind": "non_teaching_day"}, format="json")
    else:
        result = authenticated_client.delete(f"/api/lessons/{lesson.pk}/?scope=this&cancellation_kind=non_teaching_day")
    assert result.status_code == 200, result.data
    lesson.refresh_from_db()
    assert lesson.status == "cancelled" and lesson.is_non_teaching_day
    account = lesson_account_response(student, year_start.isoformat())
    summary = account["summary"]
    assert summary["credited"] == summary["delivered"] == 0
    assert summary["remaining"] == account["quota"]
    assert summary["teacher_cancelled"] == summary["student_cancelled"] == summary["unclassified"] == 0
    assert summary["non_teaching_days"] == 1
    assert account["entries"][0]["kind"] == "non_teaching_day"
    assert lesson_state(lesson, []) == "none"
    assert TeachingContract.objects.get(student=student).monthly_amount == 135
    event = Calendar.from_ical(marker_content(lesson.studio_id, lesson, "Original name")).walk("VEVENT")[0]
    assert str(event["SUMMARY"]) == "Feiertag · Original name"
    assert str(event["X-STUDIOSYNC-ABSENCE-KIND"]) == "non_teaching_day"
    assert original_marker_title(event) == "Original name"
    revived = authenticated_client.patch(f"/api/lessons/{lesson.pk}/", {"status": "scheduled"}, format="json")
    assert revived.status_code == 200, revived.data
    lesson.refresh_from_db()
    assert not lesson.is_non_teaching_day and lesson.cancellation_kind == ""
    assert lesson_account_response(student, year_start.isoformat())["summary"]["non_teaching_days"] == 0


@pytest.mark.django_db
def test_tracker_review_non_teaching_day(authenticated_client, quota_lesson):
    from apps.billing.travel_billing import lesson_state
    lesson, student, year_start = quota_lesson
    Lesson.objects.filter(pk=lesson.pk).update(status="no_show", ha_finalized_at=timezone.now(), ha_attendance={"attendance_seconds": 0})
    endpoint = f"/api/lessons/teaching-concept/students/{student.pk}/absence-reviews/"
    result = authenticated_client.post(endpoint, {"lesson_id": str(lesson.pk), "reason": "non_teaching_day"}, format="json")
    assert result.status_code == 200, result.data
    lesson.refresh_from_db()
    assert lesson.status == "no_show" and lesson.ha_manual_override and lesson.is_non_teaching_day
    assert lesson.ha_attendance["absence_resolution"]["credited"] is False
    assert authenticated_client.get(endpoint).data == []
    summary = lesson_account_response(student, year_start.isoformat())["summary"]
    assert summary["credited"] == summary["teacher_cancelled"] == summary["student_cancelled"] == summary["unclassified"] == 0
    assert summary["non_teaching_days"] == 1
    assert lesson_state(lesson, []) == "none"


@pytest.mark.django_db
def test_non_teaching_day_manual_absence_is_neutral(authenticated_client, quota_lesson):
    from apps.students.lesson_account import apply_lesson_account_change
    lesson, student, year_start = quota_lesson
    apply_lesson_account_change(student, lesson.studio.owner, {
        "action": "add_absence", "year_start": year_start.isoformat(),
        "date": date(year_start.year, 12, 24).isoformat(),
        "kind": "non_teaching_day", "comment": "Heiligabend",
    })
    summary = lesson_account_response(student, year_start.isoformat())["summary"]
    assert summary["credited"] == summary["student_cancelled"] == summary["teacher_cancelled"] == summary["unclassified"] == 0
    assert summary["non_teaching_days"] == 1
