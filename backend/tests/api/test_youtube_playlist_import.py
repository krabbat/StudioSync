from unittest.mock import patch

import pytest
from django.core.cache import caches
from django.test import override_settings

from apps.resources import youtube_import as yt
from apps.resources.models import LinkLibraryEntry

BASE = "/api/resources/link-library/youtube/"
A = "abcdefghijk"
B = "bcdefghijkl"
C = "cdefghijklm"
P = "PLabcdefghijklmno"


def test_youtube_ids_and_thumbnail_validation():
    assert yt.playlist_id("https://www.youtube.com/playlist?list=" + P) == P
    assert yt.playlist_id(P) == P
    assert yt.video_id("https://youtu.be/" + A + "?si=abc") == A
    assert yt.video_id("https://www.youtube.com/watch?v=" + A + "&list=" + P) == A
    assert yt.video_id("https://m.youtube.com/shorts/" + A) == A
    assert yt.video_id("https://youtube.com.evil.example/watch?v=" + A) is None
    assert yt.video_id("https://youtube.com@evil.example/watch?v=" + A) is None
    assert yt.safe_thumbnail("https://i.ytimg.com/vi/" + A + "/hqdefault.jpg")
    assert not yt.safe_thumbnail("https://i.ytimg.com.evil.example/abc")


@pytest.mark.django_db
def test_preview_pagination_and_import(authenticated_client, studio, student_authenticated_client):
    caches["youtube_metadata"].clear()
    client = authenticated_client
    existing = LinkLibraryEntry.objects.create(studio=studio, kind="link", title="My title",
                original_url="https://youtu.be/" + A)
    def mock_request(resource, params):
        if resource == "playlistItems":
            ids = [C] if params.get("pageToken") else [A, B, B, C]
            return {"items": [{"contentDetails": {"videoId": ident}} for ident in ids],
                    **({} if params.get("pageToken") else {"nextPageToken": "next"})}
        assert resource == "videos"
        return {"items": [
            {"id": ident, "snippet": {"title": "Title " + ident, "thumbnails": {
                "high": {"url": "https://i.ytimg.com/vi/" + ident + "/hqdefault.jpg"}}},
             "status": {"privacyStatus": "public" if ident != C else "private", "uploadStatus": "processed"}}
            for ident in params["id"].split(",")]}
    with patch.object(yt, "youtube_request", side_effect=mock_request):
        response = client.post(BASE + "preview/", {"playlist": P}, format="json")
        assert response.status_code == 200, response.data
        assert response.data["unavailable"] == 1
        assert len(response.data["items"]) == 2
        a, b = response.data["items"]
        assert a["imported"] and not b["imported"]
        assert b["title"] == "Title " + B and b["thumbnail"].startswith("https://i.ytimg.com/")
        cursor = response.data["cursor"]
        assert cursor
        assert client.post(BASE + "preview/", {"playlist": P + "x", "cursor": cursor}, format="json").status_code == 400
        more = client.post(BASE + "preview/", {"playlist": P, "cursor": cursor}, format="json")
        assert more.status_code == 200 and not more.data["items"] and not more.data["cursor"]
        payload = {"tokens": [a["token"], b["token"], b["token"]], "categoryId": "harmony", "tags": ["Guitar"]}
        saved = client.post(BASE + "import/", payload, format="json")
        assert saved.status_code == 200, saved.data
        assert saved.data["skipped"] == 2 and len(saved.data["entries"]) == 1
        row = LinkLibraryEntry.objects.get(studio=studio, original_url=yt.watch_url(B))
        assert row.title == row.original_url and row.tags == ["Guitar"] and row.category_key == "harmony"
        assert client.post(BASE + "import/", payload, format="json").data["skipped"] == 3
        meta = client.post(BASE + "metadata/", {"ids": [str(row.pk), str(existing.pk)]}, format="json")
        assert meta.status_code == 200 and meta.data["items"][str(row.pk)]["title"] == "Title " + B
        assert student_authenticated_client.post(BASE + "preview/", {"playlist": P}, format="json").status_code == 403
        assert student_authenticated_client.post(BASE + "import/", payload, format="json").status_code == 403
        assert student_authenticated_client.post(BASE + "metadata/", {"ids": [str(row.pk)]}, format="json").status_code == 403
    caches["youtube_metadata"].clear()


@pytest.mark.django_db
@override_settings(YOUTUBE_API_KEY="")
def test_missing_key_reported_without_network(authenticated_client):
    response = authenticated_client.post(BASE + "preview/", {"playlist": P}, format="json")
    assert response.status_code == 400
    assert str(response.data["code"]) == "youtube_key_required"


@pytest.mark.django_db
def test_signed_selection_is_bound_to_studio(authenticated_client, studio):
    from django.core import signing
    token = signing.dumps({"studio": "another-studio", "video": A}, salt=yt.SALT)
    assert authenticated_client.post(BASE + "import/", {"tokens": [token]}, format="json").status_code == 400
    assert not LinkLibraryEntry.objects.filter(studio=studio).exists()
