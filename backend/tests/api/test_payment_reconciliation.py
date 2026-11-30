from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.utils import timezone

from apps.billing.models import IncomingPayment, Invoice, InvoiceLineItem, Payment, PaymentReconciliationConfig, TuitionMonth
from apps.billing.reconciliation import incoming_values, normalized, run_import, reconcile_one, BERLIN
from apps.core.models import Family


def config_for(studio, automatic=True):
    return PaymentReconciliationConfig.objects.create(studio=studio, paypal_client_id="test",
        paypal_secret="secret", import_from=timezone.localdate(timezone=BERLIN)-timedelta(days=1), automatic=automatic)


def paypal_row(name, value="135.00", external="PAY-1", code="T0000", status="S", currency="EUR"):
    return {"transaction_info": {"transaction_id": external, "transaction_status":status,
        "transaction_event_code":code, "transaction_amount":{"value":value,"currency_code":currency},
        "transaction_initiation_date":timezone.now().isoformat()},
        "payer_info":{"payer_name":{"alternate_full_name":name}}}


def invoice_for(studio, student, *, amount="135.00", family=None, test=False, allocate=False):
    today=timezone.localdate(timezone=BERLIN)
    invoice=Invoice.objects.create(studio=studio, student=None if family else student, family=family,
        monthly_test=test, total_amount=Decimal(amount), subtotal=Decimal(amount), status="sent",
        sent_at=timezone.now(), service_month=today.replace(day=1), issue_date=today, due_date=today+timedelta(days=7))
    if allocate:
        line=InvoiceLineItem.objects.create(invoice=invoice,student=student,
            student_name_snapshot=student.user.get_full_name(),description="Unterricht",unit_price=Decimal(amount))
        TuitionMonth.objects.create(student=student,month=invoice.service_month,invoice=invoice,line_item=line)
    return invoice


def test_only_successful_euro_payments_and_unicode():
    assert normalized("  JÖRG  Groß ") == normalized("jörg gross")
    assert incoming_values(paypal_row("Böhm"))[1]["payer_name"] == "Böhm"
    for row in [paypal_row("Test",value="-1"),paypal_row("Test",code="T1107"),
                paypal_row("Test",status="P"),paypal_row("Test",currency="USD")]:
        assert incoming_values(row) is None


@pytest.mark.django_db
def test_import_matches_exact_name_once_and_ignores_test_invoice(studio, student):
    config=config_for(studio)
    invoice=invoice_for(studio,student)
    test=invoice_for(studio,student,test=True)
    row=paypal_row(student.user.get_full_name())
    with patch("apps.billing.reconciliation.paypal_rows",return_value=[row,row]):
        run_import(studio.pk,manual=True)
        config.refresh_from_db()
        config.last_attempt=None
        config.save(update_fields=["last_attempt"])
        run_import(studio.pk,manual=True)
    invoice.refresh_from_db()
    test.refresh_from_db()
    assert invoice.status=="paid"
    assert test.amount_paid==0
    assert IncomingPayment.objects.count()==1
    assert Payment.objects.filter(invoice=invoice).count()==1


@pytest.mark.django_db
def test_preview_then_family_payment_and_remember_alias(authenticated_client, student_authenticated_client, studio, student):
    family=Family.objects.create(studio=studio,name="Testfamilie")
    student.family=family
    student.save(update_fields=["family"])
    config=config_for(studio,False)
    invoice=invoice_for(studio,student,family=family,allocate=True)
    with patch("apps.billing.reconciliation.paypal_rows",return_value=[paypal_row("Andere Person",value="50.00")]):
        run_import(studio.pk,manual=True)
    row=IncomingPayment.objects.get()
    assert row.state=="pending"
    assert not Payment.objects.exists()
    url="/api/billing/reconciliation/"
    assert student_authenticated_client.get(url).status_code==403
    response=authenticated_client.get(url)
    assert response.status_code==200
    assert "secret" not in response.data
    response=authenticated_client.post(url,{"action":"assign","id":row.pk,"invoice":str(invoice.pk),"remember":True},format="json")
    assert response.status_code==200,response.data
    invoice.refresh_from_db()
    config.refresh_from_db()
    assert invoice.amount_paid==Decimal("50.00")
    assert invoice.status=="partial"
    assert Payment.objects.get(invoice=invoice).allocations.count()==1
    assert config.aliases[normalized("Andere Person")]=="family:"+str(family.pk)
    second=IncomingPayment.objects.create(studio=studio,external_id="second",payer_name="Andere Person",
        received_at=timezone.now(),amount=Decimal("85.00"))
    assert reconcile_one(config,second.pk)
    invoice.refresh_from_db()
    assert invoice.status=="paid"
    assert authenticated_client.delete("/api/billing/invoices/"+str(invoice.pk)+"/").status_code==400


