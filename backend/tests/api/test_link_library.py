import hashlib
import hmac
from contextlib import contextmanager
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest
from django.db import connection
from rest_framework.test import APIClient

from apps.core.models import Studio, User
from apps.resources import link_library, link_media
from apps.resources.models import LinkMediaStorage, LinkLibraryEntry

BASE = "/api/resources/link-library/"
CONFIG = {
    "name": "Media", "host": "media.example.org", "port": 23, "username": "media",
    "password": "test-only-password", "fingerprint": "SHA256:" + "A" * 43,
    "root": "/videos", "gateway": "https://media.example.org/media.php",
    "gateway_secret": "ab" * 32, "quota_gb": 40,
}


@pytest.mark.django_db
def test_storage_secrets_and_import(authenticated_client, studio, student, student_authenticated_client, monkeypatch):
    client = authenticated_client
    empty = client.get(BASE + "storage/")
    assert empty.status_code == 200 and empty.json() == {"configured": False}
    response = client.put(BASE + "storage/", CONFIG, format="json")
    assert response.status_code == 200, response.data
    assert "password" not in response.data and "gateway_secret" not in response.data
    assert response.data["password_set"] and response.data["gateway_secret_set"]
    row = LinkMediaStorage.objects.get(studio=studio)
    assert row.password == CONFIG["password"]
    with connection.cursor() as cursor:
        cursor.execute("SELECT password, gateway_secret FROM resources_linkmediastorage WHERE id = %s", [row.pk])
        secrets = cursor.fetchone()
    assert all(value.startswith("ssenc:v1:") for value in secrets)
    assert CONFIG["password"] not in secrets[0] and CONFIG["gateway_secret"] not in secrets[1]
    assert student_authenticated_client.get(BASE).status_code == 403
    assert student_authenticated_client.get(BASE + "storage/").status_code == 403

    @contextmanager
    def fake_connection(config):
        yield object()

    monkeypatch.setattr(link_library, "sftp_connection", fake_connection)
    monkeypatch.setattr(link_library, "scan_videos", lambda client, root, excluded, identities: (
        [] if "clip.mp4" in excluded else [{"path": "clip.mp4", "size": 1234}], False))
    scan = client.post(BASE + "scan/", {}, format="json")
    assert scan.status_code == 200, scan.data
    token = scan.data["files"][0]["token"]
    preview = client.post(BASE + "playback/", {"token": token}, format="json")
    assert preview.status_code == 200 and preview.data["url"].startswith(CONFIG["gateway"] + "?")
    custom = client.post(BASE + "categories/", {"label": "Meine Übungen", "parentId": "harmony"}, format="json")
    assert custom.status_code == 201
    payload = {"title": "Kadenz", "categoryId": custom.data["id"], "tags": ["Klavier"],
               "token": token, "duration": 12, "width": 1080, "height": 1920}
    saved = client.post(BASE, payload, format="json")
    assert saved.status_code == 201, saved.data
    assert saved.data["size"] == 1234 and saved.data["kind"] == "video"
    assert saved.data["playbackUrl"].startswith(CONFIG["gateway"] + "?")
    assert "no-store" in saved["Cache-Control"]
    listed = client.get(BASE)
    assert "no-store" in listed["Cache-Control"]
    ticket = listed.data["entries"][0]
    query = parse_qs(urlsplit(ticket["playbackUrl"]).query)
    assert int(query["exp"][0]) == ticket["playbackExpiresAt"]
    assert hmac.compare_digest(query["sig"][0], hmac.new(CONFIG["gateway_secret"].encode(),
        (query["exp"][0] + "." + query["p"][0]).encode(), hashlib.sha256).hexdigest())
    assert client.post(BASE, payload, format="json").status_code == 400
    assert client.post(BASE + "scan/", {}, format="json").data["files"] == []
    assert client.get(BASE).data["entries"][0]["id"] == saved.data["id"]
    assert client.put(BASE + "storage/", {**CONFIG, "root": "/different"}, format="json").status_code == 400
    other = User.objects.create_user(email="library-other@example.com", password="TestPassword123!",
                                     role="admin", first_name="Other", last_name="Admin", is_approved=True)
    Studio.objects.create(owner=other, name="Other Studio", email="other@example.com")
    other_client = APIClient()
    other_client.force_authenticate(other)
    assert other_client.get(BASE).data["entries"] == []
    assert other_client.put(BASE + "storage/", CONFIG, format="json").status_code == 200
    assert other_client.post(BASE + "playback/", {"id": saved.data["id"]}, format="json").status_code == 404
    assert other_client.post(BASE, payload, format="json").status_code == 400
    assert LinkLibraryEntry.objects.count() == 1


