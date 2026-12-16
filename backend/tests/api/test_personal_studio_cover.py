from io import BytesIO

import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.core.models import Student, User


def cover(color):
    data = BytesIO()
    Image.new("RGB", (320, 180), color).save(data, format="PNG")
    return SimpleUploadedFile("cover.png", data.getvalue(), content_type="image/png")


@pytest.mark.django_db
def test_student_cover_is_private_persistent_and_independent(settings, tmp_path, admin_user, studio, student):
    settings.MEDIA_ROOT = str(tmp_path)
    studio.cover_image = "studio_covers/shared.jpg"
    studio.save(update_fields=["cover_image"])
    other = User.objects.create_user(email="other-cover@example.org", role="student", is_approved=True)
    Student.objects.create(user=other, studio=studio, instrument="Piano")
    client = APIClient()
    client.force_authenticate(student.user)
    url = "/api/core/users/personal-studio-cover/"
    response = client.patch(url, {"cover_image": cover("red")}, format="multipart")
    assert response.status_code == 200, response.data
    first = response.data["personal_studio_cover"]
    assert first.startswith("/media/personal_studio_covers/")
    assert client.get("/api/auth/me/").data["personal_studio_cover"] == first
    assert client.get(first).status_code == 200
    studio.refresh_from_db()
    assert studio.cover_image.name == "studio_covers/shared.jpg"
    response = client.patch(url, {"cover_image": cover("blue")}, format="multipart")
    assert response.status_code == 200
    second = response.data["personal_studio_cover"]
    assert second != first
    assert client.get(first).status_code == 404
    assert client.get(second).status_code == 200
    assert client.patch(url, {"cover_image": SimpleUploadedFile("x.svg", b"<svg/>")}, format="multipart").status_code == 400
    assert client.get("/api/auth/me/").data["personal_studio_cover"] == second
    assert client.patch("/api/core/studios/current/", {"cover_image": cover("green")}, format="multipart").status_code == 403
    client.force_authenticate(other)
    assert client.get("/api/auth/me/").data["personal_studio_cover"] is None
    assert client.get(second).status_code == 404
    assert client.patch(url, {"cover_image": cover("green")}, format="multipart").status_code == 200
    client.force_authenticate(admin_user)
    assert client.get(second).status_code == 404
    assert client.patch(url, {"cover_image": cover("green")}, format="multipart").status_code == 403
    client.force_authenticate(None)
    assert client.get(second).status_code == 401



@pytest.mark.django_db
def test_guardian_cover_is_personal_and_requires_active_family_grant(settings, tmp_path, studio, student):
    from apps.core.models import Family, FamilyAccess
    settings.MEDIA_ROOT = str(tmp_path)
    family = Family.objects.create(studio=studio, name="Cover family")
    student.family = family
    student.save(update_fields=["family"])
    parent = User.objects.create_user(email="parent-cover@example.org", role="parent", is_approved=True)
    client = APIClient()
    client.force_authenticate(parent)
    url = "/api/core/users/personal-studio-cover/"
    assert client.patch(url, {"cover_image": cover("red")}, format="multipart").status_code == 403
    grant = FamilyAccess.objects.create(user=parent, family=family)
    grant.students.add(student)
    response = client.patch(url, {"cover_image": cover("blue")}, format="multipart")
    assert response.status_code == 200, response.data
    parent.refresh_from_db()
    assert parent.personal_studio_cover
    assert not student.user.personal_studio_cover
    grant.revoked_at = __import__("django.utils.timezone", fromlist=["now"]).now()
    grant.save(update_fields=["revoked_at"])
    assert client.patch(url, {"cover_image": cover("green")}, format="multipart").status_code == 403