@pytest.mark.django_db
def test_manual_full_family_payment_without_automatic_reconciliation(authenticated_client, studio, student):
    from django.db import connection, transaction
    from apps.billing.reconciliation import eligible_invoices
    family = Family.objects.create(studio=studio, name="Testfamilie")
    student.family = family
    student.save(update_fields=["family"])
    config = config_for(studio, False)
    invoice = invoice_for(studio, student, family=family, allocate=True, amount="120.00")
    incoming = IncomingPayment.objects.create(studio=studio, external_id="family-full",
        payer_name="Abweichender Name", received_at=timezone.now(), amount=Decimal("120.00"))
    # Do not introduce an optional outer join into the PostgreSQL row lock.
    with transaction.atomic():
        locked = eligible_invoices(studio.pk).select_for_update().filter(pk=invoice.pk)
        assert "LEFT OUTER JOIN" not in str(locked.query).upper()
        assert locked.get().pk == invoice.pk
    url = "/api/billing/reconciliation/"
    data = {"action": "assign", "id": incoming.pk, "invoice": str(invoice.pk), "remember": True}
    response = authenticated_client.post(url, data, format="json")
    assert response.status_code == 200, response.data
    incoming.refresh_from_db()
    invoice.refresh_from_db()
    config.refresh_from_db()
    assert incoming.state == "booked"
    assert invoice.status == "paid"
    assert invoice.amount_paid == Decimal("120.00")
    assert config.automatic is False
    assert config.aliases[normalized(incoming.payer_name)] == "family:" + str(family.pk)
    assert authenticated_client.post(url, data, format="json").status_code == 400
    assert Payment.objects.filter(invoice=invoice).count() == 1


@pytest.mark.django_db
def test_current_snapshot_replaces_old_pending_and_clear_preserves_booked(authenticated_client, studio, student):
    config = config_for(studio, False)
    invoice = invoice_for(studio, student)
    url = "/api/billing/reconciliation/"
    booked = IncomingPayment.objects.create(studio=studio, external_id="booked",
        payer_name=student.user.get_full_name(), received_at=timezone.now(), amount=Decimal("135.00"))
    assert reconcile_one(config, booked.pk, invoice.pk)
    old = IncomingPayment.objects.create(studio=studio, external_id="old",
        payer_name="Alt", received_at=timezone.now(), amount=Decimal("10.00"))
    ignored = IncomingPayment.objects.create(studio=studio, external_id="ignored",
        payer_name="Ignoriert", received_at=timezone.now(), amount=Decimal("10.00"), state="ignored")
    with patch("apps.billing.reconciliation.paypal_rows", side_effect=ValueError("API Fehler")):
        assert authenticated_client.post(url, {"action":"sync"}, format="json").status_code == 400
    assert IncomingPayment.objects.filter(pk=old.pk).exists()
    current = paypal_row("Neu", external="current")
    with patch("apps.billing.reconciliation.paypal_rows", return_value=[current, paypal_row(student.user.get_full_name(), external="booked")]) as fetch:
        response = authenticated_client.post(url, {"action":"sync", "from_date":str(config.import_from)}, format="json")
        assert response.status_code == 200, response.data
        assert fetch.call_args.kwargs["manual"] is True
        assert fetch.call_args.kwargs["from_date"] == config.import_from
    assert not IncomingPayment.objects.filter(pk__in=[old.pk, ignored.pk]).exists()
    assert {r["state"] for r in response.data["rows"]} == {"pending", "booked"}
    assert next(r for r in response.data["rows"] if r["state"] == "booked")["invoice"] == invoice.invoice_number
    current_id = next(r["id"] for r in response.data["rows"] if r["state"] == "pending")
    assert authenticated_client.post(url, {"action":"delete", "id":current_id}, format="json").status_code == 200
    with patch("apps.billing.reconciliation.paypal_rows", return_value=[current]):
        response = authenticated_client.post(url, {"action":"sync"}, format="json")
        assert len(response.data["rows"]) == 1
    assert authenticated_client.post(url, {"action":"clear"}, format="json").data["rows"] == []
    assert IncomingPayment.objects.filter(pk=booked.pk, state="booked").exists()
    assert Payment.objects.filter(invoice=invoice).count() == 1
    with patch("apps.billing.reconciliation.paypal_rows", return_value=[paypal_row(student.user.get_full_name(), external="booked")]):
        response = authenticated_client.post(url, {"action":"sync"}, format="json")
    assert response.data["rows"][0]["state"] == "booked"
    assert authenticated_client.post(url, {"action":"delete", "id":booked.pk}, format="json").data["rows"] == []
    assert Payment.objects.filter(invoice=invoice).count() == 1
    detail = authenticated_client.get("/api/billing/invoices/"+str(invoice.pk)+"/").data
    assert detail["payment_entries"][0]["received_at"] == booked.received_at.isoformat()
    assert detail["payment_entries"][0]["amount"] == "135.00"


