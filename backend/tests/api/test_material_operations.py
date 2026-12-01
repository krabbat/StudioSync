from pathlib import Path

import pytest

from apps.resources.models import Resource, ResourceFolder
from tests.api.test_personal_materials import client, file_upload

pytestmark = pytest.mark.django_db
LIBRARY = "/api/resources/library/"


def transfer(admin, row, target, operation="copy", **options):
    return admin.post(LIBRARY + "transfer/", {
        "kind": "folder" if isinstance(row, ResourceFolder) else "resource",
        "id": str(row.pk),
        "target": str(target.pk) if target else None,
        "operation": operation,
        **options,
    }, format="json")


def test_file_conflict_skip_rename_overwrite_and_storage(studio, admin_user, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    admin = client(admin_user)
    dest = ResourceFolder.objects.create(studio=studio, name="Destination")
    upload = admin.post(LIBRARY + "bulk-upload/", {"files": [file_upload()]})
    source = Resource.objects.get(pk=upload.data["created"][0]["id"])
    assert transfer(admin, source, dest).data == {"result": "copied"}
    first = Resource.objects.get(folder=dest)
    assert first.file.name != source.file.name
    assert Path(first.file.path).read_bytes() == Path(source.file.path).read_bytes()
    conflict = transfer(admin, source, dest)
    assert conflict.status_code == 409 and conflict.data["code"] == "name_conflict"
    assert transfer(admin, source, dest, resolution="skip").data == {"result": "skipped"}
    assert transfer(admin, source, dest, resolution="rename", new_name="Second").status_code == 200
    assert transfer(admin, source, dest, resolution="overwrite", conflict_token="stale").status_code == 409
    assert transfer(
        admin, source, dest, resolution="overwrite", conflict_token=conflict.data["token"]
    ).status_code == 200
    assert not Resource.objects.filter(pk=first.pk).exists()
    assert Resource.objects.filter(folder=dest).count() == 2
    assert transfer(admin, source, dest, "move", resolution="rename", new_name="Moved").status_code == 200
    source.refresh_from_db()
    assert source.folder_id == dest.pk and source.title == "Moved"


def test_personal_transfer_confirmation_and_private_ownership(studio, student, admin_user):
    admin = client(admin_user)
    pupil = client(student.user)
    personal = student.material_folder
    child = ResourceFolder.objects.create(
        studio=studio, parent=personal, name="From pupil", created_by=student.user,
    )
    row = Resource.objects.create(
        studio=studio, folder=child, uploaded_by=student.user, title="Personal", resource_type="pdf",
    )
    target = ResourceFolder.objects.create(studio=studio, name="Public", audience="all")
    assert transfer(pupil, row, target).status_code == 403
    assert transfer(admin, personal, target).status_code == 403
    assert transfer(admin, child, child).data["code"] == "folder_cycle"
    assert transfer(admin, child, target).data["code"] == "confirm_publish"
    assert transfer(admin, child, target, confirm_publish=True).status_code == 200
    copied = Resource.objects.get(folder__parent=target)
    assert copied.uploaded_by_id == admin_user.pk
    assert pupil.get(LIBRARY + f"{copied.pk}/").status_code == 200
    assert pupil.delete(LIBRARY + f"{copied.pk}/").status_code == 403
    assert Resource.objects.filter(pk=row.pk, folder=child).exists()
    assert transfer(admin, copied, child, "move", resolution="rename", new_name="Admin copy").status_code == 200
    assert pupil.get(LIBRARY + f"{copied.pk}/").data["can_edit"] is False
    assert pupil.delete(LIBRARY + f"{copied.pk}/").status_code == 403


def test_delete_and_overwrite_preserve_protected_tree(studio, admin_user):
    admin = client(admin_user)
    first = ResourceFolder.objects.create(studio=studio, name="Same")
    nested = ResourceFolder.objects.create(studio=studio, parent=first, name="Same")
    row = Resource.objects.create(studio=studio, folder=nested, title="Data", resource_type="pdf")
    conflict = transfer(admin, nested, None)
    assert conflict.status_code == 409
    assert "token" not in conflict.data
    payload = {"kind": "folder", "id": str(nested.pk)}
    assert admin.post(LIBRARY + "delete-entry/", {**payload, "confirmed": False}).status_code == 400
    assert Resource.objects.filter(pk=row.pk).exists()
    assert admin.post(LIBRARY + "delete-entry/", {**payload, "confirmed": True}).status_code == 204
    assert not Resource.objects.filter(pk=row.pk).exists()


def test_upload_rejects_active_content_and_keeps_good_files(studio, admin_user, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    admin = client(admin_user)
    response = admin.post(LIBRARY + "bulk-upload/", {
        "files": [file_upload(), file_upload("unsafe.svg")],
    })
    assert response.status_code == 201
    assert len(response.data["created"]) == 1
    assert response.data["errors"] == [{"file": "unsafe.svg", "code": "upload_type"}]



@pytest.mark.django_db(transaction=True)
def test_folder_migration_preserves_existing_rows_and_explicit_grants():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    executor = MigrationExecutor(connection)
    old = ("resources", "0010_resource_bpm_capo_chord_content")
    new = ("resources", "0011_personal_material_folders")
    previous = executor.migrate([old]).apps
    try:
        user_model = previous.get_model("core", "User")
        owner = user_model.objects.create(email="migration-owner@example.test", role="admin")
        pupil_user = user_model.objects.create(email="migration-pupil@example.test", role="student")
        studio = previous.get_model("core", "Studio").objects.create(name="Migration studio", owner=owner)
        pupil = previous.get_model("core", "Student").objects.create(user=pupil_user, studio=studio)
        folder = previous.get_model("resources", "ResourceFolder").objects.create(
            studio=studio, name="Existing folder",
        )
        file_model = previous.get_model("resources", "Resource")
        private = file_model.objects.create(
            studio=studio, folder=folder, title="Private", resource_type="pdf", is_public=False,
            file="resources/migration-private.pdf",
        )
        assigned = file_model.objects.create(
            studio=studio, folder=folder, title="Assigned", resource_type="pdf", is_public=False,
        )
        assigned.shared_with_students.add(pupil)
        public = file_model.objects.create(
            studio=studio, folder=folder, title="Public", resource_type="pdf", is_public=True,
        )
        migrated = MigrationExecutor(connection).migrate([new]).apps
        rows = migrated.get_model("resources", "Resource").objects
        assert set(rows.values_list("pk", flat=True)) == {private.pk, assigned.pk, public.pk}
        assert rows.get(pk=private.pk).file.name == "resources/migration-private.pdf"
        assert not rows.exclude(pk=public.pk).filter(is_public=True).exists()
        assert rows.get(pk=public.pk).is_public
        assert rows.get(pk=assigned.pk).shared_with_students.get().pk == pupil.pk
        assert not rows.filter(inherits_folder_access=True).exists()
        folders = migrated.get_model("resources", "ResourceFolder").objects
        assert folders.get(pk=folder.pk).kind == "normal" and folders.count() == 1
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())


def test_storage_failure_leaves_overwrite_target_intact(studio, admin_user, monkeypatch, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    admin = client(admin_user)
    dest = ResourceFolder.objects.create(studio=studio, name="Destination")
    source_upload = admin.post(LIBRARY + "bulk-upload/", {"files": [file_upload()]})
    source = Resource.objects.get(pk=source_upload.data["created"][0]["id"])
    assert transfer(admin, source, dest).status_code == 200
    before = Resource.objects.get(folder=dest)
    old_bytes = Path(before.file.path).read_bytes()
    conflict = transfer(admin, source, dest)

    def unavailable(*args):
        raise OSError("test storage unavailable")

    monkeypatch.setattr("apps.resources.operations.copy_file", unavailable)
    response = transfer(admin, source, dest, resolution="overwrite", conflict_token=conflict.data["token"])
    assert response.status_code == 400 and response.data["code"] == "storage_failure"
    assert Resource.objects.get(folder=dest).pk == before.pk
    assert Path(before.file.path).read_bytes() == old_bytes
