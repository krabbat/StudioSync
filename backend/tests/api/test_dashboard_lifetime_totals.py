from datetime import timedelta

import pytest
from django.utils import timezone
from apps.core.models import AlumniImport, Student, User
from apps.lessons.models import Lesson, LessonParticipant
from apps.students.dashboard_history import slot_key, studio_lifetime_totals


@pytest.mark.django_db
def test_lifetime_cards_use_reviewed_history_and_completed_appointments_once(authenticated_client, studio, teacher, student):
    now = timezone.now()
    former = Student.objects.create(studio=studio, user=User.objects.create_user(
        email="former-dashboard@example.test", role="student"), is_active=False)
    start = now - timedelta(days=100)
    end = start + timedelta(minutes=45)
    batch = AlumniImport.objects.create(studio=studio, student=former, source="a"*64,
        title="Former", slots=[list(slot_key(start, end))], first_date=start.date(),
        last_date=start.date(), lesson_count=1)
    def lesson(start, status="completed", pupil=student, kind="private"):
        return Lesson.objects.create(studio=studio, teacher=teacher, student=pupil,
            scheduled_start=start, scheduled_end=start+timedelta(minutes=45),
            status=status, lesson_type=kind)
    lesson(now-timedelta(days=5))
    group = lesson(now-timedelta(days=4), pupil=None, kind="group")
    LessonParticipant.objects.create(lesson=group, student=student, name_snapshot="First")
    LessonParticipant.objects.create(lesson=group, student=former, name_snapshot="Second")
    lesson(now-timedelta(days=3), status="cancelled")
    lesson(now-timedelta(days=2), status="no_show")
    lesson(now+timedelta(days=2), status="scheduled")
    lesson(now-timedelta(days=1), kind="recital")
    assert studio_lifetime_totals(studio, now) == {"students": 2, "lessons": 3}
    duplicate = lesson(start, pupil=former)
    Lesson.objects.filter(pk=duplicate.pk).update(created_at=batch.created_at+timedelta(seconds=1))
    assert studio_lifetime_totals(studio, now) == {"students": 2, "lessons": 3}
    response = authenticated_client.get("/api/core/stats/")
    assert response.status_code == 200, response.data
    assert response.data["overview"]["lifetime_students"]["value"] == 2
    assert response.data["overview"]["lifetime_lessons"]["value"] == 3


@pytest.mark.django_db
def test_dashboard_new_contracts_and_monthly_active_stock(authenticated_client, studio, student, monkeypatch):
    from datetime import date, datetime
    from decimal import Decimal
    from zoneinfo import ZoneInfo
    from apps.core.models import TeachingContract

    now = datetime(2026, 12, 15, 12, tzinfo=ZoneInfo("Europe/Berlin"))
    monkeypatch.setattr("apps.core.views.stats.timezone.now", lambda: now)
    Student.objects.filter(pk=student.pk).update(is_active=True, enrollment_date=date(2025, 1, 1))
    def contract(pupil, start):
        TeachingContract.objects.create(student=pupil, contract_start_date=start,
            contract_year_start=date(start.year, 1, 1), lesson_minutes=45, monthly_amount=Decimal("135"))
    contract(student, date(2025, 1, 1))
    def pupil(email, start, end=None, active=True, with_contract=True):
        p = Student.objects.create(studio=studio, user=User.objects.create_user(email=email, role="student"),
            enrollment_date=start, contract_end_date=end, is_active=active)
        if with_contract:
            contract(p, start)
        return p
    pupil("new-dashboard@example.test", date(2026, 12, 5))
    pupil("former-stock@example.test", date(2026, 8, 1), date(2026, 11, 30), False)
    pupil("future-stock@example.test", date(2027, 1, 1))
    pupil("no-contract-stock@example.test", date(2026, 12, 6), with_contract=False)
    overview = authenticated_client.get("/api/core/stats/").data["overview"]
    assert overview["total_students"]["trend"] == "+1 new this month"
    growth = authenticated_client.get("/api/core/analytics/").data["student_growth"]
    assert [row["students"] for row in growth] == [1, 2, 2, 2, 2, 3]
