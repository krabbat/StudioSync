from copy import deepcopy
from io import BytesIO
from uuid import uuid4
from urllib.parse import urlencode

import pytest
from PIL import Image
from rest_framework.test import APIClient

from apps.core.models import Student, Studio, User
from apps.lessons.models import TeachingConceptProfile
from apps.lessons.teaching_concept_serializers import empty_state, DrawingSerializer
from apps.lessons.handwritten_notes import render_note, paper_lines, music_system_starts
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


def eraser_stroke(x=200, opacity=1, width=20, y=100):
    return {"tool": "eraser", "color": "#000000", "marker": False, "width": width,
            "opacity": opacity, "points": [{"x": x, "y": y}]}


def ink_stroke(color="#000000"):
    return {"tool": "felt", "color": color, "marker": False, "width": 20,
            "opacity": 1, "points": [{"x": 100, "y": 100}, {"x": 300, "y": 100}]}


def raster(drawing):
    with Image.open(BytesIO(render_note(drawing))) as image:
        return image.copy()


def test_area_eraser_alpha_preserves_surrounding_ink_and_paper():
    drawing = {"paper": "grid", "strokes": [ink_stroke()]}
    original = raster(drawing)
    paper = raster({"paper": "grid", "strokes": []})
    drawing["strokes"].append(eraser_stroke(opacity=.5))
    faded = raster(drawing)
    # A single partial erase removes half of existing ink; nearby ink stays.
    assert original.getpixel((400, 200)) == (0, 0, 0)
    assert all(abs(v - p*.5) <= 2 for v,p in zip(faded.getpixel((400, 200)), paper.getpixel((400, 200))))
    assert faded.getpixel((300, 200)) == original.getpixel((300, 200))
    # A tip smaller than the ink thickness leaves both outer edges intact.
    drawing["strokes"][-1] = eraser_stroke(width=6)
    narrow = raster(drawing)
    assert narrow.getpixel((400, 200)) == paper.getpixel((400, 200))
    assert narrow.getpixel((400, 214)) == original.getpixel((400, 214))
    drawing["strokes"][-1] = eraser_stroke(opacity=.5)
    drawing["strokes"].append(eraser_stroke(opacity=.5))
    twice = raster(drawing)
    assert all(abs(v - p*.75) <= 2 for v,p in zip(twice.getpixel((400, 200)), paper.getpixel((400, 200))))
    drawing["strokes"].append(eraser_stroke())
    erased = raster(drawing)
    assert erased.getpixel((400, 200)) == paper.getpixel((400, 200))
    # New ink is not affected by an earlier erase.
    drawing["strokes"].append(ink_stroke("#ff0000"))
    assert raster(drawing).getpixel((400, 200)) == (255, 0, 0)


def test_area_eraser_applies_to_composited_ink_not_each_line_separately():
    drawing = {"paper": "blank", "strokes": [ink_stroke(), ink_stroke(), eraser_stroke(opacity=.5)]}
    result = raster(drawing)
    assert all(abs(v - p*.5) <= 2 for v,p in zip(result.getpixel((400, 200)), (255, 253, 248)))


def test_eraser_width_and_opacity_validation_preserves_pen_limits():
    drawing = {"paper": "blank", "strokes": [ink_stroke(), eraser_stroke(width=100, opacity=.25)]}
    serializer = DrawingSerializer(data=drawing)
    assert serializer.is_valid(), serializer.errors
    assert serializer.validated_data["strokes"][-1]["opacity"] == .25
    invalid = deepcopy(drawing)
    invalid["strokes"][0]["width"] = 41
    assert not DrawingSerializer(data=invalid).is_valid()
    invalid = deepcopy(drawing)
    invalid["strokes"][-1]["points"][0]["pressure"] = .5
    assert not DrawingSerializer(data=invalid).is_valid()
    invalid = deepcopy(drawing)
    invalid["strokes"][-1]["opacity"] = 1.1
    assert not DrawingSerializer(data=invalid).is_valid()