def test_path_and_playback_ticket():
    for path in ("/absolute.mp4", "../secret.mp4", "a/../secret.mp4", "a\\b.mp4", "a//b.mp4"):
        with pytest.raises(ValueError):
            link_media.relative_path(path)
    config = SimpleNamespace(gateway=CONFIG["gateway"], gateway_secret=CONFIG["gateway_secret"])
    url = link_media.playback_url(config, "Ordner/Übung.mp4", now=1000)
    query = parse_qs(urlsplit(url).query)
    assert query["exp"] == ["4600"]
    assert hmac.compare_digest(query["sig"][0], hmac.new(CONFIG["gateway_secret"].encode(),
        ("4600." + query["p"][0]).encode(), hashlib.sha256).hexdigest())


def test_private_addresses_are_denied(monkeypatch):
    import socket
    monkeypatch.setattr(socket, "getaddrinfo", lambda *args, **kwargs: [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 23))])
    with pytest.raises(ValueError):
        link_media.public_addresses("example.org", 23)


@pytest.mark.django_db
def test_category_edit_move_and_safe_delete(authenticated_client, student_authenticated_client):
    client = authenticated_client
    def create(label, parent=""):
        response = client.post(BASE + "categories/", {"label": label, "parentId": parent}, format="json")
        assert response.status_code == 201
        return response.data["id"]
    def url(key):
        return BASE + "categories/" + key[7:] + "/"
    root = create("Pieces")
    child = create("Piano", root)
    other = create("Other")
    assert client.patch(url(root), {"label": "Cycle", "parentId": child}, format="json").status_code == 400
    assert client.delete(url(root)).status_code == 400
    assert student_authenticated_client.delete(url(child)).status_code == 403
    result = client.patch(url(child), {"label": "Guitar", "parentId": other}, format="json")
    assert result.status_code == 200 and result.data["parentId"] == other and result.data["label"] == "Guitar"
    assert client.delete(url(root)).status_code == 204
    assert client.delete(url(other)).status_code == 400
    assert client.delete(url(child)).status_code == 204
    assert client.delete(url(other)).status_code == 204


@pytest.mark.django_db
def test_edit_move_and_delete_entry(authenticated_client, studio, student_authenticated_client, monkeypatch):
    client = authenticated_client
    row = LinkLibraryEntry.objects.create(studio=studio, kind="video", title="Original",
                                        media_path="clip.mov", size_bytes=1234, duration=12)
    url = BASE + str(row.pk) + "/"
    result = client.patch(url, {"title": "Updated", "tags": ["Guitar", "Guitar"], "note": "Note",
                                "url": "https://example.org/source", "categoryId": "harmony"}, format="json")
    assert result.status_code == 200
    row.refresh_from_db()
    assert row.title == "Updated" and row.tags == ["Guitar"] and row.category_key == "harmony"
    assert row.media_path == "clip.mov" and row.duration == 12 and row.kind == "video"
    assert client.patch(url, {"mediaPath": "different.mov"}, format="json").status_code == 400
    assert student_authenticated_client.patch(url, {"title": "Forbidden"}, format="json").status_code == 403
    assert student_authenticated_client.delete(url).status_code == 403
    assert client.patch(url, {"categoryId": "technique"}, format="json").status_code == 200
    row.refresh_from_db()
    assert row.category_key == "technique" and row.title == "Updated"
    assert client.delete(url, {"deleteFile": True}, format="json").status_code == 400
    monkeypatch.setattr(link_library, "remove_video", lambda *args: pytest.fail("metadata-only deletion must not touch storage"))
    assert client.delete(url, {"deleteFile": False}, format="json").status_code == 204
    assert not LinkLibraryEntry.objects.filter(pk=row.pk).exists()


@pytest.mark.django_db
def test_physical_delete_requires_confirmation_and_preserves_entry_on_failure(authenticated_client, studio, monkeypatch):
    assert authenticated_client.put(BASE + "storage/", CONFIG, format="json").status_code == 200
    row = LinkLibraryEntry.objects.create(studio=studio, kind="video", title="Clip",
                                        media_path="clip.mov", size_bytes=1234)
    url = BASE + str(row.pk) + "/"
    removed = []
    @contextmanager
    def connect(config):
        yield object()
    monkeypatch.setattr(link_library, "sftp_connection", connect)
    def reject(*args):
        raise OSError("permission denied")
    monkeypatch.setattr(link_library, "remove_video", reject)
    assert authenticated_client.delete(url, {"deleteFile": True, "confirmId": str(row.pk)}, format="json").status_code == 400
    assert LinkLibraryEntry.objects.filter(pk=row.pk).exists()
    monkeypatch.setattr(link_library, "remove_video", lambda client, root, path, size: removed.append((root, path, size)))
    assert authenticated_client.delete(url, {"deleteFile": True, "confirmId": str(row.pk)}, format="json").status_code == 204
    assert removed == [(CONFIG["root"], "clip.mov", 1234)]
    assert not LinkLibraryEntry.objects.filter(pk=row.pk).exists()


