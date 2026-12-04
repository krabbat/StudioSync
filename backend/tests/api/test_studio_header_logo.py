"""The replaceable header logo is independent of the existing studio logo."""

from io import BytesIO

import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.core.models import Studio, Student, User


def png():
    buffer = BytesIO()
    Image.new("RGBA", (120, 40), (255, 0, 0, 128)).save(buffer, format="PNG")
    return SimpleUploadedFile("header.png", buffer.getvalue(), content_type="image/png")


@pytest.mark.django_db
def test_header_logo_upload_is_persistent_and_independent(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    owner = User.objects.create_user(email="header-owner@example.com", password="testpass123",
                                     role="admin", is_approved=True)
    studio = Studio.objects.create(owner=owner, name="Test Studio", email=owner.email,
                                   logo="studio_logos/original.png",
                                   settings={"studio_description": "Keep this"})
    client = APIClient()
    client.force_authenticate(owner)
    result = client.patch("/api/core/studios/current/", {"hero_logo": png()}, format="multipart")
    assert result.status_code == 200, result.data
    studio.refresh_from_db()
    assert studio.logo.name == "studio_logos/original.png"
    assert studio.settings["studio_description"] == "Keep this"
    url = studio.settings["hero_logo_url"]
    assert url.endswith(".png")
    assert result.data["settings"]["hero_logo_url"] == url

    # A subsequent fetch and ordinary settings edit must retain the logo.
    result = client.get("/api/core/studios/current/")
    assert result.data["settings"]["hero_logo_url"] == url
    result = client.patch("/api/core/studios/current/", {"studio_description": "Updated"}, format="json")
    assert result.status_code == 200
    studio.refresh_from_db()
    assert studio.settings["hero_logo_url"] == url

    pupil = User.objects.create_user(email="header-pupil@example.com", password="testpass123",
                                     role="student", is_approved=True)
    Student.objects.create(user=pupil, studio=studio, instrument="Piano")
    client.force_authenticate(pupil)
    result = client.get(f"/api/core/studios/{studio.id}/")
    assert result.status_code == 200
    assert result.data["settings"]["hero_logo_url"] == url
    result = client.patch(f"/api/core/studios/{studio.id}/", {"hero_logo": png()}, format="multipart")
    assert result.status_code == 403
    studio.refresh_from_db()
    assert studio.settings["hero_logo_url"] == url


@pytest.mark.django_db
def test_raw_svg_is_not_accepted_as_public_logo(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    owner = User.objects.create_user(email="svg-owner@example.com", password="testpass123",
                                     role="admin", is_approved=True)
    Studio.objects.create(owner=owner, name="Test Studio", email=owner.email)
    client = APIClient()
    client.force_authenticate(owner)
    svg = SimpleUploadedFile("logo.svg", b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
                             content_type="image/svg+xml")
    result = client.patch("/api/core/studios/current/", {"hero_logo": svg}, format="multipart")
    assert result.status_code == 400
