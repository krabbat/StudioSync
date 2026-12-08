from datetime import timedelta

import pytest
from django.utils import timezone

from apps.core.models import TeachingContract
from apps.lessons.models import Lesson, LessonParticipant
from apps.students.lesson_account import lesson_account_response


@pytest.mark.django_db
def test_profile_history_contract_count_edit_and_next_appointment(authenticated_client, student_authenticated_client, studio, teacher, student):
    now = timezone.now()
    start = timezone.localdate() - timedelta(days=60)
    TeachingContract.objects.create(
        student=student, contract_start_date=start, contract_year_start=start,
        lesson_minutes=45, monthly_amount=135,
    )

    def lesson(days, status="completed", kind="private", direct=True):
        scheduled = now + timedelta(days=days)
        return Lesson.objects.create(
            studio=studio, teacher=teacher, student=student if direct else None,
            scheduled_start=scheduled, scheduled_end=scheduled + timedelta(minutes=45),
            status=status, lesson_type=kind,
        )

    lesson(-80)
    lesson(-5)
    lesson(-4, "cancelled")
    shared = lesson(-3, kind="group", direct=False)
    LessonParticipant.objects.create(lesson=shared, student=student, name_snapshot="Test")
    absent = lesson(-2, kind="group", direct=False)
    LessonParticipant.objects.create(lesson=absent, student=student, name_snapshot="Test", status="student_cancelled")
    lesson(1, "cancelled")
    excluded = lesson(1, "scheduled", kind="group", direct=False)
    LessonParticipant.objects.create(lesson=excluded, student=student, name_snapshot="Test", status="student_cancelled")
    upcoming = lesson(2, "scheduled", kind="group", direct=False)
    LessonParticipant.objects.create(lesson=upcoming, student=student, name_snapshot="Test")
    lesson(3, "scheduled")

    url = f"/api/students/{student.pk}/"
    response = authenticated_client.get(url)
    assert response.status_code == 200, response.data
    assert response.data["contract_start_date"] == start.isoformat()
    assert response.data["shared_lessons_total"] == 2
    from datetime import datetime
    assert datetime.fromisoformat(response.data["next_lesson"]) == upcoming.scheduled_start
    listing = authenticated_client.get("/api/students/")
    assert listing.status_code == 200, listing.data
    rows = listing.data["results"] if isinstance(listing.data, dict) else listing.data
    listed = next(row for row in rows if str(row["id"]) == str(student.pk))
    assert listed["next_lesson"] == response.data["next_lesson"]
    assert datetime.fromisoformat(listed["next_lesson"]) == upcoming.scheduled_start
    before = lesson_account_response(student)["summary"]
    edit = authenticated_client.post(url + "lesson-history/", {"shared_lessons_total": 100}, format="json")
    assert edit.status_code == 200, edit.data
    assert edit.data["shared_lessons_total"] == 100
    assert lesson_account_response(student)["summary"] == before
    lesson(-1)
    assert authenticated_client.get(url).data["shared_lessons_total"] == 101
    assert student_authenticated_client.post(url + "lesson-history/", {"shared_lessons_total": 1}, format="json").status_code == 403
    assert authenticated_client.post(url + "lesson-history/", {"shared_lessons_total": -1}, format="json").status_code == 400


@pytest.mark.django_db
def test_profile_history_without_contract(authenticated_client, student):
    url = f"/api/students/{student.pk}/"
    response = authenticated_client.get(url)
    assert response.status_code == 200
    assert response.data["contract_start_date"] is None
    assert response.data["shared_lessons_total"] is None
    assert authenticated_client.post(url + "lesson-history/", {"shared_lessons_total": 1}, format="json").status_code == 400


