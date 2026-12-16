from datetime import date

import pytest

from apps.billing.models import StudentBillingProfile
from apps.core.models import TeachingContract


@pytest.mark.django_db
def test_student_own_lesson_account_read_only(student_authenticated_client, student):
    url = f"/api/students/{student.pk}/lesson-account/"
    response = student_authenticated_client.get(url)
    assert response.status_code == 200, response.data
    assert response.data["available"] is False
    TeachingContract.objects.create(student=student, contract_start_date=date(2026, 1, 1),
        contract_year_start=date(2026, 1, 1), lesson_minutes=45, monthly_amount=135)
    response = student_authenticated_client.get(url)
    assert response.status_code == 200, response.data
    assert response.data["available"] is True
    assert "quota_reason" not in response.data
    assert student_authenticated_client.post(url, {"action": "set_quota", "quota": 1}, format="json").status_code == 403


@pytest.mark.django_db
def test_student_billing_requires_admin_assigned_recipient(student_authenticated_client, student):
    url = f"/api/students/{student.pk}/billing-profile/"
    assert student_authenticated_client.get(url).status_code == 403
    billing = StudentBillingProfile.objects.create(student=student, recipient_name="Other Person",
        recipient_email="other@example.org")
    assert student_authenticated_client.get(url).status_code == 403
    # The named payer can be a parent while invoices are explicitly sent
    # to the pupil's administrator-assigned login address.
    billing.recipient_email = student.user.email
    billing.payment_method = "paypal"
    billing.save()
    response = student_authenticated_client.get(url)
    assert response.status_code == 200
    assert response.data["recipient_name"] == "Other Person"
    assert response.data["payment_method"] == "paypal"
    assert student_authenticated_client.put(url, {"recipient_name": "Changed"}, format="json").status_code == 403
    billing.recipient_email = "other@example.org"
    billing.save()
    assert student_authenticated_client.get(url).status_code == 403


@pytest.mark.django_db
def test_student_cannot_change_assigned_instrument(student_authenticated_client, student):
    response = student_authenticated_client.patch("/api/core/users/me/", {"instrument": "Guitar"}, format="json")
    assert response.status_code == 400
    student.refresh_from_db()
    assert student.instrument == "Piano"
