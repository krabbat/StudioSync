from copy import deepcopy
from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Student, Studio, User
from apps.lessons.models import Lesson, LessonPlan, StudentGoal, TeachingConceptProfile
from apps.lessons.teaching_concept_serializers import empty_state

pytestmark = pytest.mark.django_db
ROOT = "/api/lessons/teaching-concept/students/"


def url(student):
    return ROOT + str(student.pk) + "/"


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def new_student(studio, label):
    user = User.objects.create_user(email=f"{label}@example.test", role="student")
    return Student.objects.create(user=user, studio=studio)


def attempt(rating, **extra):
    return {"id": str(uuid4()), "date": "2026-12-05", "kind": "attempt",
            "topics": ["ear:rhythmicEar", "rhythm:rhythmSense"], "domains": ["ear", "rhythm"],
            "blockId": "rhythmEcho", "title": "Rhythm exercise", "rating": rating, **extra}


def save(client, student, state, revision):
    return client.put(url(student), {"revision": revision, "state": state}, format="json")


def test_read_only_profile_and_admin_scope(authenticated_client, student, studio, teacher):
    admin = authenticated_client
    legacy = StudentGoal.objects.create(student=student, teacher=teacher, title="Original entry")
    plan = LessonPlan.objects.create(created_by=teacher, title="Original template", content="Original content")
    now = timezone.now()
    Lesson.objects.create(studio=studio, teacher=teacher, student=student,
                          scheduled_start=now+timedelta(days=1), scheduled_end=now+timedelta(days=1, minutes=45))
    response = admin.get(url(student))
    assert response.status_code == 200, response.data
    assert response.data["revision"] == 0
    assert not TeachingConceptProfile.objects.filter(student=student).exists()
    assert response.data["profile"]["board"][0]["id"] == legacy.pk
    assert response.data["profile"]["templates"][0]["id"] == "template:" + str(plan.pk)
    assert response.data["profile"]["next_appointment"] is not None
    other = User.objects.create_user(email="outside@example.test", role="admin")
    other_studio = Studio.objects.create(owner=other, name="Outside")
    outsider = new_student(other_studio, "outside-student")
    assert admin.get(url(outsider)).status_code == 404
    assert client_for(other).get(url(student)).status_code == 404
    assert client_for(student.user).get(url(student)).status_code == 403
    assert client_for(teacher.user).get(ROOT).status_code == 403
    assert StudentGoal.objects.filter(pk=legacy.pk).exists()
    assert LessonPlan.objects.filter(pk=plan.pk, content="Original content").exists()


def test_repeated_ratings_and_revision_conflict(authenticated_client, student, studio):
    admin = authenticated_client
    state = empty_state()
    state["statuses"]["ear:rhythmicEar"] = "difficulty"
    first = attempt(1)
    state["events"] = [first]
    response = save(admin, student, state, 0)
    assert response.status_code == 200, response.data
    assert response.data["revision"] == 1
    state["events"].insert(0, attempt(3))
    response = save(admin, student, state, 1)
    assert response.status_code == 200, response.data
    assert [row["rating"] for row in response.data["state"]["events"]] == [3, 1]
    assert response.data["state"]["statuses"]["ear:rhythmicEar"] == "difficulty"
    assert save(admin, student, state, 1).status_code == 409
    modified = deepcopy(state)
    modified["events"] = modified["events"][:1]
    assert save(admin, student, modified, 2).status_code == 409
    other = new_student(studio, "other")
    assert admin.get(url(other)).data["state"] == empty_state()
    assert len(admin.get(url(student)).data["state"]["events"]) == 2


def test_studio_blocks_and_validated_appointment(authenticated_client, student, studio, teacher):
    admin = authenticated_client
    other = new_student(studio, "peer")
    created = admin.post(url(student)+"blocks/", {"title": "Reusable exercise", "instructions": "Play",
                        "minutes": 5, "topics": ["ear:rhythmicEar", "rhythm:rhythmSense"]}, format="json")
    assert created.status_code == 201, created.data
    assert created.data["id"] in [row["id"] for row in admin.get(url(other)).data["profile"]["studio_blocks"]]
    state = empty_state()
    state["events"] = [attempt(2, lessonId=str(uuid4()))]
    assert save(admin, student, state, 0).status_code == 400
    now = timezone.now()
    lesson = Lesson.objects.create(studio=studio, teacher=teacher, student=student,
                                   scheduled_start=now-timedelta(hours=2), scheduled_end=now-timedelta(hours=1),
                                   status="completed")
    state["events"] = [attempt(2, lessonId=str(lesson.pk))]
    assert save(admin, other, state, 0).status_code == 400
    assert save(admin, student, state, 0).status_code == 200
    invalid = deepcopy(state)
    invalid["events"].insert(0, attempt(5))
    assert save(admin, student, invalid, 1).status_code == 400


def test_instrument_specific_state_and_handwriting(authenticated_client, student):
    state = empty_state()
    state["statuses"] = {"technique:coordination@Piano": "secure", "technique:coordination@Guitar": "difficulty"}
    state["drawings"] = {"ear:rhythmicEar": {"paper": "staff", "strokes": [
        {"points": [{"x": 10, "y": 20}, {"x": 30, "y": 40}], "color": "#333333", "width": 2, "marker": False}
    ]}}
    response = save(authenticated_client, student, state, 0)
    assert response.status_code == 200, response.data
    assert response.data["state"]["statuses"] == state["statuses"]
    assert response.data["state"]["drawings"] == state["drawings"]
