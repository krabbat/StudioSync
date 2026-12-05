from copy import deepcopy
from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Student, Studio, User
from apps.lessons.models import Lesson, LessonPlan, StudentGoal, TeachingConceptProfile, TeachingConceptDemo, TeachingConceptBlock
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


def test_demo_lifecycle_isolated_from_real_data(authenticated_client, student, studio):
    admin = authenticated_client
    real = empty_state()
    real["events"] = [attempt(2)]
    assert save(admin, student, real, 0).status_code == 200
    demo_url = url(student) + "demo/"
    assert admin.get(demo_url).status_code == 404
    response = admin.post(demo_url, {"operation": "load", "language": "de"}, format="json")
    assert response.status_code == 200, response.data
    sample = response.data
    state = deepcopy(sample["state"])
    assert len(state["events"]) > 150
    assert {d for event in state["events"] for d in event["domains"]} == {"repertoire","reading","rhythm","harmony","technique","ear","improvisation","composition","projects"}
    assert state["drawings"] and state["plan"] and state["blocks"]
    assert sample["profile"]["board"] == [] and sample["profile"]["materials"] == []
    assert sample["profile"]["studio_blocks"] == [] and sample["profile"]["lessons"] == []
    assert sample["profile"]["next_appointment"] is None
    assert admin.get(url(student)).data["state"] == real
    assert admin.get(url(student)).data["demo_available"] is True
    assert save(admin, student, state, 1).status_code == 400
    assert not TeachingConceptBlock.objects.filter(studio=studio).exists()
    state["events"].insert(0, attempt(4, id="demo:manual-test"))
    state["blocks"].append({"id":"demo:custom", "title":"Test block","instructions":"","minutes":5,"topics":["ear:rhythmicEar"]})
    request = {"state":state,"revision":0,"generation":sample["generation"]}
    changed = admin.put(demo_url, request, format="json")
    assert changed.status_code == 200, changed.data
    assert changed.data["revision"] == 1
    assert admin.post(demo_url, {"operation":"load"}, format="json").data["state"]["events"][0]["id"] == "demo:manual-test"
    assert admin.post(demo_url, {"operation":"reset","generation":sample["generation"],"revision":0}, format="json").status_code == 409
    reset = admin.post(demo_url, {"operation":"reset","generation":sample["generation"],"revision":1}, format="json")
    assert reset.status_code == 200, reset.data
    assert reset.data["generation"] != sample["generation"]
    assert admin.put(demo_url, request, format="json").status_code == 409
    assert admin.delete(demo_url, {"generation":reset.data["generation"],"revision":0}, format="json").status_code == 204
    assert not TeachingConceptDemo.objects.filter(student=student).exists()
    assert admin.get(demo_url).status_code == 404
    assert admin.get(url(student)).data["demo_available"] is False
    assert admin.get(url(student)).data["state"] == real
    assert admin.get(url(student)).data["revision"] == 1
    assert not TeachingConceptBlock.objects.filter(studio=studio).exists()


def test_demo_access_and_other_pupil_are_separate(authenticated_client, student, studio, teacher):
    admin = authenticated_client
    other = new_student(studio, "demo-peer")
    response = admin.post(url(student)+"demo/", {"operation":"load"}, format="json")
    assert response.status_code == 200, response.data
    assert admin.get(url(other)+"demo/").status_code == 404
    assert client_for(student.user).get(url(student)+"demo/").status_code == 403
    assert client_for(teacher.user).get(url(student)+"demo/").status_code == 403
    outside = User.objects.create_user(email="demo-outside@example.test", role="admin")
    outside_studio = Studio.objects.create(owner=outside, name="Outside demo")
    outsider = new_student(outside_studio,"demo-outside-student")
    assert admin.post(url(outsider)+"demo/", {"operation":"load"}, format="json").status_code == 404
    assert client_for(outside).get(url(student)+"demo/").status_code == 404


