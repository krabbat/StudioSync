from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.db import connection
from django.utils import timezone

from apps.billing.bank_reconciliation import run_bank_import
from apps.billing.fints_import import BankImportError
from apps.billing.models import BankReconciliationConfig, IncomingPayment, Payment, PaymentReconciliationConfig
from apps.billing.reconciliation import BERLIN
from .test_payment_reconciliation import invoice_for

URL = "/api/billing/reconciliation/bank/"
PAYPAL = "/api/billing/reconciliation/"
PRODUCT = "P" * 25
PIN = "test-pin-only"


def iban():
    bban = "16050000" + "1234567890"
    return "DE" + str(98 - int(bban + "131400") % 97).zfill(2) + bban


def setup_bank(client):
    start = timezone.localdate(timezone=BERLIN) - timedelta(days=7)
    response = client.put(URL, {"product_id": PRODUCT, "pin": PIN,
        "login_name": "example-user", "iban": iban(), "import_from": start.isoformat()}, format="json")
    assert response.status_code == 200, response.data
    return start, response.data


@pytest.mark.django_db
def test_bank_setup_admin_only_encrypted_write_only(authenticated_client, student_authenticated_client, studio):
    assert student_authenticated_client.get(URL).status_code == 403
    assert student_authenticated_client.put(URL, {"pin": PIN}, format="json").status_code == 403
    data = authenticated_client.get(URL).data
    assert data["bank_code"] == "16050000"
    assert not data["connection_available"]
    assert not data["product_saved"]
    assert not data["pin_saved"]
    assert authenticated_client.put(URL, {"product_id": "short"}, format="json").status_code == 400
    assert authenticated_client.put(URL, {"iban": "DE00000000000000000000"}, format="json").status_code == 400
    start, data = setup_bank(authenticated_client)
    assert data["connection_available"] and data["product_valid"] and data["pin_saved"]
    assert "pin" not in data and "product_id" not in data
    assert not data["automatic"]
    config = BankReconciliationConfig.objects.get(studio=studio)
    assert config.pin == PIN and config.product_id == PRODUCT
    with connection.cursor() as cursor:
        cursor.execute("SELECT pin, product_id FROM billing_bankreconciliationconfig WHERE id = %s", [config.pk])
        stored_pin, stored_product = cursor.fetchone()
    assert stored_pin.startswith("ssenc:v1:") and stored_pin != PIN
    assert stored_product.startswith("ssenc:v1:") and stored_product != PRODUCT
    response = authenticated_client.put(URL, {"pin": "", "product_id": "", "tan_medium": "Testgerät"}, format="json")
    assert response.status_code == 200
    config.refresh_from_db()
    assert config.pin == PIN and config.product_id == PRODUCT and config.import_from == start
    assert config.tan_medium == "Testgerät"


@pytest.mark.django_db
def test_manual_bank_import_never_posts_and_preserves_paypal(authenticated_client, student_authenticated_client, studio, student):
    start, _ = setup_bank(authenticated_client)
    shared = PaymentReconciliationConfig.objects.get(studio=studio)
    shared.automatic = True
    shared.save(update_fields=["automatic"])
    invoice = invoice_for(studio, student)
    paypal = IncomingPayment.objects.create(studio=studio, provider="paypal", external_id="paypal-only",
        payer_name="PayPal payer", received_at=timezone.now(), amount=Decimal("10.00"))
    snapshot = {"fints:stable:1": {"payer_name": student.user.get_full_name(),
        "received_at": timezone.now(), "amount": Decimal("135.00")}}
    assert student_authenticated_client.post(URL, {"action":"sync"}, format="json").status_code == 403
    with patch("apps.billing.bank_reconciliation.async_task") as task:
        response = authenticated_client.post(URL, {"action":"sync", "from_date":start.isoformat()}, format="json")
        assert response.status_code == 200, response.data
        assert response.data["run_state"] == "queued"
        assert task.call_count == 1
        args = task.call_args.args
        assert PIN not in repr(args) and PRODUCT not in repr(args)
        assert authenticated_client.post(URL, {"action":"sync"}, format="json").status_code == 400
        assert authenticated_client.put(URL, {"pin":"changed"}, format="json").status_code == 400
    with patch("apps.billing.bank_reconciliation.read_bank", return_value=snapshot) as fetch:
        assert run_bank_import(*args[1:])
        assert not run_bank_import(*args[1:])  # queue redelivery cannot reuse the PIN
        assert fetch.call_count == 1
    data = authenticated_client.get(URL).data
    assert data["run_state"] == "success" and data["last_success"]
    assert len(data["rows"]) == 1
    row = IncomingPayment.objects.get(provider="bank_transfer")
    assert row.state == "pending"
    assert not Payment.objects.exists()
    assert authenticated_client.post(PAYPAL, {"action":"delete","id":row.pk}, format="json").status_code == 400
    assert authenticated_client.post(URL, {"action":"delete","id":paypal.pk}, format="json").status_code == 400
    result = authenticated_client.post(URL, {"action":"assign","id":row.pk,"invoice":str(invoice.pk),"remember":True}, format="json")
    assert result.status_code == 200, result.data
    row.refresh_from_db()
    assert row.state == "booked" and row.payment.payment_method == "bank_transfer"
    # Same statement again: the already booked record survives.
    with patch("apps.billing.bank_reconciliation.async_task") as task:
        assert authenticated_client.post(URL, {"action":"sync"}, format="json").status_code == 200
        args = task.call_args.args
    with patch("apps.billing.bank_reconciliation.read_bank", return_value=snapshot):
        assert run_bank_import(*args[1:])
    assert Payment.objects.count() == 1
    assert authenticated_client.post(URL, {"action":"clear"}, format="json").data["rows"] == []
    assert IncomingPayment.objects.filter(pk=row.pk,state="booked").exists()
    assert IncomingPayment.objects.filter(pk=paypal.pk,in_current_result=True).exists()


@pytest.mark.django_db
def test_failed_bank_import_preserves_previous_snapshot(authenticated_client, studio):
    setup_bank(authenticated_client)
    previous = IncomingPayment.objects.create(studio=studio, provider="bank_transfer", external_id="previous",
        payer_name="Böhm", received_at=timezone.now(), amount=Decimal("12.00"))
    with patch("apps.billing.bank_reconciliation.async_task") as task:
        assert authenticated_client.post(URL, {"action":"sync"}, format="json").status_code == 200
        args = task.call_args.args
    with patch("apps.billing.bank_reconciliation.read_bank", side_effect=BankImportError("Bank hat abgelehnt.")):
        assert not run_bank_import(*args[1:])
    data = authenticated_client.get(URL).data
    assert data["run_state"] == "error"
    assert len(data["rows"]) == 1 and data["rows"][0]["id"] == previous.pk