@pytest.mark.django_db
def test_manual_fetch_uses_requested_start_even_after_recent_sync(studio):
    from apps.billing.reconciliation import paypal_rows
    from urllib.parse import parse_qs, urlsplit
    config = config_for(studio, False)
    config.last_success = timezone.now()
    start = timezone.localdate(timezone=BERLIN)-timedelta(days=20)
    with patch("apps.billing.reconciliation.request_json", side_effect=[{"access_token":"mock"}, {"total_items":0}]) as request:
        assert list(paypal_rows(config, timezone.now(), from_date=start, manual=True)) == []
        query = parse_qs(urlsplit(request.call_args_list[1].args[0]).query)
        from datetime import datetime, time, timezone as utc
        expected = datetime.combine(start,time.min,BERLIN).astimezone(utc.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        assert query["start_date"] == [expected]


@pytest.mark.django_db
def test_automatic_fills_oldest_invoice_and_leaves_remaining_balance(studio, student):
    config = config_for(studio)
    old = invoice_for(studio, student, amount="70.00")
    old.service_month = (old.service_month-timedelta(days=1)).replace(day=1)
    old.save(update_fields=["service_month"])
    current = invoice_for(studio, student, amount="135.00")
    incoming = IncomingPayment.objects.create(studio=studio,external_id="split",payer_name=student.user.get_full_name(),
        received_at=timezone.now(),amount=Decimal("100.00"))
    assert reconcile_one(config, incoming.pk)
    old.refresh_from_db()
    current.refresh_from_db()
    incoming.refresh_from_db()
    assert old.status == "paid"
    assert current.amount_paid == Decimal("30.00")
    assert current.status == "partial"
    assert incoming.state == "booked"
    assert incoming.additional_parts.count() == 1
    assert not reconcile_one(config, incoming.pk)


@pytest.mark.django_db
def test_rule_settings_and_schedule(authenticated_client, student_authenticated_client, studio):
    from datetime import datetime, time
    from apps.billing.reconciliation import automatic_due, automatic_start
    config = config_for(studio, False)
    url = "/api/billing/reconciliation/rules/"
    assert student_authenticated_client.get(url).status_code == 403
    data = {"automatic": True, "frequency":2, "first_time":"10:00", "second_time":"18:00",
            "lookback_days":14, "cutoff_day":25, "retry_minutes":60}
    assert authenticated_client.put(url,data,format="json").status_code == 200
    config.refresh_from_db()
    now = datetime.combine(timezone.localdate(timezone=BERLIN),time(10,1),BERLIN)
    assert automatic_due(config, now)
    config.last_auto_attempt = now
    assert not automatic_due(config, now+timedelta(minutes=30))
    assert automatic_due(config, now+timedelta(minutes=61))
    config.last_auto_success = now
    assert not automatic_due(config, now+timedelta(hours=2))
    assert automatic_due(config, now+timedelta(hours=8))
    assert automatic_start(config,now) == config.import_from
    config.import_from = now.date()-timedelta(days=90)
    assert automatic_start(config,now) == now.date()-timedelta(days=13)
    config.last_auto_success = now-timedelta(days=30)
    assert automatic_start(config,now) == now.date()-timedelta(days=30)
    assert authenticated_client.put(url,{"automatic":False},format="json").status_code == 200
    config.refresh_from_db()
    assert not automatic_due(config,now+timedelta(days=1))


@pytest.mark.django_db
def test_surplus_is_not_lost_or_booked_twice(studio, student):
    config = config_for(studio)
    invoice = invoice_for(studio, student, amount="50.00")
    incoming = IncomingPayment.objects.create(studio=studio,external_id="surplus",
        payer_name=student.user.get_full_name(),received_at=timezone.now(),amount=Decimal("80.00"))
    assert reconcile_one(config, incoming.pk)
    incoming.refresh_from_db()
    assert incoming.state == "partial"
    from apps.billing.reconciliation import unallocated
    assert unallocated(incoming) == Decimal("30.00")
    assert not reconcile_one(config,incoming.pk)
    next_invoice = invoice_for(studio, student, amount="60.00")
    assert reconcile_one(config,incoming.pk,next_invoice.pk)
    incoming.refresh_from_db()
    next_invoice.refresh_from_db()
    assert incoming.state == "booked"
    assert next_invoice.amount_paid == Decimal("30.00")
    assert unallocated(incoming) == 0
    assert Payment.objects.filter(transaction_id="surplus").count() == 2
