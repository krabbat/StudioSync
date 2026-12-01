"""Negative authorization tests for MUSart's pupil/guardian boundaries."""
from datetime import timedelta
import hashlib

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import APIKey, Band, Family, FamilyAccess, Student, Studio, User
from apps.billing.models import Invoice
from apps.lessons.models import Lesson, LessonPlan
from apps.resources.models import Resource, ResourceFolder


def client(user):
    result = APIClient()
    result.force_authenticate(user=user)
    return result


@pytest.fixture
def sibling(studio):
    user = User.objects.create_user(email="sibling-security@test.com", password="TestPassword123!",
        first_name="Sibling", last_name="Test", role="student", is_approved=True)
    return Student.objects.create(user=user, studio=studio, instrument="Guitar", notes="Private note")


@pytest.mark.django_db
def test_band_members_cannot_read_profiles_or_mutate_band(studio, student, sibling, student_authenticated_client):
    band = Band.objects.create(studio=studio, name="Group", notes="private", billing_email="private@test.com")
    student.bands.add(band)
    sibling.bands.add(band)
    c = student_authenticated_client
    assert c.get(f"/api/students/{sibling.pk}/").status_code == 404
    assert c.get(f"/api/core/students/{sibling.pk}/").status_code == 403
    res = c.get(f"/api/core/bands/{band.pk}/")
    assert res.status_code == 200
    assert "notes" not in res.data and "billing_email" not in res.data
    assert c.patch(f"/api/core/bands/{band.pk}/", {"name": "Changed"}, format="json").status_code == 403
    assert c.delete(f"/api/core/bands/{band.pk}/").status_code == 403
    band.refresh_from_db()
    assert band.name == "Group"


@pytest.mark.django_db
def test_parent_grants_cannot_be_bypassed(studio, student, sibling, teacher):
    parent = User.objects.create_user(email="parent-security@test.com", password="TestPassword123!",
        first_name="Parent", last_name="Test", role="parent", is_approved=True)
    family = Family.objects.create(studio=studio, name="Family", primary_parent=parent)
    Student.objects.filter(pk__in=[student.pk, sibling.pk]).update(family=family)
    grant = FamilyAccess.objects.create(family=family, user=parent)
    grant.students.add(student)
    c = client(parent)
    base = f"/api/core/family-portal/{family.pk}/students/"
    assert c.get(base+f"{student.pk}/").status_code == 200
    assert c.get(base+f"{sibling.pk}/").status_code == 404
    assert c.get(f"/api/students/{sibling.pk}/").status_code == 404
    assert c.get(f"/api/core/students/{sibling.pk}/").status_code == 403
    start = timezone.now()+timedelta(days=1)
    lesson = Lesson.objects.create(studio=studio, student=sibling, teacher=teacher,
        scheduled_start=start, scheduled_end=start+timedelta(minutes=45))
    assert c.get(f"/api/lessons/{lesson.pk}/").status_code == 404
    assert c.get(f"/api/lessons/calendar/student/{sibling.pk}/lessons.ics").status_code == 403
    invoice = Invoice.objects.create(studio=studio, student=sibling, due_date=start.date(), total_amount="100")
    assert c.get(f"/api/billing/invoices/{invoice.pk}/").status_code == 404
    grant.revoked_at = timezone.now()
    grant.save(update_fields=["revoked_at"])
    assert c.get(base+f"{student.pk}/").status_code == 404


