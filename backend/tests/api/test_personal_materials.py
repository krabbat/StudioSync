from django.core.files.uploadedfile import SimpleUploadedFile
import pytest
from rest_framework.test import APIClient

from apps.core.models import Student, User
from apps.resources.models import Resource, ResourceFolder


pytestmark = pytest.mark.django_db


def client(user):
    result = APIClient()
    result.force_authenticate(user=user)
    return result


def file_upload(name="track.pdf"):
    return SimpleUploadedFile(name, b"%PDF sample", content_type="application/pdf")


def entries(response):
    assert response.status_code == 200, response.data
    return response.data.get("results", []) if isinstance(response.data, dict) else response.data


def test_provision_is_idempotent_and_names_are_not_identifiers(studio, admin_user):
    user_args = {"first_name": "Same", "last_name": "Name", "role": "student"}
    first = Student.objects.create(
        studio=studio, user=User.objects.create_user(email="first@example.test", **user_args)
    )
    second = Student.objects.create(
        studio=studio, user=User.objects.create_user(email="second@example.test", **user_args)
    )
    folder = first.material_folder
    missing = second.material_folder
    assert not first.user.has_usable_password()
    assert folder.name == missing.name
    assert folder.pk != missing.pk and folder.parent_id == missing.parent_id
    missing.delete()
    admin = client(admin_user)
    url = "/api/resources/folders/provision-students/"
    assert admin.post(url).data == {"created": 1}
    assert admin.post(url).data == {"created": 0}
    assert client(first.user).post(url).status_code == 403
    first.user.last_name = "Changed"
    first.user.save(update_fields=["last_name"])
    folder.refresh_from_db()
    assert folder.name == "Same Changed" and folder.student_id == first.pk
    root = client(first.user).get(f"/api/resources/folders/{folder.pk}/").data
    assert root["parent"] is None and root["first_name"] == "Same" and not root["can_edit"]


def test_inherited_empty_folders_and_legacy_private_files(studio, student, admin_user):
    stranger = Student.objects.create(
        studio=studio, user=User.objects.create_user(email="observer@example.test", role="student")
    )
    admin = client(admin_user)
    selected = admin.post("/api/resources/folders/", {
        "name": "Selected", "audience": "selected", "shared_students": [str(student.pk)],
    }, format="json")
    assert selected.status_code == 201, selected.data
    selected_id = selected.data["id"]
    child = ResourceFolder.objects.create(studio=studio, parent_id=selected_id, name="Empty")
    old = Resource.objects.create(studio=studio, folder=child, title="legacyprivate", resource_type="pdf")
    new = Resource.objects.create(
        studio=studio, folder=child, title="inheritvisible", resource_type="pdf",
        inherits_folder_access=True,
    )
    hidden = ResourceFolder.objects.create(studio=studio, parent=child, name="Private", audience="admin")
    Resource.objects.create(
        studio=studio, folder=hidden, title="hiddenunderprivate", resource_type="pdf", is_public=True,
    )
    own = client(student.user)
    other = client(stranger.user)
    own_folders = {row["id"] for row in entries(own.get("/api/resources/folders/"))}
    assert {selected_id, str(child.pk), str(student.material_folder.pk)} <= own_folders
    assert str(hidden.pk) not in own_folders
    assert str(student.material_folder.parent_id) not in own_folders
    assert str(stranger.material_folder.pk) not in own_folders
    assert other.get(f"/api/resources/folders/{child.pk}/").status_code == 404
    assert entries(other.get("/api/resources/library/", {"folder": str(child.pk)})) == []
    assert own.get(f"/api/resources/library/{old.pk}/").status_code == 404
    assert own.get(f"/api/resources/library/{new.pk}/").status_code == 200
    assert entries(own.get("/api/resources/library/", {"search": "hiddenunderprivate"})) == []


def test_ownership_upload_and_recursive_delete(studio, student, admin_user, teacher, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    root = student.material_folder
    own, admin = client(student.user), client(admin_user)
    folder_url = "/api/resources/folders/"
    library = "/api/resources/library/"
    assert own.patch(folder_url + f"{root.pk}/", {"name": "Change"}, format="json").status_code == 403
    place = own.post(folder_url, {"name": "Own", "parent": str(root.pk)}, format="json")
    assert place.status_code == 201, place.data
    child = place.data["id"]
    assert own.patch(folder_url + f"{child}/", {"audience": "all"}, format="json").status_code == 403
    assert own.patch(folder_url + f"{child}/", {"name": "Renamed"}, format="json").status_code == 200
    upload = own.post(library + "bulk-upload/", {"folder": child, "files": [file_upload()]})
    assert upload.status_code == 201, upload.data
    row = upload.data["created"][0]
    assert row["can_edit"] is True
    assert own.get(row["file_url"]).status_code == 200
    assert client(teacher.user).get(row["file_url"]).status_code == 404
    assert admin.get(row["file_url"]).status_code == 200
    entry = library + f'{row["id"]}/'
    assert own.patch(entry, {"title": "New"}, format="json").status_code == 200
    assert own.patch(entry, {"is_public": True}, format="json").status_code == 403
    assert own.post(library + "bulk-upload/", {"files": [file_upload()]}).status_code == 403
    admin_upload = admin.post(library + "bulk-upload/", {"folder": child, "files": [file_upload("admin.pdf")]})
    assert admin_upload.status_code == 201, admin_upload.data
    staff_row = admin_upload.data["created"][0]
    staff_entry = library + f'{staff_row["id"]}/'
    assert own.get(staff_entry).data["can_edit"] is False
    assert own.delete(staff_entry).status_code == 403
    assert own.get(folder_url + f"{child}/").data["can_delete"] is False
    assert own.delete(folder_url + f"{child}/").status_code == 403
    assert Resource.objects.filter(pk=row["id"]).exists()
    assert admin.delete(staff_entry).status_code == 204
    assert own.delete(folder_url + f"{child}/").status_code == 204
    assert not Resource.objects.filter(pk=row["id"]).exists()


def test_family_access_preserves_explicit_grants_without_opening_personal_or_new_studio_library(studio, student):
    from apps.core.views.family_access import allowed_resources

    legacy = Resource.objects.create(studio=studio, title="Legacy", resource_type="pdf")
    legacy.shared_with_students.add(student)
    ordinary = Resource.objects.create(
        studio=studio, title="New general", resource_type="pdf", inherits_folder_access=True,
    )
    personal = Resource.objects.create(
        studio=studio, title="Personal", resource_type="pdf", folder=student.material_folder, is_public=True,
    )
    ids = set(allowed_resources(student).values_list("pk", flat=True))
    assert legacy.pk in ids
    assert {ordinary.pk, personal.pk}.isdisjoint(ids)
    assert client(student.user).get(f"/api/resources/library/{ordinary.pk}/").status_code == 200
    assert client(student.user).get(f"/api/resources/public/{personal.pk}/").status_code == 404
