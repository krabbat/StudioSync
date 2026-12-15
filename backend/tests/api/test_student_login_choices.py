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