def test_demo_seed_spans_year_and_has_distinct_instruments():
    from datetime import date
    from apps.lessons.teaching_concept_demo import example_state
    state = example_state(["Klavier", "Gitarre"], date(2026, 12, 5), "de")
    dates = [date.fromisoformat(row["date"]) for row in state["events"]]
    assert (max(dates) - min(dates)).days == 51 * 7
    assert max(dates) <= date(2026, 12, 5)
    assert len(set(dates)) >= 40
    assert state["statuses"]["technique:coordination@Klavier"] == "difficulty"
    assert state["statuses"]["technique:coordination@Gitarre"] == "difficulty"
    assert all(not row.get("lessonId") for row in state["events"] + state["plan"])
    assert all(row["id"].startswith("demo:") for key in ("blocks", "events", "items", "plan") for row in state[key])


def test_repertoire_structure_and_performance_history(authenticated_client, student):
    client = authenticated_client
    state = empty_state()
    piece_id, movement, passage = map(str, (uuid4(), uuid4(), uuid4()))
    state["items"] = [{"id": piece_id, "domain": "repertoire", "title": "Sonatina", "composer": "Clementi",
                       "status": "done", "note": "", "startDate": "2026-02-01", "completionDate": "2026-03-01",
                       "parts": [{"id": movement, "title": "First movement", "kind": "movement", "bars": "", "note": "", "status": "secure"},
                                 {"id": passage, "parentId": movement, "title": "Development", "kind": "section", "bars": "16–23", "note": "", "status": "difficulty"}]}]
    def play(rating, parts):
        return {"id": str(uuid4()), "date": "2026-12-05", "kind": "play", "topics": [],
                "domains": ["repertoire"], "title": "Sonatina", "itemId": piece_id, "partIds": parts, "rating": rating}
    state["events"] = [play(4, [])]
    response = save(client, student, state, 0)
    assert response.status_code == 200, response.data
    state["events"].insert(0, play(2, [passage]))
    response = save(client, student, state, 1)
    assert response.status_code == 200, response.data
    stored = response.data["state"]
    assert stored["items"][0]["status"] == "done"
    assert [e["rating"] for e in stored["events"]] == [2, 4]
    assert stored["events"][0]["partIds"] == [passage]
    cycle = deepcopy(state)
    cycle["items"][0]["parts"][0]["parentId"] = passage
    assert save(client, student, cycle, 2).status_code == 400
    missing = deepcopy(state)
    missing["items"][0]["parts"].pop()
    assert save(client, student, missing, 2).status_code == 400
    wrong = deepcopy(state)
    wrong["events"].insert(0, play(2, [str(uuid4())]))
    assert save(client, student, wrong, 2).status_code == 400
    assert client.get(url(student)).data["state"]["items"][0]["parts"][1]["parentId"] == movement


def test_repertoire_legacy_reference_is_scoped(authenticated_client, student, studio, teacher):
    other = new_student(studio, "repertoire-other")
    foreign = StudentGoal.objects.create(student=other, teacher=teacher, title="Other pupil")
    state = empty_state()
    state["items"] = [{"id":str(uuid4()), "domain":"repertoire", "title":"Piece", "status":"working", "note":"", "legacyId":str(foreign.pk)}]
    assert save(authenticated_client, student, state, 0).status_code == 400
    own = StudentGoal.objects.create(student=student, teacher=teacher, title="Original")
    state["items"][0]["legacyId"] = str(own.pk)
    response = save(authenticated_client, student, state, 0)
    assert response.status_code == 200, response.data
    own.refresh_from_db()
    assert own.title == "Original"


def test_old_non_repertoire_items_round_trip(authenticated_client, student):
    state = empty_state()
    state["items"] = [{"id":str(uuid4()), "domain":"projects", "title":"Existing project", "status":"working", "note":""}]
    first = save(authenticated_client, student, state, 0)
    assert first.status_code == 200, first.data
    assert "startDate" not in first.data["state"]["items"][0]
    assert "parts" not in first.data["state"]["items"][0]
    second = save(authenticated_client, student, first.data["state"], 1)
    assert second.status_code == 200, second.data