@pytest.mark.django_db
def test_private_file_and_shared_resource_permissions(studio, student, sibling, admin_user, settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    folder = ResourceFolder.objects.create(studio=studio, name="Private folder", created_by=admin_user)
    directory = tmp_path / "resources"
    directory.mkdir()
    (directory / "shared.pdf").write_bytes(b"%PDF shared")
    resource = Resource.objects.create(studio=studio, title="Shared", resource_type="pdf",
        file="resources/shared.pdf", folder=folder, uploaded_by=admin_user)
    resource.shared_with_students.add(student)
    own, other, admin = client(student.user), client(sibling.user), client(admin_user)
    assert own.get("/media/resources/shared.pdf").status_code == 200
    assert other.get("/media/resources/shared.pdf").status_code == 404
    assert APIClient().get("/media/resources/shared.pdf").status_code == 401
    assert admin.get("/media/resources/shared.pdf").status_code == 200
    assert own.patch(f"/api/resources/library/{resource.pk}/", {"title":"changed"}, format="json").status_code == 403
    assert own.delete(f"/api/resources/library/{resource.pk}/").status_code == 403
    assert own.delete(f"/api/resources/folders/{folder.pk}/").status_code == 403
    assert other.get(f"/api/resources/folders/{folder.pk}/").status_code == 404
    assert Resource.objects.filter(pk=resource.pk, title="Shared").exists()


@pytest.mark.django_db
def test_admin_api_key_no_longer_authenticates(studio, admin_user):
    raw = "ss_" + "a"*64
    APIKey.objects.create(studio=studio, created_by=admin_user, name="Legacy",
        prefix=raw[:16], key_hash=hashlib.sha256(raw.encode()).hexdigest())
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {raw}")
    assert c.get("/api/core/users/me/").status_code == 401
    assert client(admin_user).post("/api/core/api-keys/", {"name":"New"}, format="json").status_code == 403

@pytest.mark.django_db
def test_band_material_access_uses_same_studio_for_library_and_download(
    studio, student, sibling, admin_user, settings, tmp_path
):
    from apps.core.models import Studio

    settings.MEDIA_ROOT = str(tmp_path)
    directory = tmp_path / "resources"
    directory.mkdir()
    other_admin = User.objects.create_user(email="other-studio-material@example.test", role="admin")
    other_studio = Studio.objects.create(owner=other_admin, name="Other studio")
    local_band = Band.objects.create(studio=studio, name="Local band")
    other_band = Band.objects.create(studio=other_studio, name="Other band")
    student.bands.add(local_band, other_band)

    for name, resource_studio, band, expected in (
        ("local", studio, local_band, 200),
        ("foreign_band", studio, other_band, 404),
        ("foreign_studio", other_studio, other_band, 404),
    ):
        (directory / f"{name}.pdf").write_bytes(b"%PDF test")
        resource = Resource.objects.create(
            studio=resource_studio,
            title=name,
            resource_type="pdf",
            file=f"resources/{name}.pdf",
            band=band,
        )
        for path in (f"/api/resources/library/{resource.pk}/", f"/media/resources/{name}.pdf"):
            assert client(student.user).get(path).status_code == expected
            assert client(sibling.user).get(path).status_code == 404


@pytest.mark.django_db
def test_material_writes_reject_foreign_relations_and_folder_cycles(studio, admin_user):
    foreign_owner = User.objects.create_user(email="folder-owner@example.test", role="admin")
    foreign_studio = Studio.objects.create(owner=foreign_owner, name="Other studio")
    foreign_folder = ResourceFolder.objects.create(studio=foreign_studio, name="Other folder")
    foreign_band = Band.objects.create(studio=foreign_studio, name="Other band")
    parent = ResourceFolder.objects.create(studio=studio, name="Parent")
    child = ResourceFolder.objects.create(studio=studio, name="Child", parent=parent)
    admin = client(admin_user)

    for target in (parent, child, foreign_folder):
        response = admin.patch(
            f"/api/resources/folders/{parent.pk}/", {"parent": str(target.pk)}, format="json"
        )
        assert response.status_code == 400
    parent.refresh_from_db()
    assert parent.parent_id is None

    for field, foreign in (("folder", foreign_folder), ("band", foreign_band)):
        response = admin.post(
            "/api/resources/library/", {"title": "New", "resource_type": "pdf", field: str(foreign.pk)},
            format="json",
        )
        assert response.status_code == 400
    assert not Resource.objects.filter(title="New").exists()
