from copy import deepcopy
from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from apps.core.models import Family, FamilyAccess, Student, User
from apps.lessons.models import TeachingNoteContribution
from apps.resources.models import Resource

pytestmark = pytest.mark.django_db


def client(user):
    result = APIClient()
    result.force_authenticate(user=user)
    return result


def root(student, kind):
    return f"/api/lessons/teaching-concept/students/{student.pk}/{kind}/"


def guardian(student, studio):
    family = Family.objects.create(studio=studio, name="Note family")
    student.family = family
    student.save(update_fields=["family"])
    parent = User.objects.create_user(email="parent-notes@example.test", role="parent", is_approved=True)
    grant = FamilyAccess.objects.create(user=parent, family=family)
    grant.students.add(student)
    return client(parent)


def test_text_contribution_preserves_original_and_allows_versioned_own_edits(authenticated_client, student, studio, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    admin = authenticated_client
    pupil = client(student.user)
    parent = guardian(student, studio)
    path = root(student, "text-notes")
    data = {"id": str(uuid4()), "version": "", "markdown": "# Teacher"}
    original = admin.post(path, data, format="json")
    assert original.status_code == 201, original.data
    detail = path + data["id"] + "/"
    layer = {**data, "markdown": "Pupil answer", "layer": "student"}
    assert pupil.post(path, {**data, "markdown": "Overwrite"}, format="json").status_code == 403
    result = pupil.post(path, layer, format="json")
    assert result.status_code == 200, result.data
    assert pupil.post(path, layer, format="json").status_code == 200
    view = parent.get(detail).data
    assert view["markdown"] == "# Teacher"
    assert view["contribution"]["markdown"] == "Pupil answer"
    assert view["contribution"]["author"] == (student.user.get_full_name() or student.user.email)
    assert parent.post(path, layer, format="json").status_code == 403
    assert pupil.delete(detail, {"version": original.data["version"]}).status_code == 403
    assert pupil.post(path, {**layer, "markdown": "Stale edit"}, format="json").status_code == 409
    updated = admin.post(path, {**layer, "version": result.data["version"], "markdown": "Corrected answer"}, format="json")
    assert updated.status_code == 200, updated.data
    cleared = pupil.post(path, {**layer, "version": updated.data["version"], "markdown": ""}, format="json")
    assert cleared.status_code == 200
    assert admin.get(detail).data["markdown"] == "# Teacher"
    assert admin.get(detail).data["contribution"]["markdown"] == ""
    resource = Resource.objects.get(pk=data["id"])
    with resource.file.open("rb") as stream:
        assert stream.read() == b"# Teacher"


def test_new_pupil_note_cannot_be_deleted_through_material_api(authenticated_client, student, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    pupil = client(student.user)
    path = root(student, "text-notes")
    data = {"id": str(uuid4()), "layer": "student", "version": "", "markdown": "# My note"}
    result = pupil.post(path, data, format="json")
    assert result.status_code == 201, result.data
    detail = path + data["id"] + "/"
    assert pupil.get(detail).data["contribution"]["markdown"] == "# My note"
    material = f"/api/resources/library/{data['id']}/"
    assert pupil.delete(material).status_code == 403
    assert pupil.patch(material+"markdown/", {"version": result.data["base_version"], "markdown": "Overwrite"}, format="json").status_code == 403
    assert pupil.delete(detail, {"version": result.data["version"]}).status_code == 403
    assert TeachingNoteContribution.objects.filter(resource_id=data["id"]).exists()


def test_drawing_contribution_does_not_change_original_png_or_paper(authenticated_client, student, studio, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    pupil = client(student.user)
    parent = guardian(student, studio)
    path = root(student, "notes")
    drawing = {"paper": "staff", "height": 900, "strokes": [
        {"points": [{"x": 20, "y": 550}, {"x": 300, "y": 550}], "color": "#252525", "width": 4, "marker": False}
    ]}
    data = {"id": str(uuid4()), "version": "", "topic": "student:shared", "title": "Original", "drawing": drawing}
    original = authenticated_client.post(path, data, format="json")
    assert original.status_code == 201, original.data
    resource = Resource.objects.get(pk=data["id"])
    with resource.file.open("rb") as stream:
        original_bytes = stream.read()
    own = deepcopy(drawing)
    own["strokes"] = [{"points": [{"x": 20, "y": 550}, {"x": 300, "y": 550}], "color": "#000000", "width": 40, "marker": False, "opacity": 1, "tool": "eraser"}]
    result = pupil.post(path, {**data, "layer": "student", "drawing": own}, format="json")
    assert result.status_code == 200, result.data
    detail = path + data["id"] + "/"
    view = parent.get(detail, {"topic": data["topic"]}).data
    assert view["drawing"] == drawing
    assert view["contribution"]["drawing"] == own
    assert pupil.post(path, {**data, "layer": "student", "version": result.data["version"], "drawing": {**own, "paper": "grid"}}, format="json").status_code == 400
    assert pupil.post(path, {**data, "version": original.data["version"], "drawing": own}, format="json").status_code == 403
    resource.refresh_from_db()
    with resource.file.open("rb") as stream:
        assert stream.read() == original_bytes
    outsider = Student.objects.create(studio=studio, user=User.objects.create_user(email="notes-peer@example.test", role="student"))
    assert client(outsider.user).get(detail, {"topic": data["topic"]}).status_code == 404
    assert parent.post(path, {**data, "layer": "student", "drawing": own}, format="json").status_code == 403
    from io import BytesIO
    from PIL import Image
    preview = detail + "preview/"
    for actor in (authenticated_client, pupil, parent):
        response = actor.get(preview)
        assert response.status_code == 200
        assert response["Content-Type"] == "image/png"
        with Image.open(BytesIO(b"".join(response.streaming_content))) as thumb:
            assert thumb.width <= 440 and thumb.height <= 300
            # The pupil eraser must leave the teacher's dark line visible.
            x = round(160 * thumb.width / 1000)
            y = round(550 * thumb.height / 900)
            assert min(thumb.getpixel((x, y))) < 180
    assert client(outsider.user).get(preview).status_code == 404