def test_scan_ignores_hidden_files_and_directories():
    import stat
    from unittest.mock import MagicMock
    client = MagicMock()
    client.normalize.side_effect = lambda path: path.rstrip("/") or "/"
    client.lstat.return_value = SimpleNamespace(st_mode=stat.S_IFDIR)
    client.listdir_iter.return_value = [
        SimpleNamespace(filename=".temporary.mov", st_mode=stat.S_IFREG, st_size=123),
        SimpleNamespace(filename=".hidden", st_mode=stat.S_IFDIR, st_size=0),
        SimpleNamespace(filename="normal.mov", st_mode=stat.S_IFREG, st_size=456),
    ]
    files, limited = link_media.scan_videos(client, "/videos", set())
    assert files == [{"path": "normal.mov", "size": 456}]
    assert not limited
    client.listdir_iter.assert_called_once_with("/videos/", read_aheads=1)


def test_remove_video_rejects_changed_files_and_symlinks():
    import stat
    from unittest.mock import MagicMock
    client = MagicMock()
    client.normalize.side_effect = lambda path: path
    client.lstat.return_value = SimpleNamespace(st_mode=stat.S_IFLNK, st_size=1234)
    with pytest.raises(ValueError):
        link_media.remove_video(client, "/videos", "clip.mov", 1234)
    client.lstat.return_value = SimpleNamespace(st_mode=stat.S_IFREG, st_size=456)
    with pytest.raises(ValueError):
        link_media.remove_video(client, "/videos", "clip.mov", 1234)
    client.remove.assert_not_called()
    client.lstat.return_value = SimpleNamespace(st_mode=stat.S_IFREG, st_size=1234)
    link_media.remove_video(client, "/videos", "clip.mov", 1234)
    client.remove.assert_called_once_with("/videos/clip.mov")


def test_scan_skips_imported_names_and_sizes_and_duplicate_candidates():
    import stat
    from unittest.mock import MagicMock
    client = MagicMock()
    client.normalize.side_effect = lambda path: path.rstrip("/") or "/"
    client.lstat.return_value = SimpleNamespace(st_mode=stat.S_IFDIR)
    def file(name, size):
        return SimpleNamespace(filename=name, st_mode=stat.S_IFREG, st_size=size)
    folder = SimpleNamespace(filename="sub", st_mode=stat.S_IFDIR, st_size=0)
    client.listdir_iter.side_effect = lambda path, **kwargs: (
        [folder, file("CLIP.MOV", 123), file("other.mov", 123), file("new.mp4", 42)]
        if path.rstrip("/") == "/videos" else
        [file("clip.mov", 456), file("new.mp4", 42), file("samepath.mov", 999)])
    files, limited = link_media.scan_videos(
        client, "/videos", {"sub/samepath.mov"},
        {link_media.video_identity("old/clip.mov", 123)})
    assert not limited
    assert {row["path"] for row in files} == {"other.mov", "new.mp4", "sub/clip.mov"}
    assert link_media.video_identity("a/Übung.MOV", 100) == link_media.video_identity("b/U\u0308bung.mov", 100)


@pytest.mark.django_db
def test_duplicate_import_rejected_even_with_preexisting_scan_ticket(authenticated_client, studio, monkeypatch):
    from django.core import signing
    client = authenticated_client
    assert client.put(BASE + "storage/", CONFIG, format="json").status_code == 200
    config = LinkMediaStorage.objects.get(studio=studio)
    row = LinkLibraryEntry.objects.create(studio=studio, kind="video", title="Edited display title",
                                         media_path="original/Clip.mov", size_bytes=1234)
    @contextmanager
    def connect(config):
        yield object()
    monkeypatch.setattr(link_library, "sftp_connection", connect)
    def scan(client, root, excluded, identities):
        assert excluded == {"original/Clip.mov"}
        assert identities == {link_media.video_identity("other/clip.MOV", 1234)}
        return [], False
    monkeypatch.setattr(link_library, "scan_videos", scan)
    assert client.post(BASE + "scan/", {}, format="json").data["files"] == []
    def ticket(path, size):
        return signing.dumps({"path": path, "size": size, "studio": str(studio.pk),
                              "revision": str(config.revision)}, salt=link_library.SALT)
    payload = {"title": "New title", "token": ticket("other/clip.MOV", 1234)}
    assert client.post(BASE, payload, format="json").status_code == 400
    assert LinkLibraryEntry.objects.filter(studio=studio).count() == 1
    # Same name but a different size is a different candidate.
    assert client.post(BASE, {"title": "New version", "token": ticket("other/clip.MOV", 5678)}, format="json").status_code == 201
    assert LinkLibraryEntry.objects.filter(studio=studio).count() == 2
    # Deliberately removing only the entry allows the original to be imported again.
    assert client.delete(BASE + str(row.pk) + "/", {"deleteFile": False}, format="json").status_code == 204
    assert client.post(BASE, payload, format="json").status_code == 400  # path now used by new version
    assert client.post(BASE, {"title": "Reimport", "token": ticket("original/Clip.mov", 1234)}, format="json").status_code == 201
