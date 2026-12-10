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
    monkeypatch.setattr(link_library, "scan_videos", lambda client, root, excluded: (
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
