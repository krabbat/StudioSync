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
