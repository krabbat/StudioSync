import pytest
from apps.core.models import User

@pytest.mark.django_db
def test_login_choices_include_stored_contacts_without_reusing_accounts(authenticated_client, student):
    student.contact_email = "pupil-contact@example.org"
    student.additional_guardians = [
        {"first_name": "A", "last_name": "Parent", "phone": "", "email": "parent-choice@example.org"},
        {"first_name": "B", "last_name": "Parent", "phone": "", "email": "existing-parent@example.org"},
        {"first_name": "C", "last_name": "Parent", "phone": "", "email": "placeholder@local.invalid"},
    ]
    student.save(update_fields=["contact_email", "additional_guardians"])
    User.objects.create_user(email="existing-parent@example.org", role="parent")
    response = authenticated_client.get(f"/api/students/{student.pk}/")
    assert response.status_code == 200
    choices = {row["email"]: row["available"] for row in response.data["login_email_choices"]}
    assert choices["pupil-contact@example.org"] is True
    assert choices["parent-choice@example.org"] is True
    assert choices["existing-parent@example.org"] is False
    assert "placeholder@local.invalid" not in choices


@pytest.mark.django_db
def test_existing_login_email_changes_without_password_reset(authenticated_client, student_authenticated_client, student):
    account = student.user
    account.is_active = True
    account.is_approved = True
    account.set_password("Existing-password-123!")
    account.save(update_fields=["is_active", "is_approved", "password"])
    old_hash, old_contact, old_id = account.password, student.contact_email, account.pk
    endpoint = f"/api/students/{student.pk}/set-login-email/"
    User.objects.create_user(email="already-used@example.org", role="student")
    assert student_authenticated_client.post(endpoint, {"login_email": "forbidden@example.org"}, format="json").status_code == 403
    assert authenticated_client.post(endpoint, {"login_email": "already-used@example.org"}, format="json").status_code == 400
    assert authenticated_client.post(endpoint, {"login_email": "placeholder@local.invalid"}, format="json").status_code == 400
    response = authenticated_client.post(endpoint, {"login_email": "new-login@example.org"}, format="json")
    assert response.status_code == 200, response.data
    assert response.data["login_email"] == "new-login@example.org"
    assert response.data["login_enabled"] is True
    account.refresh_from_db()
    student.refresh_from_db()
    assert account.pk == old_id
    assert account.email == "new-login@example.org"
    assert account.password == old_hash
    assert account.check_password("Existing-password-123!")
    assert student.contact_email == old_contact
    assert student.user_id == old_id
    assert {"email": "new-login@example.org", "available": True} in response.data["login_email_choices"]
