from copy import deepcopy
from uuid import uuid4
from urllib.parse import urlencode

import pytest
from PIL import Image
from rest_framework.test import APIClient

from apps.core.models import Student, Studio, User
from apps.lessons.models import TeachingConceptProfile
from apps.lessons.teaching_concept_serializers import empty_state
from apps.resources.models import Resource, ResourceFolder

pytestmark = pytest.mark.django_db
TOPIC = "reading:clefTreble"
ROOT = "/api/lessons/teaching-concept/students/"


def url(student):
    return ROOT + str(student.pk) + "/notes/"


def client(user):
    result = APIClient()
    result.force_authenticate(user=user)
    return result


def payload(paper="piano"):
    return {"id": str(uuid4()), "version": "", "topic": TOPIC, "title": "Violin clef",
            "drawing": {"paper": paper, "height": 900, "strokes": [
                {"points": [{"x": 20, "y": 550, "pressure": .3}, {"x": 300, "y": 550, "pressure": .8}],
                 "color": "#252525", "width": 4, "marker": False, "opacity": .9, "tool": "fountain"}
            ]}}


def test_archive_is_real_personal_material_and_round_trips(authenticated_client, student, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    api = authenticated_client
    data = payload()
    response = api.post(url(student), data, format="json")
    assert response.status_code == 201, response.data
    item = response.data
    resource = Resource.objects.get(pk=item["id"])
    assert resource.folder.name == "Notizen"
    assert resource.folder.parent_id == student.material_folder.pk
    assert resource.folder.studio_id == student.studio_id
    assert resource.folder.kind == "normal"
    assert resource.folder.audience == "inherit"
    assert resource.resource_type == "image" and resource.file.name.endswith(".png")
    with resource.file.open("rb") as f, Image.open(f) as image:
        assert image.size == (2000, 1800)
        assert image.getpixel((40, 1100)) != (255, 253, 248)
    detail = api.get(url(student)+item["id"]+"/", {"topic": TOPIC})
    assert detail.status_code == 200
    assert detail.data["drawing"] == data["drawing"]
    retry = api.post(url(student), data, format="json")
    assert retry.status_code == 200 and retry.data["id"] == item["id"]
    assert Resource.objects.filter(folder=resource.folder).count() == 1
    assert ResourceFolder.objects.filter(studio_id=student.studio_id, parent=student.material_folder, name="Notizen").count() == 1
    data["version"] = item["version"]
    data["drawing"]["paper"] = "tab"
    update = api.post(url(student), data, format="json")
    assert update.status_code == 200, update.data
    assert update.data["id"] == item["id"]
    assert update.data["version"] != item["version"]
    assert len(api.get(url(student), {"topic": TOPIC}).data) == 1
    assert api.get(url(student)+item["id"]+"/", {"topic": TOPIC}).data["drawing"]["paper"] == "tab"
    assert client(student.user).get("/api/resources/library/"+item["id"]+"/").status_code == 200
    assert client(student.user).get(url(student), {"topic": TOPIC}).status_code == 403
    data["drawing"]["paper"] = "grid"
    assert api.post(url(student), data, format="json").status_code == 409
    assert api.delete(url(student)+item["id"]+"/?topic="+TOPIC+"&version=stale").status_code == 409
    deleted = api.delete(url(student)+item["id"]+"/?"+urlencode({"topic": TOPIC, "version": update.data["version"]}))
    assert deleted.status_code == 204, deleted.data
    assert not Resource.objects.filter(pk=item["id"]).exists()


def test_notes_remain_scoped_by_pupil_and_topic(authenticated_client, student, studio, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    peer = Student.objects.create(studio=studio, user=User.objects.create_user(email="note-peer@example.test", role="student"))
    data = payload()
    result = authenticated_client.post(url(student), data, format="json")
    assert result.status_code == 201, result.data
    pk = result.data["id"]
    assert authenticated_client.get(url(peer), {"topic": TOPIC}).data == []
    assert authenticated_client.get(url(peer)+pk+"/", {"topic": TOPIC}).status_code == 404
    assert authenticated_client.get(url(student)+pk+"/", {"topic": "rhythm:pulse"}).status_code == 404
    assert client(peer.user).get("/api/resources/library/"+pk+"/").status_code == 404
    foreign = User.objects.create_user(email="other-note-admin@example.test", role="admin")
    Studio.objects.create(owner=foreign, name="Other")
    assert client(foreign).get(url(student), {"topic": TOPIC}).status_code == 404
    data["topic"] = "rhythm:pulse"
    data["version"] = result.data["version"]
    assert authenticated_client.post(url(student), data, format="json").status_code == 404


def test_legacy_drawings_untouched_and_invalid_geometry_rejected(authenticated_client, student, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    state = empty_state()
    state["drawings"] = {TOPIC: {"paper": "staff", "strokes": [
        {"points": [{"x": 20, "y": 20}], "width": 2, "color": "#222222", "marker": False}
    ]}}
    profile = TeachingConceptProfile.objects.create(student=student, state=state)
    assert authenticated_client.get(url(student), {"topic": TOPIC}).data == []
    assert not ResourceFolder.objects.filter(parent=student.material_folder, name="Notizen").exists()
    data = payload()
    broken = deepcopy(data)
    broken["drawing"]["height"] = 450
    assert authenticated_client.post(url(student), broken, format="json").status_code == 400
    assert authenticated_client.post(url(student), data, format="json").status_code == 201
    profile.refresh_from_db()
    assert profile.state == state
