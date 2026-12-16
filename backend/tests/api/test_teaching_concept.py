from copy import deepcopy
from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Student, Studio, User, Family, FamilyAccess
from apps.lessons.models import Lesson, LessonPlan, StudentGoal, TeachingConceptProfile, TeachingConceptBlock, RepertoireWork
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
    assert client_for(student.user).get(url(student)).status_code == 200
    assert client_for(student.user).get(url(outsider)).status_code == 404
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
    deleted = state["events"][1]["id"]
    assert admin.put(url(student), {"revision":2,"state":modified,"deletedEventIds":[deleted]}, format="json").status_code == 200
    other = new_student(studio, "other")
    assert admin.get(url(other)).data["state"] == empty_state()
    assert len(admin.get(url(student)).data["state"]["events"]) == 1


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


def test_demo_endpoint_removed(authenticated_client, student):
    assert authenticated_client.post(url(student)+"demo/", {"operation":"load"}, format="json").status_code in (404, 405)
    assert "demo_available" not in authenticated_client.get(url(student)).data


def test_repertoire_structure_and_performance_history(authenticated_client, student):
    client = authenticated_client
    state = empty_state()
    piece_id, movement, passage = map(str, (uuid4(), uuid4(), uuid4()))
    work = client.post(url(student)+"works/", {"kind":"person","last_name":"Clementi","title":"Sonatina"}, format="json").data
    assert work["id"]
    state["items"] = [{"id": piece_id, "domain": "repertoire", "title": "Sonatina", "composer": "Clementi", "workId":work["id"],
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
    work = authenticated_client.post(url(student)+"works/", {"kind":"group","group_name":"Band","title":"Piece"}, format="json").data
    state["items"] = [{"id":str(uuid4()), "domain":"repertoire", "workId":work["id"], "title":"Piece", "status":"working", "note":"", "legacyId":str(foreign.pk)}]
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


def test_catalogue_identity_and_deletion_are_independent(authenticated_client, student, studio):
    client = authenticated_client
    data = {"kind":"person","first_name":"Johann Sebastian","last_name":"Bach","title":"Prelude"}
    a = client.post(url(student)+"works/", data, format="json")
    b = client.post(url(student)+"works/", data, format="json")
    assert a.status_code == b.status_code == 200
    assert a.data["id"] == b.data["id"]
    work_id = a.data["id"]
    state = empty_state()
    item = {"id":str(uuid4()),"domain":"repertoire","workId":work_id,"title":"Wrong title","composer":"Wrong name","status":"working","note":""}
    state["items"] = [item]
    result = save(client, student, state, 0)
    assert result.status_code == 200, result.data
    assert result.data["state"]["items"][0]["title"] == "Prelude"
    assert result.data["state"]["items"][0]["composer"] == "Johann Sebastian Bach"
    peer = new_student(studio, "catalogue-peer")
    assert save(client, peer, state, 0).status_code == 200
    RepertoireWork.objects.filter(pk=work_id).update(title="Corrected prelude")
    assert client.get(url(student)).data["state"]["items"][0]["title"] == "Corrected prelude"
    assert save(client, student, empty_state(), 1).status_code == 200
    assert RepertoireWork.objects.filter(pk=work_id).exists()
    assert len(client.get(url(peer)).data["state"]["items"]) == 1


def test_explicit_repertoire_deletion_and_note_removal(authenticated_client, student):
    client = authenticated_client
    work = client.post(url(student)+"works/", {"kind":"person","last_name":"Bach","title":"Prelude"}, format="json").data
    item_id, part_id, play_id = map(str, (uuid4(), uuid4(), uuid4()))
    state = empty_state()
    state["items"] = [{"id":item_id,"domain":"repertoire","workId":work["id"],"title":"Prelude","status":"working","note":"",
                       "parts":[{"id":part_id,"title":"A","kind":"section","bars":"","status":"working","note":""}]}]
    state["events"] = [{"id":play_id,"date":"2026-12-05","kind":"play","domains":["repertoire"],"topics":[],
                        "title":"Prelude · A","itemId":item_id,"partIds":[part_id],"rating":2,"note":"Mistake"}]
    assert save(client, student, state, 0).status_code == 200
    del state["events"][0]["note"]
    response = client.put(url(student), {"revision":1,"state":state,"clearedNoteIds":[play_id]}, format="json")
    assert response.status_code == 200, response.data
    assert "note" not in response.data["state"]["events"][0]
    state["events"] = []
    state["items"][0]["parts"] = []
    response = client.put(url(student), {"revision":2,"state":state,"deletedEventIds":[play_id]}, format="json")
    assert response.status_code == 200, response.data
    assert response.data["state"]["events"] == []
    assert response.data["state"]["items"][0]["parts"] == []
    assert save(client, student, empty_state(), 3).status_code == 200
    assert RepertoireWork.objects.filter(pk=work["id"]).exists()


def test_repertoire_classification_round_trip(authenticated_client, student):
    client = authenticated_client
    work = client.post(url(student)+"works/", {"kind":"person","last_name":"Bach","title":"Prelude"}, format="json").data
    state = empty_state()
    state["items"] = [{"id":str(uuid4()),"domain":"repertoire","workId":work["id"],"title":"Prelude",
                       "status":"done","note":"","isExercise":True,"performanceReady":False}]
    result = save(client, student, state, 0)
    assert result.status_code == 200, result.data
    item = client.get(url(student)).data["state"]["items"][0]
    assert item["isExercise"] is True
    assert item["performanceReady"] is False
    state["items"][0]["performanceReady"] = True
    assert save(client, student, state, 1).status_code == 400
    state["items"][0]["isExercise"] = False
    result = save(client, student, state, 1)
    assert result.status_code == 200, result.data
    assert result.data["state"]["items"][0]["performanceReady"] is True


def test_performance_ready_rating_requires_entire_piece(authenticated_client, student):
    client = authenticated_client
    work = client.post(url(student)+"works/", {"kind":"person","last_name":"Bach","title":"Prelude"}, format="json").data
    item_id, part_id = map(str, (uuid4(), uuid4()))
    state = empty_state()
    state["items"] = [{"id":item_id,"domain":"repertoire","workId":work["id"],"title":"Prelude","status":"done","note":"",
                       "parts":[{"id":part_id,"title":"A","kind":"section","bars":"","status":"secure","note":""}]}]
    event = {"id":str(uuid4()),"date":"2026-12-05","kind":"play","domains":["repertoire"],"topics":[],
             "title":"Prelude","itemId":item_id,"partIds":[part_id],"rating":5}
    state["events"] = [event]
    assert save(client, student, state, 0).status_code == 400
    event["partIds"] = []
    result = save(client, student, state, 0)
    assert result.status_code == 200, result.data
    assert client.get(url(student)).data["state"]["events"][0]["rating"] == 5
    state["events"].insert(0, {**event,"id":str(uuid4()),"rating":3})
    result = save(client, student, state, 1)
    assert result.status_code == 200, result.data
    assert [e["rating"] for e in result.data["state"]["events"]] == [3,5]


def test_today_scheduled_lesson_included_until_berlin_midnight(authenticated_client, student, studio, teacher):
    from datetime import datetime, timezone as utc
    from unittest.mock import patch
    now = datetime(2026, 12, 7, 18, 0, tzinfo=utc.utc)
    today = Lesson.objects.create(studio=studio, teacher=teacher, student=student,
                                  scheduled_start=now+timedelta(hours=2),
                                  scheduled_end=now+timedelta(hours=2, minutes=45))
    tomorrow = Lesson.objects.create(studio=studio, teacher=teacher, student=student,
                                     scheduled_start=now+timedelta(hours=5, minutes=10),
                                     scheduled_end=now+timedelta(hours=5, minutes=55))
    with patch("apps.lessons.teaching_concept_views.timezone.now", return_value=now):
        response = authenticated_client.get(url(student))
    assert response.status_code == 200, response.data
    lessons = {str(row["id"]): row for row in response.data["profile"]["lessons"]}
    assert str(today.pk) in lessons and lessons[str(today.pk)]["status"] == "scheduled"
    assert lessons[str(today.pk)]["end"] == today.scheduled_end
    assert lessons[str(today.pk)]["appointment_status"] == "scheduled"
    assert str(tomorrow.pk) not in lessons
    today.refresh_from_db()
    assert today.status == "scheduled"


def test_recorded_timestamp_roundtrip_with_old_events(authenticated_client, student):
    state = empty_state()
    old = attempt(1)
    state["events"] = [old]
    assert save(authenticated_client, student, state, 0).status_code == 200
    new = attempt(3, recordedAt="2026-12-07T17:58:30.123Z")
    state["events"].insert(0, new)
    response = save(authenticated_client, student, state, 1)
    assert response.status_code == 200, response.data
    assert response.data["state"]["events"][0]["recordedAt"].startswith("2026-12-07T17:58:30")
    assert "recordedAt" not in response.data["state"]["events"][1]
    # The next save from the same browser still sends the original ISO value.
    state["events"].insert(0, attempt(4, recordedAt="2026-12-07T18:00:00.000Z"))
    response = save(authenticated_client, student, state, 2)
    assert response.status_code == 200, response.data
    changed = deepcopy(state)
    changed["events"][1]["recordedAt"] = "2026-12-07T18:59:00Z"
    assert save(authenticated_client, student, changed, 3).status_code == 409


def test_board_overview_sorts_by_last_played_not_student_name(authenticated_client, student):
    state = empty_state()
    for title, day in (("A first", "2026-12-01"), ("Z recent", "2026-12-07"), ("No rating", None)):
        item_id = str(uuid4())
        state["items"].append({"id": item_id, "domain": "repertoire", "title": title,
                               "status": "working", "note": ""})
        if day:
            state["events"].append({"id": str(uuid4()), "date": day, "kind": "play",
                                    "domains": ["repertoire"], "topics": [], "itemId": item_id,
                                    "title": title, "rating": 3})
    TeachingConceptProfile.objects.create(student=student, state=state)
    response = authenticated_client.get(ROOT+"board-overview/")
    assert response.status_code == 200, response.data
    rows = [r for r in response.data if r["student"] == str(student.pk)]
    assert [r["title"] for r in rows] == ["Z recent", "A first", "No rating"]


def test_future_project_categories_and_existing_history(authenticated_client, student, studio):
    state = empty_state()
    state["statuses"]["projects:projectTheme"] = "working"
    old = {"id": str(uuid4()), "domain": "projects", "title": "Original idea",
           "status": "paused", "note": "Original note"}
    state["items"] = [old]
    response = save(authenticated_client, student, state, 0)
    assert response.status_code == 200, response.data
    state = deepcopy(response.data["state"])
    state["projectCategories"] = ["Film music"]
    idea = {"id": str(uuid4()), "domain": "projects", "title": "Discover musical ideas",
            "status": "working", "note": "", "projectCategory": "custom:Film music",
            "projectCreated": "2026-12-09"}
    state["items"].append(idea)
    state["statuses"]["projects:projectInterest"] = "introduced"
    state["plan"].append({"id": str(uuid4()), "title": "Explore interests",
                          "topics": ["projects:projectInterest"], "done": False})
    response = save(authenticated_client, student, state, 1)
    assert response.status_code == 200, response.data
    restored = authenticated_client.get(url(student)).data["state"]
    assert restored["items"] == [old, idea]
    assert restored["projectCategories"] == ["Film music"]
    assert restored["statuses"]["projects:projectTheme"] == "working"
    assert restored["statuses"]["projects:projectInterest"] == "introduced"
    assert authenticated_client.get(url(new_student(studio, "project-peer"))).data["state"] == empty_state()
    invalid = deepcopy(restored)
    invalid["items"][1]["projectCategory"] = "custom:Missing"
    assert save(authenticated_client, student, invalid, 2).status_code == 400
    invalid = deepcopy(restored)
    invalid["projectCategories"] = ["Film music", "FILM MUSIC"]
    assert save(authenticated_client, student, invalid, 2).status_code == 400


def test_planning_piece_links_and_order_are_pupil_scoped(authenticated_client, student, studio, teacher):
    state = empty_state()
    legacy = StudentGoal.objects.create(student=student, teacher=teacher, title="Original piece")
    topic = {"id": str(uuid4()), "title": "Cadences", "topics": ["harmony:cadences"], "done": False}
    piece = {"id": str(uuid4()), "title": "Original piece", "topics": ["repertoire:pieces"],
             "pieceId": "legacy:" + str(legacy.pk), "done": False}
    state["plan"] = [topic, piece]
    response = save(authenticated_client, student, state, 0)
    assert response.status_code == 200, response.data
    state = deepcopy(response.data["state"])
    state["plan"].reverse()
    state["plan"][0]["done"] = True
    response = save(authenticated_client, student, state, 1)
    assert response.status_code == 200, response.data
    restored = authenticated_client.get(url(student)).data["state"]
    assert restored["plan"] == [dict(piece, done=True), topic]
    other = new_student(studio, "planning-peer")
    other_goal = StudentGoal.objects.create(student=other, teacher=teacher, title="Other pupil")
    invalid = deepcopy(restored)
    invalid["plan"][0]["pieceId"] = "legacy:" + str(other_goal.pk)
    assert save(authenticated_client, student, invalid, 2).status_code == 400


def test_shared_block_library_updates_across_pupils(authenticated_client, student, studio):
    client = authenticated_client
    peer = new_student(studio, "block-peer")
    created = client.post(url(student)+"blocks/", {
        "title": "Arpeggio", "instructions": "Play slowly", "minutes": 5,
        "topics": ["technique:coordination"], "instruments": ["piano", "accordion"],
        "learning_goal": "Independent hands",
        "external_links": [{"title": "Reference", "url": "https://example.com/exercise"}],
    }, format="json")
    assert created.status_code == 201, created.data
    block_id = created.data["id"]
    updated = client.patch(url(peer)+"blocks/"+block_id+"/", {"title": "Updated exercise"}, format="json")
    assert updated.status_code == 200, updated.data
    assert updated.data["instruments"] == ["piano", "accordion"]
    assert updated.data["learning_goal"] == "Independent hands"
    assert updated.data["external_links"][0]["url"] == "https://example.com/exercise"
    assert client.get(url(student)).data["profile"]["studio_blocks"][0]["title"] == "Updated exercise"
    assert client.get(url(peer)).data["state"] == empty_state()
    assert client.get(url(student)+"blocks/").status_code == 200
    assert client.patch(url(student)+"blocks/"+block_id+"/", {"material_ids": [str(uuid4())]}, format="json").status_code == 400
    assert client.patch(url(student)+"blocks/"+block_id+"/", {"link_ids": [str(uuid4())]}, format="json").status_code == 400
    assert client.patch(url(student)+"blocks/"+block_id+"/", {"external_links": [{"url": "ftp://example.com/file"}]}, format="json").status_code == 400
    assert client_for(student.user).patch(url(student)+"blocks/"+block_id+"/", {"title": "Denied"}, format="json").status_code == 403


def test_shared_block_references_stay_in_studio_and_outside_personal_folders(authenticated_client, student, studio):
    from apps.resources.models import Resource, ResourceFolder, LinkLibraryEntry
    client = authenticated_client
    material = Resource.objects.create(studio=studio, title="Teacher material", resource_type="pdf")
    student_root, _ = ResourceFolder.objects.get_or_create(studio=studio, kind="students", defaults={"name": "Student folders"})
    personal, _ = ResourceFolder.objects.get_or_create(student=student, defaults={
        "studio": studio, "kind": "personal", "parent": student_root, "name": "Personal material",
    })
    private_material = Resource.objects.create(studio=studio, title="Personal exercise", resource_type="pdf", folder=personal)
    link = LinkLibraryEntry.objects.create(studio=studio, kind="link", title="Example", original_url="https://example.com/")
    outsider = User.objects.create_user(email="block-outsider@example.test", role="admin")
    other_studio = Studio.objects.create(owner=outsider, name="Other studio")
    other_link = LinkLibraryEntry.objects.create(studio=other_studio, kind="link", title="Other", original_url="https://example.org/")
    options = client.get(url(student)+"blocks/").data
    assert str(material.pk) in [m["id"] for m in options["materials"]]
    assert str(private_material.pk) not in [m["id"] for m in options["materials"]]
    assert str(other_link.pk) not in [m["id"] for m in options["library_links"]]
    payload = {"title": "Shared", "instructions": "", "minutes": 5, "topics": ["rhythm:pulse"],
               "material_ids": [str(material.pk)], "link_ids": [str(link.pk)]}
    response = client.post(url(student)+"blocks/", payload, format="json")
    assert response.status_code == 201, response.data
    assert response.data["materials"][0]["id"] == str(material.pk)
    assert response.data["library_links"][0]["id"] == str(link.pk)
    detail = url(student)+"blocks/"+response.data["id"]+"/"
    assert client.patch(detail, {"material_ids": [str(private_material.pk)]}, format="json").status_code == 400
    assert client.patch(detail, {"link_ids": [str(other_link.pk)]}, format="json").status_code == 400
    assert not Resource.objects.get(pk=material.pk).is_public
    assert client.delete(detail).status_code == 204
    assert Resource.objects.filter(pk=material.pk).exists()
    assert LinkLibraryEntry.objects.filter(pk=link.pk).exists()



def test_family_and_student_concept_reads_are_scoped(authenticated_client, student, studio, teacher):
    family = Family.objects.create(studio=studio, name="Family")
    student.family = family
    student.save(update_fields=["family"])
    sibling = new_student(studio, "ungranted")
    sibling.family = family
    sibling.save(update_fields=["family"])
    parent = User.objects.create_user(email="guardian@example.test", role="parent", is_active=True, is_approved=True)
    grant = FamilyAccess.objects.create(user=parent, family=family)
    grant.students.add(student)
    private = StudentGoal.objects.create(student=student, teacher=teacher, title="Private teacher note", is_private=True)
    public = StudentGoal.objects.create(student=student, teacher=teacher, title="Public instruction", is_private=False)
    state = empty_state()
    state["items"] = [{"id": "public-piece", "domain": "repertoire", "title": "Piece", "status": "working", "note": ""}]
    state["items"].append({"id": "private-derived", "domain": "repertoire", "title": "Private derived", "status": "working", "note": "", "legacyId": str(private.pk)})
    TeachingConceptProfile.objects.create(student=student, state=state)
    TeachingConceptProfile.objects.create(student=sibling, state=empty_state())
    for client in (client_for(student.user), client_for(parent)):
        assert {str(row["id"]) for row in client.get(ROOT).data} == {str(student.pk)}
        data = client.get(url(student)).data
        assert {str(row["id"]) for row in data["profile"]["board"]} == {str(public.pk)}
        assert data["profile"]["templates"] == []
        assert [row["id"] for row in data["state"]["items"]] == ["public-piece"]
        assert client.get(url(sibling)).status_code == 404
        rows = client.get(ROOT+"board-overview/").data
        assert [(row["student"], row["id"]) for row in rows] == [(str(student.pk), "public-piece")]
        assert save(client, student, state, data["revision"]).status_code == 403
        assert client.post(url(student)+"blocks/", {}, format="json").status_code == 403
        assert client.post(url(student)+"text-notes/", {}, format="json").status_code == 403
        assert client.post(url(student)+"notes/", {}, format="json").status_code == 403
        assert client.get(url(sibling)+"text-notes/").status_code == 404
    grant.revoked_at = timezone.now()
    grant.save(update_fields=["revoked_at"])
    assert client_for(parent).get(url(student)).status_code == 404


def test_section_extensions_from_any_profile_are_automatic(authenticated_client, student, studio):
    client = authenticated_client
    other = new_student(studio, "section-template-peer")
    third = new_student(studio, "section-template-third")
    work = client.post(url(student)+"works/", {"kind":"person","last_name":"Beethoven","title":"Für Elise"}, format="json").data
    root, child, piece = map(str, (uuid4(), uuid4(), uuid4()))
    state = empty_state()
    state["items"] = [{"id":piece, "domain":"repertoire", "title":"Für Elise", "workId":work["id"],
                       "status":"working", "note":"private piece note", "parts":[
        {"id":root,"title":"A","kind":"section","bars":"1–22","note":"private note","status":"secure"}]}]
    assert save(client, student, state, 0).status_code == 200
    state["items"][0]["parts"].append({"id":child,"parentId":root,"title":"A1","kind":"section","bars":"1–8","note":"private","status":"difficulty"})
    assert save(client, student, state, 1).status_code == 200
    detail = url(other)+"works/"+work["id"]+"/"
    neutral = client.get(detail).data["section_template"]
    assert [r["title"] for r in neutral] == ["A", "A1"]
    assert neutral[1]["parentId"] == neutral[0]["id"]
    assert all(set(r) <= {"id", "title", "kind", "bars", "parentId"} for r in neutral)
    assert client_for(other.user).get(detail).status_code == 403
    peer = empty_state()
    peer["items"] = [{"id":str(uuid4()),"domain":"repertoire","title":"Für Elise","workId":work["id"],
                      "status":"working","note":"","parts":[]}]
    assert save(client, other, peer, 0).status_code == 200
    snapshot = client.get(url(other)).data
    peer = deepcopy(snapshot["state"])
    imported = peer["items"][0]["parts"]
    assert [r["title"] for r in imported] == ["A","A1"]
    assert imported[0]["id"] != root and imported[1]["parentId"] == imported[0]["id"]
    assert all(r["status"] == "open" and not r["note"] for r in imported)
    # Extend from the second profile, without manually saving a template.
    imported.append({"id":str(uuid4()),"parentId":imported[0]["id"],"title":"A2","kind":"section","bars":"9–16","status":"difficulty","note":"second pupil only"})
    assert save(client, other, peer, snapshot["revision"]).status_code == 200
    extended = client.get(detail).data["section_template"]
    assert [r["title"] for r in extended] == ["A","A1","A2"]
    assert extended[-1]["parentId"] == neutral[0]["id"]
    assert client.get(url(third)+"works/"+work["id"]+"/").data["section_template"] == extended
    original = client.get(url(student)).data
    parts = original["state"]["items"][0]["parts"]
    assert [r["title"] for r in parts] == ["A","A1","A2"]
    assert parts[0]["id"] == root and parts[0]["status"] == "secure" and parts[0]["note"] == "private note"
    assert parts[-1]["parentId"] == root and parts[-1]["status"] == "open" and parts[-1]["note"] == ""
    # No duplicates on repeat reads or on an ordinary save.
    assert client.get(url(student)).data["state"]["items"][0]["parts"] == parts
    assert save(client, student, original["state"], original["revision"]).status_code == 200
    assert client.get(detail).data["section_template"] == extended
    # A local deletion is not a deletion of the work's shared structure.
    original = client.get(url(student)).data
    original["state"]["items"][0]["parts"].pop()
    assert save(client, student, original["state"], original["revision"]).status_code == 200
    assert [r["title"] for r in client.get(url(student)).data["state"]["items"][0]["parts"]] == ["A","A1"]
    assert client.get(detail).data["section_template"] == extended
    assert client.post(detail+"section-template/", {"itemId":peer["items"][0]["id"]}, format="json").status_code in (404,405)


def test_merge_migration_recovers_previously_frozen_sections(authenticated_client, student, studio):
    from django.apps import apps
    from django.db import connection
    from types import SimpleNamespace
    from importlib import import_module

    client = authenticated_client
    other = new_student(studio, "old-template-peer")
    work = client.post(url(student)+"works/", {"kind":"person","last_name":"Bach","title":"Prelude"}, format="json").data
    state = empty_state()
    state["items"] = [{"id":str(uuid4()), "domain":"repertoire","title":"Prelude","workId":work["id"],
                       "status":"working","note":"","parts":[{"id":str(uuid4()),"title":"A","kind":"section","bars":"1–4","status":"secure","note":"personal"}]}]
    TeachingConceptProfile.objects.create(student=student,state=state)
    peer = deepcopy(state)
    peer["items"][0]["id"] = str(uuid4())
    peer["items"][0]["parts"].append({"id":str(uuid4()),"title":"B","kind":"section","bars":"5–8","status":"difficulty","note":"other"})
    TeachingConceptProfile.objects.create(student=other,state=peer)
    RepertoireWork.objects.filter(pk=work["id"]).update(section_template={"conflict":True})
    migrate = import_module("apps.lessons.migrations.0028_merge_repertoire_sections").backfill
    migrate(apps, SimpleNamespace(connection=connection))
    detail = url(other)+"works/"+work["id"]+"/"
    assert {r["title"] for r in client.get(detail).data["section_template"]} == {"A","B"}
    original = client.get(url(student)).data["state"]["items"][0]["parts"]
    assert original[0]["id"] == state["items"][0]["parts"][0]["id"]
    assert original[0]["note"] == "personal" and original[0]["status"] == "secure"
    assert {r["title"] for r in original} == {"A","B"}
    assert next(r for r in original if r["title"] == "B")["note"] == ""
