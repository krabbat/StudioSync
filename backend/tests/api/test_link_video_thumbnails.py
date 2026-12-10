from pathlib import Path
from unittest.mock import patch

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.core.models import Studio, User
from apps.resources import link_video_thumbnails as thumbs
from apps.resources.models import LinkLibraryEntry, LinkMediaStorage
from .test_link_library import BASE, CONFIG


@pytest.mark.django_db
def test_thumbnail_endpoint_is_private_and_existing_videos_can_queue(
        authenticated_client, studio, student_authenticated_client, tmp_path, monkeypatch):
    assert authenticated_client.put(BASE+"storage/", CONFIG, format="json").status_code == 200
    entry = LinkLibraryEntry.objects.create(studio=studio, kind="video", title="Clip",
                                            media_path="clip.mp4", size_bytes=1234)
    url = BASE+str(entry.pk)+"/thumbnail/"
    with override_settings(MEDIA_ROOT=tmp_path):
        with patch("apps.resources.link_library.enqueue") as queue:
            response = authenticated_client.get(url)
            assert response.status_code == 202
            queue.assert_called_once_with(entry.pk)
        assert student_authenticated_client.get(url).status_code == 403
        other = User.objects.create_user(email="video-thumb-other@example.com", password=None,
                                         role="admin", first_name="Other", last_name="Admin")
        Studio.objects.create(owner=other, name="Other Studio", email="video-thumb-other@example.com")
        other_client = APIClient()
        other_client.force_authenticate(other)
        assert other_client.get(url).status_code == 404

        def copy(config, row, output):
            output.write_bytes(b"fake video")

        def render(source, output, suffix):
            assert source.read_bytes() == b"fake video"
            assert suffix == ".mp4"
            output.write_bytes(b"fake PNG preview")

        monkeypatch.setattr(thumbs, "copy_source", copy)
        monkeypatch.setattr(thumbs, "render_thumbnail", render)
        assert thumbs.warm_video_thumbnail(entry.pk) == "ready"
        assert thumbs.warm_video_thumbnail(entry.pk) == "ready"
        response = authenticated_client.get(url)
        assert response.status_code == 200
        assert response["Content-Type"] == "image/png"
        assert response["Cache-Control"] == "private, no-store"
        assert b"".join(response.streaming_content) == b"fake PNG preview"
        assert not list(Path(tmp_path).rglob("source.mp4"))
        assert student_authenticated_client.get(url).status_code == 403
        assert other_client.get(url).status_code == 404


@pytest.mark.django_db
def test_oversized_video_is_not_downloaded(authenticated_client, studio, tmp_path):
    assert authenticated_client.put(BASE+"storage/", CONFIG, format="json").status_code == 200
    entry = LinkLibraryEntry.objects.create(studio=studio, kind="video", title="Large",
                                            media_path="large.mp4", size_bytes=thumbs.MAX_SOURCE_BYTES+1)
    with override_settings(MEDIA_ROOT=tmp_path), patch.object(thumbs,"copy_source") as copy:
        response = authenticated_client.get(BASE+str(entry.pk)+"/thumbnail/")
        assert response.status_code == 415
        assert thumbs.warm_video_thumbnail(entry.pk) == "unsupported"
        copy.assert_not_called()
