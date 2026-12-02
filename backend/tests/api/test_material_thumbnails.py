from io import BytesIO
from pathlib import Path
import shutil
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.resources import thumbnails
from apps.resources.models import Resource


def image_bytes(color="white"):
    stream = BytesIO()
    Image.new("RGB", (2400, 3200), color).save(stream, "PNG")
    return stream.getvalue()


def api(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.mark.django_db
def test_thumbnail_is_reused_and_permission_checked_before_304(settings, tmp_path, studio, student, admin_user):
    settings.MEDIA_ROOT = str(tmp_path)
    material = Resource.objects.create(
        studio=studio, title="Notes", resource_type="image", is_public=True,
        file=SimpleUploadedFile("notes.png", image_bytes(), content_type="image/png"),
    )
    endpoint = f"/api/resources/library/{material.pk}/thumbnail/"
    student_api = api(student.user)
    admin_api = api(admin_user)
    with patch.object(thumbnails, "render_thumbnail", wraps=thumbnails.render_thumbnail) as render:
        response = student_api.get(endpoint)
        assert response.status_code == 200
        assert response["Cache-Control"] == "private, no-store"
        assert response["X-Content-Type-Options"] == "nosniff"
        etag = response["ETag"]
        detail = student_api.get(f"/api/resources/library/{material.pk}/")
        original_version = detail.data["thumbnail_version"]
        assert original_version and original_version in etag
        with Image.open(BytesIO(b"".join(response.streaming_content))) as result:
            assert max(result.size) == 2048 and result.format == "PNG"
        assert render.call_count == 1
        assert student_api.get(endpoint, HTTP_IF_NONE_MATCH=etag).status_code == 304
        hit = admin_api.get(endpoint)
        assert hit.status_code == 200
        hit.close()
        assert render.call_count == 1
        material.title = "Renamed"
        material.save(update_fields=["title", "updated_at"])
        assert student_api.get(endpoint, HTTP_IF_NONE_MATCH=etag).status_code == 304
        material.is_public = False
        material.save(update_fields=["is_public"])
        assert student_api.get(endpoint, HTTP_IF_NONE_MATCH=etag).status_code == 404
        assert api(None).get(endpoint, HTTP_IF_NONE_MATCH=etag).status_code in (401, 403)
        material.file.save("replacement.png", SimpleUploadedFile("replacement.png", image_bytes("blue")))
        replacement = admin_api.get(endpoint, HTTP_IF_NONE_MATCH=etag)
        assert replacement.status_code == 200
        assert replacement["ETag"] != etag
        assert admin_api.get(f"/api/resources/library/{material.pk}/").data["thumbnail_version"] != original_version
        replacement.close()
        assert render.call_count == 2
        assert len(list(thumbnails.cache_root().glob(f"{material.pk}-*.png"))) == 1
    cached = next(thumbnails.cache_root().glob(f"{material.pk}-*.png"))
    assert admin_api.get(f"/media/.material-thumbnails/{cached.name}").status_code == 404


@pytest.mark.django_db
def test_upload_warms_only_after_commit_and_delete_cleans_cache(settings, tmp_path, studio, admin_user, django_capture_on_commit_callbacks):
    settings.MEDIA_ROOT = str(tmp_path)
    with patch("apps.resources.thumbnail_signals.enqueue") as enqueue:
        with django_capture_on_commit_callbacks(execute=True):
            material = Resource.objects.create(
                studio=studio, title="Notes", resource_type="image",
                file=SimpleUploadedFile("notes.png", image_bytes()),
            )
            enqueue.assert_not_called()
        enqueue.assert_called_once_with(material.pk)
        with django_capture_on_commit_callbacks(execute=True):
            material.title = "Changed title"
            material.save(update_fields=["title", "updated_at"])
        enqueue.assert_called_once()
    cached, _ = thumbnails.get_thumbnail(material)
    assert cached.exists()
    with django_capture_on_commit_callbacks(execute=True):
        material.delete()
    assert not cached.exists()


def test_cache_size_limit_and_source_boundary(settings, tmp_path, monkeypatch):
    settings.MEDIA_ROOT = str(tmp_path)
    root = thumbnails.cache_root()
    monkeypatch.setattr(thumbnails, "MAX_CACHE_BYTES", 10)
    (root / "old.png").write_bytes(b"0123456789")
    (root / "new.png").write_bytes(b"abcdef")
    import os
    os.utime(root / "old.png", (1, 1))
    thumbnails.trim_cache(root)
    assert not (root / "old.png").exists()
    assert (root / "new.png").exists()
    outside = tmp_path / "avatars" / "secret.png"
    outside.parent.mkdir()
    outside.write_bytes(b"hidden")
    resource = SimpleNamespace(pk=uuid4(), file=SimpleNamespace(name="avatars/secret.png", path=str(outside)))
    with pytest.raises(thumbnails.ThumbnailUnsupported):
        thumbnails.source_info(resource)


@pytest.mark.skipif(not shutil.which("pdftoppm"), reason="Poppler is installed in the production container")
def test_real_pdf_renderer(tmp_path):
    from reportlab.pdfgen.canvas import Canvas
    source = tmp_path / "score.pdf"
    output = tmp_path / "preview.png"
    pdf = Canvas(str(source), pagesize=(595, 842))
    pdf.drawString(40, 800, "First page")
    pdf.showPage()
    pdf.drawString(40, 800, "Second page")
    pdf.save()
    thumbnails.render_thumbnail(source, output, ".pdf")
    with Image.open(output) as result:
        assert result.format == "PNG"
        assert max(result.size) == 2048
        assert min(result.size) >= 1400