def test_eraser_archive_roundtrip(authenticated_client, student, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    data = payload("staff")
    data["drawing"]["strokes"] = [ink_stroke(), eraser_stroke(opacity=.4, width=18)]
    created = authenticated_client.post(url(student), data, format="json")
    assert created.status_code == 201, created.data
    note = created.data
    detail = authenticated_client.get(url(student)+note["id"]+"/", {"topic": TOPIC})
    assert detail.status_code == 200
    assert detail.data["drawing"] == data["drawing"]
    data["version"] = note["version"]
    data["drawing"]["strokes"].pop()
    updated = authenticated_client.post(url(student), data, format="json")
    assert updated.status_code == 200, updated.data
    assert updated.data["id"] == note["id"]
    resource = Resource.objects.get(pk=note["id"])
    with resource.file.open("rb") as f, Image.open(f) as image:
        assert image.getpixel((400,200)) == (0,0,0)


@pytest.mark.parametrize("paper", ["staff", "piano", "tab"])
def test_music_header_preserves_old_coordinates_and_reserves_title_space(paper):
    old = list(music_system_starts(paper, 450, False))
    new = list(music_system_starts(paper, 450, True))
    assert new[0] - old[0] == 48
    assert list(paper_lines(paper)) == list(paper_lines(paper, 450, False))
    assert all(min(y1,y2) >= 76 and max(y1,y2) <= 446
               for _,y1,_,y2,_ in paper_lines(paper, 450, True))
    drawing = {"paper": paper, "strokes": [], "musicHeader": True}
    serializer = DrawingSerializer(data=drawing)
    assert serializer.is_valid(), serializer.errors
    assert serializer.validated_data["musicHeader"] is True
    image = raster(drawing)
    assert image.crop((0,0,2000,140)).getcolors(1) == [(280000,(255,253,248))]

def test_all_drawings_share_one_pupil_archive(authenticated_client, student, studio, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    api = authenticated_client
    first = payload()
    second = payload()
    second["topic"] = "rhythm:pulse"
    a = api.post(url(student), first, format="json")
    b = api.post(url(student), second, format="json")
    assert a.status_code == b.status_code == 201
    all_notes = api.get(url(student), {"all": "1"}).data
    assert {row["id"] for row in all_notes} == {a.data["id"], b.data["id"]}
    assert {row["topic"] for row in all_notes} == {TOPIC, "rhythm:pulse"}
    peer = Student.objects.create(studio=studio, user=User.objects.create_user(email="all-note-peer@example.test", role="student"))
    assert api.get(url(peer), {"all": "1"}).data == []
    assert client(student.user).get(url(student), {"all": "1"}).status_code == 403
    assert api.get(url(student) + b.data["id"] + "/", {"topic": "rhythm:pulse"}).status_code == 200


def test_compact_piano_template_matches_screen_geometry_and_keeps_legacy_notes():
    height = 635
    assert list(music_system_starts("piano", height, True, 2)) == [100, 284, 468]
    lines = list(paper_lines("piano", height, True, 2))
    horizontal = [y1 for x1,y1,x2,y2,_ in lines if x1 == 32 and y1 == y2]
    assert len(horizontal) == 30
    assert horizontal[:10] == [100,109,118,127,136,172,181,190,199,208]
    assert min(min(y1,y2) for _,y1,_,y2,_ in lines) == 100
    assert max(max(y1,y2) for _,y1,_,y2,_ in lines) == 576
    for paper in ("blank", "grid", "lined", "staff", "tab"):
        assert list(paper_lines(paper,height,True,2)) == list(paper_lines(paper,height,True))
    drawing = {"paper":"piano", "height":height, "musicHeader":True, "pianoLayout":2, "strokes":[]}
    serializer = DrawingSerializer(data=drawing)
    assert serializer.is_valid(), serializer.errors
    assert serializer.validated_data["pianoLayout"] == 2
    image = raster(serializer.validated_data)
    assert image.getpixel((100, 198)) == (255,253,248)
    assert image.getpixel((100, 200)) == (85,85,85)
    assert image.getpixel((100, 1152)) == (85,85,85)
    legacy = {key:value for key,value in drawing.items() if key != "pianoLayout"}
    legacy_serializer = DrawingSerializer(data=legacy)
    assert legacy_serializer.is_valid()
    assert "pianoLayout" not in legacy_serializer.validated_data
    assert list(music_system_starts("piano",height,True)) == [76,286]
