from uuid import uuid4
import pytest
from rest_framework.test import APIClient
from apps.core.models import Student, Studio, User
from apps.resources.models import Resource

pytestmark = pytest.mark.django_db

def url(student):
    return "/api/lessons/teaching-concept/students/" + str(student.pk) + "/text-notes/"

def client(user):
    result = APIClient()
    result.force_authenticate(user=user)
    return result

def test_markdown_is_a_real_personal_resource_and_updates_in_place(authenticated_client, student, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    api = authenticated_client
    body = {"id": str(uuid4()), "version": "", "markdown": "# Übung\n\n**Fett** *kursiv* <u>unterstrichen</u>\n\n1. Anfang\n- [x] Fertig\n"}
    created = api.post(url(student), body, format="json")
    assert created.status_code == 201, created.data
    row = Resource.objects.get(pk=body["id"])
    assert row.folder.name == "Notizen" and row.folder.parent_id == student.material_folder.pk
    assert row.mime_type == "text/markdown" and row.file.name.endswith(".md")
    assert row.title.endswith("-Übung.md")
    assert row.file.name.endswith("/" + row.title)
    with row.file.open("rb") as stream:
        assert stream.read().decode("utf-8") == body["markdown"]
    assert api.get(url(student) + body["id"] + "/").data["markdown"] == body["markdown"]
    assert len(api.get(url(student)).data) == 1
    assert api.post(url(student), body, format="json").status_code == 200
    body["version"] = created.data["version"]
    body["markdown"] += "\nNeu"
    changed = api.post(url(student), body, format="json")
    assert changed.status_code == 200 and changed.data["id"] == body["id"]
    body["markdown"] += "\nVeraltet"
    assert api.post(url(student), body, format="json").status_code == 409
    assert Resource.objects.filter(folder=row.folder, category=row.category).count() == 1
    assert client(student.user).get(url(student)).status_code == 403

def test_text_notes_stay_scoped_to_student_and_studio(authenticated_client, student, studio, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    api = authenticated_client
    body = {"id": str(uuid4()), "markdown": "Test"}
    assert api.post(url(student), body, format="json").status_code == 201
    peer = Student.objects.create(studio=studio, user=User.objects.create_user(email="text-peer@example.test", role="student"))
    assert api.get(url(peer)).data == []
    assert api.get(url(peer) + body["id"] + "/").status_code == 404
    assert api.post(url(peer), body, format="json").status_code == 409
    outsider = User.objects.create_user(email="foreign-text@example.test", role="admin")
    Studio.objects.create(owner=outsider, name="Other")
    assert client(outsider).get(url(student)).status_code == 404

def test_external_markdown_edit_is_not_overwritten(authenticated_client, student, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    api = authenticated_client
    body = {"id": str(uuid4()), "version": "", "markdown": "Original"}
    result = api.post(url(student), body, format="json")
    assert result.status_code == 201
    row = Resource.objects.get(pk=body["id"])
    with open(row.file.path, "wb") as stream:
        stream.write(b"# Extern bearbeitet")
    body["version"] = result.data["version"]
    body["markdown"] = "Aus alter Ansicht"
    assert api.post(url(student), body, format="json").status_code == 409
    current = api.get(url(student) + body["id"] + "/")
    assert current.data["markdown"] == "# Extern bearbeitet"
    assert current.data["version"] != result.data["version"]


def test_material_editor_updates_same_markdown_resource_and_enforces_access(authenticated_client, student, studio, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    api = authenticated_client
    body = {"id": str(uuid4()), "version": "", "markdown": "## Testeintrag"}
    saved = api.post(url(student), body, format="json")
    assert saved.status_code == 201, saved.data
    other = api.post(url(student), {**body, "id": str(uuid4())}, format="json")
    assert other.status_code == 201
    assert other.data["title"] != saved.data["title"]
    resource = Resource.objects.get(pk=body["id"])
    material_url = f"/api/resources/library/{resource.pk}/markdown/"
    view = api.get(material_url)
    assert view.status_code == 200 and view.data["can_edit"] is True
    assert view.data["markdown"] == body["markdown"]
    payload = {"version": view.data["version"], "markdown": "## Umbenannter Titel\n\nNeuer Text"}
    # The protected personal note is visible to the pupil, but not writable
    # because the administrator is its uploader.
    pupil = client(student.user)
    read = pupil.get(material_url)
    assert read.status_code == 200 and read.data["can_edit"] is False
    assert pupil.patch(material_url, payload, format="json").status_code == 403
    changed = api.patch(material_url, payload, format="json")
    assert changed.status_code == 200 and changed.data["id"] == body["id"]
    assert changed.data["title"].endswith("-Umbenannter_Titel.md")
    assert api.get(url(student) + body["id"] + "/").data["markdown"] == payload["markdown"]
    assert api.patch(material_url, {**payload, "markdown": "Old version"}, format="json").status_code == 409
    assert Resource.objects.filter(pk=resource.pk).count() == 1
    peer = Student.objects.create(studio=studio, user=User.objects.create_user(email="markdown-peer@example.test", role="student"))
    assert client(peer.user).get(material_url).status_code == 404


def test_heading_filename_normalization():
    from apps.lessons.text_notes import heading_slug
    assert heading_slug("## Testeintrag falls noch was kommt") == "Testeintrag_falls_noch_was_kommt"
    assert heading_slug("## ../../Übung / A:B?") == "Übung_A_B"
    assert heading_slug("~~~\n# Falscher Titel\n~~~\n## Richtig") == "Richtig"
    assert heading_slug("Keine Überschrift") == "Notiz"
    assert len(heading_slug("## " + "ä" * 100).encode("utf-8")) <= 48


def test_delete_text_note_is_scoped_version_checked_and_removes_only_that_resource(authenticated_client, student, studio, settings, tmp_path, django_capture_on_commit_callbacks):
    settings.MEDIA_ROOT = str(tmp_path)
    api = authenticated_client
    first = api.post(url(student), {"id": str(uuid4()), "markdown": "## First"}, format="json")
    second = api.post(url(student), {"id": str(uuid4()), "markdown": "## Second"}, format="json")
    assert first.status_code == second.status_code == 201
    row = Resource.objects.get(pk=first.data["id"])
    storage, name = row.file.storage, row.file.name
    target = url(student) + str(row.pk) + "/"
    version = first.data["version"]
    peer = Student.objects.create(studio=studio, user=User.objects.create_user(email="delete-peer@example.test", role="student"))
    assert api.delete(url(peer) + str(row.pk) + "/?version=" + version).status_code == 404
    assert client(student.user).delete(target + "?version=" + version).status_code == 403
    assert api.delete(target).status_code == 400
    assert api.delete(target + "?version=stale").status_code == 409
    assert storage.exists(name)
    with django_capture_on_commit_callbacks(execute=True):
        result = api.delete(target + "?version=" + version)
    assert result.status_code == 204, result.data
    assert not Resource.objects.filter(pk=row.pk).exists()
    assert not storage.exists(name)
    assert api.get(target).status_code == 404
    assert [entry["id"] for entry in api.get(url(student)).data] == [second.data["id"]]
    assert api.delete(target + "?version=" + version).status_code == 404