@pytest.mark.django_db
def test_import_history_updates_contract_start_and_total_atomically(authenticated_client, student_authenticated_client, studio, teacher, student):
    today = timezone.localdate()
    previous_start = today - timedelta(days=60)
    imported_start = today - timedelta(days=200)
    contract = TeachingContract.objects.create(
        student=student, contract_start_date=previous_start,
        contract_year_start=previous_start, lesson_minutes=45, monthly_amount=135,
    )
    when = timezone.now() - timedelta(days=100)
    Lesson.objects.create(studio=studio, teacher=teacher, student=student,
        scheduled_start=when, scheduled_end=when + timedelta(minutes=45),
        status="completed", lesson_type="private")
    endpoint = f"/api/students/{student.pk}/lesson-history/"
    payload = {"shared_lessons_total": 75, "contract_start_date": imported_start.isoformat()}
    assert student_authenticated_client.post(endpoint, payload, format="json").status_code == 403
    response = authenticated_client.post(endpoint, payload, format="json")
    assert response.status_code == 200, response.data
    assert response.data["shared_lessons_total"] == 75
    contract.refresh_from_db()
    student.refresh_from_db()
    assert contract.contract_start_date == imported_start
    assert contract.contract_year_start == previous_start
    assert contract.lesson_minutes == 45
    assert student.shared_lessons_delta == 74
    bad = {"shared_lessons_total": -1, "contract_start_date": previous_start.isoformat()}
    assert authenticated_client.post(endpoint, bad, format="json").status_code == 400
    contract.refresh_from_db()
    assert contract.contract_start_date == imported_start
    future = {"shared_lessons_total": 10, "contract_start_date": (today + timedelta(days=1)).isoformat()}
    assert authenticated_client.post(endpoint, future, format="json").status_code == 400
    contract.refresh_from_db()
    student.refresh_from_db()
    assert contract.contract_start_date == imported_start
    assert student.shared_lessons_delta == 74


@pytest.mark.django_db
def test_list_next_lesson_for_family_participant_without_direct_booking(authenticated_client, studio, teacher, student):
    from apps.core.models import Family
    from datetime import datetime

    family = Family.objects.create(studio=studio, name="Testfamilie")
    student.family = family
    student.save(update_fields=["family"])
    when = timezone.now() + timedelta(days=2)
    appointment = Lesson.objects.create(
        studio=studio, teacher=teacher, teaching_family=family, lesson_type="group",
        scheduled_start=when, scheduled_end=when + timedelta(minutes=45), status="scheduled",
    )
    participant = LessonParticipant.objects.create(lesson=appointment, student=student, name_snapshot="Test")

    def listed_next():
        response = authenticated_client.get("/api/students/")
        assert response.status_code == 200, response.data
        rows = response.data["results"] if isinstance(response.data, dict) else response.data
        return next(row for row in rows if str(row["id"]) == str(student.pk))["next_lesson"]

    assert datetime.fromisoformat(listed_next()) == when
    assert listed_next() == authenticated_client.get(f"/api/students/{student.pk}/").data["next_lesson"]
    participant.status = "student_cancelled"
    participant.save(update_fields=["status"])
    assert listed_next() is None


@pytest.mark.django_db
def test_contract_end_is_inclusive_and_never_reactivates(authenticated_client, student_authenticated_client, student):
    from apps.students.contract_dates import today
    from apps.core.tasks import deactivate_expired_students
    day = today()
    start = day - timedelta(days=30)
    student.is_active = True
    student.save(update_fields=["is_active"])
    url = f"/api/students/{student.pk}/contract/"
    body = {"contract_start_date": start.isoformat(), "contract_year_start": start.isoformat(),
            "lesson_minutes": 45, "monthly_amount": "135.00", "price_kind": "standard",
            "special_agreements": "", "contract_end_date": day.isoformat()}
    assert authenticated_client.put(url, body, format="json").status_code == 200
    assert deactivate_expired_students()["deactivated"] == 0
    student.refresh_from_db()
    assert student.is_active
    body["contract_end_date"] = (day-timedelta(days=1)).isoformat()
    result = authenticated_client.put(url, body, format="json")
    assert result.status_code == 200, result.data
    student.refresh_from_db()
    assert not student.is_active
    assert str(result.data["contract_end_date"]) == body["contract_end_date"]
    assert student_authenticated_client.put(url, body, format="json").status_code == 403
    # The scheduler also covers pupils whose date expired without a profile visit.
    Student = type(student)
    Student.objects.filter(pk=student.pk).update(is_active=True)
    assert deactivate_expired_students()["deactivated"] == 1
    assert deactivate_expired_students()["deactivated"] == 0
    assert authenticated_client.patch(f"/api/students/{student.pk}/", {"is_active": True}, format="json").status_code == 200
    student.refresh_from_db()
    assert not student.is_active
    body["contract_end_date"] = None
    assert authenticated_client.put(url, body, format="json").status_code == 200
    student.refresh_from_db()
    assert student.contract_end_date is None and not student.is_active
    body["contract_end_date"] = (start-timedelta(days=1)).isoformat()
    assert authenticated_client.put(url, body, format="json").status_code == 400
    student.refresh_from_db()
    assert student.contract_end_date is None
