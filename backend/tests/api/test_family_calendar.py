from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import pytest
from rest_framework.test import APIClient
from apps.core.models import Family, FamilyAccess, Student, User
from apps.lessons.models import Lesson, LessonParticipant

pytestmark = pytest.mark.django_db
URL = "/api/lessons/family-calendar/"


def test_family_calendar_is_grant_scoped_and_shared_lessons_are_not_duplicated(studio, student, teacher):
    family = Family.objects.create(studio=studio, name="Calendar family")
    student.family = family
    student.save(update_fields=["family"])
    sibling = Student.objects.create(studio=studio, family=family,
        user=User.objects.create_user(email="calendar-sibling@example.test", role="student", is_approved=True))
    other = Student.objects.create(studio=studio, family=family,
        user=User.objects.create_user(email="calendar-private@example.test", role="student", first_name="Private person"))
    parent = User.objects.create_user(email="calendar-parent@example.test", role="parent", is_approved=True)
    grant = FamilyAccess.objects.create(user=parent, family=family)
    grant.students.add(student, sibling)
    start = datetime(2026, 12, 16, 15, tzinfo=ZoneInfo("Europe/Berlin"))
    individual = Lesson(studio=studio, teacher=teacher, student=student, scheduled_start=start,
                        scheduled_end=start+timedelta(minutes=45), summary="Internal")
    shared = Lesson(studio=studio, teacher=teacher, teaching_family=family, lesson_type="group",
                    scheduled_start=start+timedelta(hours=1), scheduled_end=start+timedelta(hours=2))
    hidden = Lesson(studio=studio, teacher=teacher, student=other, scheduled_start=start,
                    scheduled_end=start+timedelta(minutes=30))
    boundary = Lesson(studio=studio, teacher=teacher, student=sibling,
        scheduled_start=datetime(2026,12,21,0,tzinfo=ZoneInfo("Europe/Berlin")),
        scheduled_end=datetime(2026,12,21,1,tzinfo=ZoneInfo("Europe/Berlin")))
    Lesson.objects.bulk_create([individual, shared, hidden, boundary])
    for member in (student, sibling, other):
        LessonParticipant.objects.create(lesson=shared, student=member,
            name_snapshot=member.user.get_full_name(), instrument_snapshot=member.instrument)
    client = APIClient()
    client.force_authenticate(parent)
    params = {"start_date":"2026-12-14","end_date":"2026-12-21"}
    response = client.get(URL, params)
    assert response.status_code == 200, response.data
    rows = response.data["lessons"]
    assert {row["id"] for row in rows} == {str(individual.pk), str(shared.pk)}
    group = next(row for row in rows if row["id"] == str(shared.pk))
    assert set(group["member_ids"]) == {str(student.pk), str(sibling.pk)}
    assert "Private person" not in str(response.data)
    assert "summary" not in rows[0] and "ha_attendance" not in rows[0]
    # Both UI views use this endpoint. Adjacent ranges include the final
    # selected day exactly once, with no truncation at midnight.
    next_week = client.get(URL, {"start_date":"2026-12-21","end_date":"2026-12-28"})
    assert next_week.status_code == 200
    assert {row["id"] for row in next_week.data["lessons"]} == {str(boundary.pk)}
    combined = client.get(URL, {"start_date":"2026-12-14","end_date":"2026-12-28"})
    assert {row["id"] for row in combined.data["lessons"]} == {str(individual.pk),str(shared.pk),str(boundary.pk)}
    assert client.patch(f"/api/lessons/{individual.pk}/", {"status":"cancelled"}, format="json").status_code == 403
    client.force_authenticate(sibling.user)
    assert client.get(URL, params).status_code == 403
    dual = FamilyAccess.objects.create(user=sibling.user, family=family)
    dual.students.add(student, sibling)
    assert len(client.get(URL, params).data["lessons"]) == 2
    from django.utils import timezone
    grant.revoked_at = timezone.now()
    grant.save(update_fields=["revoked_at"])
    client.force_authenticate(parent)
    assert client.get(URL, params).status_code == 403
