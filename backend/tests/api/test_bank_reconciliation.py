import pytest
from apps.billing.models import BankReconciliationConfig


@pytest.mark.django_db
def test_bank_setup_can_be_saved_without_credentials(authenticated_client, student_authenticated_client, studio):
    url = "/api/billing/reconciliation/bank/"
    assert student_authenticated_client.get(url).status_code == 403
    response = authenticated_client.get(url)
    assert response.status_code == 200
    assert response.data["bank_code"] == "16050000"
    assert response.data["connection_available"] is False
    assert response.data["product_id"] == ""
    response = authenticated_client.put(url, {"import_from": "2026-12-25"}, format="json")
    assert response.status_code == 200, response.data
    assert response.data["import_from"] == "2026-12-25"
    response = authenticated_client.put(url, {"product_id":"example", "login_name":"example-user"}, format="json")
    assert response.status_code == 200
    assert response.data["product_id"] == "example"
    assert response.data["import_from"] == "2026-12-25"
    assert authenticated_client.put(url, {"pin": "not-a-real-pin"}, format="json").status_code == 400
    assert authenticated_client.put(url, {"iban": "DE00000000000000000000"}, format="json").status_code == 400
    assert BankReconciliationConfig.objects.filter(studio=studio).count() == 1


@pytest.mark.django_db
def test_bank_retrieval_is_not_available_until_fints_is_implemented(authenticated_client, student_authenticated_client):
    url = "/api/billing/reconciliation/bank/"
    setup = authenticated_client.get(url).data
    assert setup["automatic"] is False
    assert setup["last_success"] is None
    assert setup["rows"] == []
    assert authenticated_client.post(url, {"action":"sync","from_date":"2026-11-01"}, format="json").status_code == 409
    assert student_authenticated_client.post(url, {"action":"sync"}, format="json").status_code == 403
