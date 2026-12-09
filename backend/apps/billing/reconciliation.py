"""Read-only PayPal ingestion and auditable incoming payment reconciliation."""
import base64
import json
import logging
import unicodedata
from datetime import date, datetime, time, timedelta, timezone as utc
from decimal import Decimal, InvalidOperation
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from zoneinfo import ZoneInfo

from django.db import DatabaseError, transaction
from django.db.models import Q
from rest_framework import serializers
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Student, Studio
from apps.core.tenancy import studio_for_request
from .models import BlockInvoice, Invoice, IncomingPayment, IncomingPaymentPart, PaymentReconciliationConfig, Payment
from .family_payments import book_allocated_payment, line_balances
from .payment_status import open_amount

LOG = logging.getLogger(__name__)
BERLIN = ZoneInfo("Europe/Berlin")
BASE = "https://api-m.paypal.com"
CODES = {"T0000", "T0001", "T0002", "T0003", "T0005", "T0006", "T0007", "T0011", "T0012", "T0018", "T0019", "T0022", "T0023"}
ZERO = Decimal("0.00")
NOTE = "MUSART: automatischer Zahlungsabgleich"


def normalized(name):
    return " ".join(unicodedata.normalize("NFC", name or "").casefold().split())


def request_json(path, headers, body=None):
    req = Request(BASE + path, headers=headers, data=body)
    try:
        with urlopen(req, timeout=20) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        raise ValueError("PayPal API: HTTP " + str(exc.code)) from None
    except (URLError, TimeoutError, ValueError):
        raise ValueError("PayPal API nicht erreichbar oder ungültige Antwort.") from None


def paypal_rows(config, now, *, from_date=None, manual=False):
    basic = base64.b64encode((config.paypal_client_id + ":" + config.paypal_secret).encode("utf-8")).decode("ascii")
    token = request_json("/v1/oauth2/token", {"Authorization": "Basic " + basic,
        "Content-Type": "application/x-www-form-urlencoded"}, b"grant_type=client_credentials")
    if not token.get("access_token"):
        raise ValueError("PayPal-Zugriffstoken fehlt.")
    headers = {"Authorization": "Bearer " + token["access_token"], "Accept": "application/json"}
    start = datetime.combine(from_date or config.import_from, time.min, BERLIN).astimezone(utc.utc)
    end = now.astimezone(utc.utc)
    while start < end:
        stop = min(end, start + timedelta(days=30))
        page = 1
        while True:
            params = {"start_date": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                      "end_date": stop.strftime("%Y-%m-%dT%H:%M:%SZ"), "fields": "all",
                      "balance_affecting_records_only": "Y", "page_size": 500, "page": page}
            data = request_json("/v1/reporting/transactions?" + urlencode(params), headers)
            if "transaction_details" not in data and data.get("total_items") != 0:
                raise ValueError("PayPal lieferte keine gültige Transaktionsliste.")
            yield from data.get("transaction_details") or []
            if page >= int(data.get("total_pages", 1)):
                break
            page += 1
        start = stop


def incoming_values(row):
    info = row.get("transaction_info") or {}
    money = info.get("transaction_amount") or {}
    if info.get("transaction_status") != "S" or info.get("transaction_event_code") not in CODES or money.get("currency_code") != "EUR":
        return None
    try:
        amount = Decimal(money["value"])
        when = datetime.fromisoformat(info["transaction_initiation_date"].replace("Z", "+00:00"))
        external = str(info["transaction_id"])
        if not amount.is_finite() or amount <= 0 or amount > Decimal("99999999.99") or amount != amount.quantize(Decimal(".01")) or when.tzinfo is None or not external or len(external) > 200:
            return None
    except (KeyError, ValueError, TypeError, InvalidOperation):
        return None
    name = (row.get("payer_info") or {}).get("payer_name") or {}
    payer = name.get("alternate_full_name") or " ".join(filter(None, [name.get("given_name"), name.get("surname")]))
    return external, {"payer_name": str(payer)[:255], "received_at": when, "amount": amount}


def eligible_invoices(studio_id):
    # A reverse optional one-to-one exclusion may generate a LEFT OUTER JOIN.
    # PostgreSQL cannot lock its nullable side using SELECT FOR UPDATE.
    # Keep the locking query on the invoice table using a subquery instead.
    test_blocks = BlockInvoice.objects.filter(test_only=True).values("invoice_id")
    return Invoice.objects.filter(studio_id=studio_id, monthly_test=False, sent_at__isnull=False,
        status__in=["sent", "partial", "overdue"]).exclude(pk__in=test_blocks).exclude(invoice_number__startswith="TEST-")


def targets(config, payer):
    key = normalized(payer)
    if not key:
        return set()
    found = set()
    for student in Student.objects.filter(studio_id=config.studio_id, user__role="student").select_related("user", "family"):
        if normalized(student.user.get_full_name()) == key:
            if student.family_id and not student.family.individual_billing:
                found.add("family:" + str(student.family_id))
            else:
                found.add("student:" + str(student.pk))
    alias = config.aliases.get(key)
    if alias:
        found.add(alias)
    return found


def target_of(invoice):
    return "family:" + str(invoice.family_id) if invoice.family_id else "student:" + str(invoice.student_id)


def candidate_for(config, incoming, from_date=None):
    matches = targets(config, incoming.payer_name)
    if incoming.payment_id:
        # Keep any remaining credit with its already assigned recipient.
        matches = {target_of(incoming.payment.invoice)}
    if len(matches) != 1:
        return None, "Name nicht zugeordnet" if not matches else "Name nicht eindeutig"
    kind, pk = next(iter(matches)).split(":", 1)
    local_day = incoming.received_at.astimezone(BERLIN).date()
    month = local_day.replace(day=1)
    max_month = (month.replace(day=28) + timedelta(days=4)).replace(day=1) if local_day.day >= config.cutoff_day else month
    qs = eligible_invoices(config.studio_id).filter(**{kind + "_id": pk}).filter(
        Q(service_month__lte=max_month) | Q(service_month__isnull=True, issue_date__lte=local_day))
    rows = sorted((i for i in qs if open_amount(i) > ZERO),
                  key=lambda i: (i.service_month or i.issue_date, i.issue_date, str(i.pk)))
    if not rows:
        return None, "Keine passende offene Rechnung"
    # An earlier manual posting for this recipient/provider could be the same
    # transaction. Do not book it again automatically without review.
    if not incoming.payment_id:
        from .payment_status import MANUAL_PAYMENT_NOTE
        manual = Payment.objects.filter(invoice__studio_id=config.studio_id,
            **{"invoice__" + kind + "_id": pk}, status="completed",
            notes=MANUAL_PAYMENT_NOTE, payment_method=incoming.provider,
            amount=incoming.amount, processed_at__date__range=(local_day-timedelta(days=7), local_day+timedelta(days=7)))
        if manual.exists():
            return None, "Möglicherweise bereits manuell verbucht – bitte prüfen"
    return rows[0], ""


def linked_payments(incoming):
    first = [incoming.payment] if incoming.payment_id else []
    return first + [part.payment for part in incoming.additional_parts.select_related("payment__invoice").all()]


def unallocated(incoming):
    return incoming.amount - sum((p.amount for p in linked_payments(incoming)), ZERO)


def book(incoming, invoice, actor=None, line_id=None):
    remaining = open_amount(invoice)
    amount = min(unallocated(incoming), remaining)
    if amount <= ZERO:
        raise ValidationError("Kein offener Betrag vorhanden.")
    if invoice.tuition_months.exists():
        balances = line_balances(invoice)
        lines = [(line, balances[str(line.pk)]["remaining"]) for line in invoice.line_items.order_by("created_at", "pk")]
        lines = [(line, value) for line, value in lines if value > ZERO]
        if line_id and amount < remaining:
            allocations = {str(line_id): str(amount)}
        elif actor and amount < remaining and len(lines)>1:
            raise ValidationError("Teilzahlung einer Familienrechnung: Bitte Rechnungsposition auswählen.")
        else:
            allocations = {}
            rest = amount
            for line, value in lines:
                part = min(rest, value)
                if part > ZERO:
                    allocations[str(line.pk)] = str(part)
                    rest -= part
            if rest != ZERO:
                raise ValidationError("Rechnungspositionen stimmen nicht mit dem offenen Betrag überein.")
        payment = book_allocated_payment(invoice, allocations, incoming.provider, actor,
            notes=NOTE, transaction_id=incoming.external_id, processed_at=incoming.received_at)
    else:
        payment = Payment.objects.create(invoice=invoice, amount=amount,
            payment_method=incoming.provider, transaction_id=incoming.external_id,
            notes=NOTE, status="completed", processed_by=actor, processed_at=incoming.received_at)
        invoice.amount_paid += amount
        invoice.status = "paid" if invoice.amount_paid == invoice.total_amount else "partial"
        invoice.paid_date = incoming.received_at.astimezone(BERLIN).date() if invoice.status == "paid" else None
        invoice.save(update_fields=["amount_paid", "status", "paid_date", "updated_at"])
    if incoming.payment_id:
        IncomingPaymentPart.objects.create(incoming=incoming, payment=payment)
    else:
        incoming.payment = payment
    rest = unallocated(incoming)
    incoming.state = "booked" if rest == ZERO else "partial"
    incoming.reason = "" if rest == ZERO else "Restbetrag noch nicht zugeordnet"
    incoming.save(update_fields=["payment", "state", "reason"])


@transaction.atomic
def reconcile_one(config, pk, invoice_id=None, actor=None, remember=False, line_id=None, *, automatic_only=False):
    config = PaymentReconciliationConfig.objects.select_for_update().get(pk=config.pk)
    if automatic_only and not config.automatic:
        return False
    incoming = IncomingPayment.objects.select_for_update().filter(pk=pk, studio_id=config.studio_id).first()
    if incoming is None or incoming.state not in ("pending", "partial"):
        if actor:
            raise ValidationError({"detail": "Zahlung nicht verfügbar oder bereits verbucht."})
        return False
    manual = invoice_id is not None
    booked = False
    while unallocated(incoming) > ZERO:
        if not manual:
            invoice, reason = candidate_for(config, incoming)
            if not invoice:
                incoming.reason = reason
                incoming.save(update_fields=["reason"])
                break
            invoice_id = invoice.pk
        invoice = eligible_invoices(config.studio_id).select_for_update().filter(pk=invoice_id).first()
        if not invoice or not (invoice.family_id or invoice.student_id):
            if actor:
                raise ValidationError("Rechnung nicht verfügbar.")
            break
        if incoming.payment_id and target_of(incoming.payment.invoice) != target_of(invoice):
            if actor:
                raise ValidationError("Restbetrag gehört zu einem anderen Rechnungsempfänger.")
            break
        try:
            with transaction.atomic():
                book(incoming, invoice, actor, line_id)
        except ValidationError as exc:
            if actor:
                raise
            incoming.reason = str(exc.detail[0] if isinstance(exc.detail, list) else exc.detail)[:255]
            incoming.save(update_fields=["reason"])
            break
        booked = True
        if remember and normalized(incoming.payer_name):
            config.aliases = {**config.aliases, normalized(incoming.payer_name): target_of(invoice)}
            config.save(update_fields=["aliases"])
        if manual:
            break
    return booked


def automatic_start(config, now):
    today = now.astimezone(BERLIN).date()
    start = today - timedelta(days=config.lookback_days-1)
    if config.last_auto_success:
        # Extend only for an outage longer than the ordinary lookback.
        start = min(start, config.last_auto_success.astimezone(BERLIN).date())
    return max(config.import_from, start)


def automatic_due(config, now):
    if not config.automatic or config.frequency not in (1, 2):
        return False
    local = now.astimezone(BERLIN)
    if not config.import_from or config.import_from > local.date():
        return False
    times = [config.first_time]
    if config.frequency == 2:
        times.append(config.second_time)
    times = [time.fromisoformat(t) if isinstance(t, str) else t for t in times]
    offsets = (-1, 0) if config.last_auto_success or config.last_auto_attempt else (0,)
    slots = [datetime.combine(local.date()+timedelta(days=offset), t, BERLIN)
             for offset in offsets for t in times]
    elapsed = [slot for slot in slots if slot <= local]
    if not elapsed:
        return False
    latest = max(elapsed)
    if config.last_auto_success and config.last_auto_success >= latest:
        return False
    if config.last_auto_attempt and now-config.last_auto_attempt < timedelta(minutes=config.retry_minutes):
        return False
    return True


def run_import(studio_id, manual=False, from_date=None):
    now = timezone.now()
    with transaction.atomic():
        config = PaymentReconciliationConfig.objects.select_for_update().get(studio_id=studio_id)
        if not (config.paypal_client_id and config.paypal_secret and config.import_from):
            raise ValueError("PayPal-Zugangsdaten und Abrufbeginn speichern.")
        if not manual and not automatic_due(config, now):
            return
        config.last_attempt = now
        if not manual:
            config.last_auto_attempt = now
        config.save(update_fields=["last_attempt", "last_auto_attempt"])
    try:
        start_date = (from_date or config.import_from) if manual else automatic_start(config, now)
        # Fetch all pages before replacing the current list. A failed or partial
        # API response must not erase the previous successful result.
        snapshot = {}
        for raw in paypal_rows(config, now, from_date=start_date, manual=manual):
            values = incoming_values(raw)
            if values:
                external, defaults = values
                if defaults["received_at"].astimezone(BERLIN).date() >= start_date:
                    snapshot[external] = defaults
        with transaction.atomic():
            config = PaymentReconciliationConfig.objects.select_for_update().get(pk=config.pk)
            if config.last_attempt != now:
                raise ValueError("Ein neuerer Abruf wurde gestartet. Ergebnis verworfen.")
            all_rows = IncomingPayment.objects.filter(studio_id=studio_id, provider="paypal")
            all_rows.update(in_current_result=False)
            current = all_rows.filter(payment__isnull=True)
            # Historical ignored entries are no longer permanent exclusions.
            current.exclude(state="pending", external_id__in=snapshot.keys()).delete()
            for external, defaults in snapshot.items():
                incoming, created = IncomingPayment.objects.get_or_create(studio_id=studio_id, provider="paypal",
                    external_id=external, defaults=defaults)
                if not created:
                    IncomingPayment.objects.filter(pk=incoming.pk).update(in_current_result=True)
                    if incoming.state == "pending" and not incoming.payment_id:
                        IncomingPayment.objects.filter(pk=incoming.pk, state="pending").update(**defaults)
        config.refresh_from_db()
        if config.automatic:
            boundary = datetime.combine(start_date, time.min, BERLIN)
            for pk in IncomingPayment.objects.filter(studio_id=studio_id, provider="paypal").filter(
                Q(state="pending", external_id__in=snapshot.keys(), received_at__gte=boundary) | Q(state="partial")
            ).order_by("received_at", "pk").values_list("pk", flat=True):
                config.refresh_from_db()
                if not config.automatic or config.last_attempt != now:
                    break
                reconcile_one(config, pk, automatic_only=True)
        else:
            for incoming in IncomingPayment.objects.filter(studio_id=studio_id, provider="paypal", state="pending", external_id__in=snapshot.keys()):
                candidate, reason = candidate_for(config, incoming, start_date)
                IncomingPayment.objects.filter(pk=incoming.pk, state="pending").update(
                    reason=("Vorschlag: " + candidate.invoice_number) if candidate else reason)
        updates = {"last_success": now, "error": ""}
        if not manual:
            updates["last_auto_success"] = now
        PaymentReconciliationConfig.objects.filter(pk=config.pk, last_attempt=now).update(**updates)
    except Exception as exc:
        LOG.warning("PayPal reconciliation failed for studio %s (%s)", studio_id, type(exc).__name__)
        message = str(exc) if type(exc) is ValueError else "Abruf oder Abgleich fehlgeschlagen. Serverprotokoll prüfen."
        PaymentReconciliationConfig.objects.filter(pk=config.pk, last_attempt=now).update(error=message[:255])
        raise ValueError(message) from None


def run_due_reconciliation():
    for studio_id in PaymentReconciliationConfig.objects.filter(automatic=True).values_list("studio_id", flat=True):
        try:
            run_import(studio_id)
        except ValueError:
            continue


def payload(config, provider="paypal"):
    # The current retrieval includes previously booked transactions, but
    # clearing the display never deletes their accounting records.
    rows = IncomingPayment.objects.filter(studio_id=config.studio_id, provider=provider,
        in_current_result=True, state__in=["pending", "partial", "booked"]).select_related("payment__invoice")
    invoices = []
    for invoice in eligible_invoices(config.studio_id).select_related("student__user", "family"):
        if open_amount(invoice) > ZERO:
            allocated = invoice.tuition_months.exists()
            balances = line_balances(invoice) if allocated else {}
            invoices.append({"id": str(invoice.pk), "number": invoice.invoice_number,
                "name": str(invoice.family) if invoice.family_id else invoice.student.user.get_full_name() if invoice.student_id else "",
                "month": invoice.service_month.isoformat() if invoice.service_month else None,
                "remaining": str(open_amount(invoice)), "lines": [
                    {"id": str(line.pk), "name": line.student_name_snapshot or line.description,
                     "remaining": str(balance["remaining"])}
                    for line in invoice.line_items.all()
                    for balance in [balances[str(line.pk)]]
                    if balance["remaining"] > ZERO
                ] if allocated else []})
    alias_names = {}
    for student in Student.objects.filter(studio_id=config.studio_id).select_related("user", "family"):
        alias_names["student:" + str(student.pk)] = student.user.get_full_name()
        if student.family_id:
            alias_names["family:" + str(student.family_id)] = str(student.family)
    return {"alias_names": alias_names, "client_id": config.paypal_client_id, "secret_saved": bool(config.paypal_secret),
        "import_from": config.import_from, "automatic": config.automatic,
        "last_success": config.last_success, "error": config.error,
        "aliases": config.aliases, "invoices": invoices, "rows": [
        {"id": row.pk, "name": row.payer_name, "date": row.received_at, "amount": str(row.amount),
         "state": row.state, "reason": row.reason,
         "invoice": ", ".join(p.invoice.invoice_number for p in linked_payments(row)) or None,
         "unallocated": str(unallocated(row))}
        for row in rows]}


class ReconciliationView(APIView):
    permission_classes = [IsAuthenticated]
    provider = "paypal"

    def config(self, request):
        studio = studio_for_request(request)
        if request.user.role != "admin" or not studio:
            raise PermissionDenied()
        return PaymentReconciliationConfig.objects.get_or_create(studio=studio)[0]

    def get(self, request):
        return Response(payload(self.config(request), self.provider))

    def put(self, request):
        config = self.config(request)
        try:
            start = date.fromisoformat(request.data.get("import_from") or "")
            if start > timezone.localdate(timezone=BERLIN) + timedelta(days=365):
                raise ValueError
        except (ValueError, TypeError):
            raise ValidationError("Bitte gültiges Startdatum eingeben.")
        client_id = str(request.data.get("client_id") or "").strip()
        secret = str(request.data.get("secret") or "").strip()
        if not client_id or len(client_id) > 255 or len(secret) > 1000 or not (secret or config.paypal_secret):
            raise ValidationError("Bitte Client ID und Secret eingeben.")
        if config.paypal_client_id != client_id or config.import_from != start:
            config.last_success = None
        config.paypal_client_id, config.import_from = client_id, start
        if secret:
            config.paypal_secret = secret
            config.last_success = None
        config.save(update_fields=["paypal_client_id", "paypal_secret", "import_from", "last_success"])
        return Response(payload(config, self.provider))

    def post(self, request):
        config = self.config(request)
        action = request.data.get("action")
        if action == "sync":
            if self.provider != "paypal":
                raise ValidationError("Ungültige Aktion.")
            try:
                start = date.fromisoformat(request.data["from_date"]) if request.data.get("from_date") else config.import_from
                if not start or start > timezone.localdate(timezone=BERLIN):
                    raise ValueError("Bitte ein Abrufdatum bis heute auswählen.")
                run_import(config.studio_id, manual=True, from_date=start)
            except (ValueError, TypeError) as exc:
                raise ValidationError({"detail": str(exc)}) from None
        elif action == "clear":
            with transaction.atomic():
                PaymentReconciliationConfig.objects.select_for_update().get(pk=config.pk)
                rows = IncomingPayment.objects.filter(studio_id=config.studio_id, provider=self.provider)
                rows.filter(payment__isnull=True).exclude(state="booked").delete()
                rows.update(in_current_result=False)
        elif action in ("assign", "ignore", "delete"):
            try:
                row_id = int(request.data.get("id"))
            except (ValueError, TypeError):
                raise ValidationError("Ungültige Zahlungs-ID.")
            row = IncomingPayment.objects.filter(studio_id=config.studio_id, provider=self.provider, pk=row_id, in_current_result=True).first()
            if not row:
                raise ValidationError("Zahlung nicht verfügbar.")
            if action in ("ignore", "delete"):
                with transaction.atomic():
                    PaymentReconciliationConfig.objects.select_for_update().get(pk=config.pk)
                    IncomingPayment.objects.filter(pk=row.pk, state="pending", payment__isnull=True).delete()
                    IncomingPayment.objects.filter(pk=row.pk, state__in=["booked","partial"]).update(in_current_result=False)
            else:
                if row.state not in ("pending", "partial"):
                    raise ValidationError({"detail": "Zahlung ist bereits verbucht."})
                if not request.data.get("invoice"):
                    raise ValidationError("Bitte Rechnung wählen.")
                from uuid import UUID
                try:
                    invoice_id = UUID(str(request.data["invoice"]))
                    line = UUID(str(request.data["line"])) if request.data.get("line") else None
                except (ValueError, TypeError):
                    raise ValidationError("Ungültige Rechnungs-ID.")
                try:
                    reconcile_one(config, row.pk, invoice_id, request.user,
                        request.data.get("remember") is True, line)
                except DatabaseError:
                    LOG.exception("Database error in manual payment reconciliation (incoming %s)", row.pk)
                    raise ValidationError({"detail": "Datenbankfehler beim Verbuchen. Die Buchung wurde zurückgerollt; siehe Backend-Protokoll."}) from None
                except ValidationError as exc:
                    codes = {"invalid_invoice": "Rechnung nicht für diese Buchung geeignet.",
                        "unallocated_payment": "Vorherige Zahlungen sind nicht vollständig den Rechnungspositionen zugeordnet.",
                        "invalid_allocation": "Bitte gültige Rechnungsposition auswählen.",
                        "invalid_amount": "Zahlungsbetrag ist ungültig.",
                        "amount_exceeds_line": "Zahlung übersteigt den offenen Betrag der ausgewählten Position.",
                        "invalid_method": "Zahlungsart nicht unterstützt."}
                    if isinstance(exc.detail, dict) and "code" in exc.detail:
                        raise ValidationError({"detail": codes.get(str(exc.detail["code"]), str(exc.detail["code"]))}) from None
                    raise
                except Exception:
                    LOG.exception("Unexpected manual payment reconciliation error (incoming %s)", row.pk)
                    raise ValidationError({"detail": "Interner Fehler bei der Buchung. Die Buchung wurde zurückgerollt; siehe Backend-Protokoll."}) from None
        elif action == "remove_alias":
            with transaction.atomic():
                locked = PaymentReconciliationConfig.objects.select_for_update().get(pk=config.pk)
                locked.aliases.pop(str(request.data.get("name") or ""), None)
                locked.save(update_fields=["aliases"])
        else:
            raise ValidationError("Ungültige Aktion.")
        config.refresh_from_db()
        return Response(payload(config, self.provider))


class RulesSerializer(serializers.ModelSerializer):
    frequency = serializers.ChoiceField(choices=[1, 2])
    lookback_days = serializers.IntegerField(min_value=1, max_value=90)
    cutoff_day = serializers.IntegerField(min_value=20, max_value=28)
    retry_minutes = serializers.IntegerField(min_value=15, max_value=1440)

    class Meta:
        model = PaymentReconciliationConfig
        fields = ("automatic", "frequency", "first_time", "second_time", "lookback_days", "cutoff_day", "retry_minutes",
                  "last_auto_attempt", "last_auto_success")
        read_only_fields = ("last_auto_attempt", "last_auto_success")

    def validate(self, attrs):
        config = self.instance
        if attrs.get("frequency", config.frequency) == 2:
            if attrs.get("second_time", config.second_time) <= attrs.get("first_time", config.first_time):
                raise ValidationError({"detail": "Die zweite Abrufzeit muss nach der ersten liegen."})
        if attrs.get("automatic", config.automatic) and not (config.paypal_client_id and config.paypal_secret and config.import_from):
            raise ValidationError({"detail": "Bitte zuerst PayPal-Zugangsdaten und Abrufbeginn speichern."})
        return attrs


class ReconciliationRulesView(ReconciliationView):
    def get(self, request):
        return Response(RulesSerializer(self.config(request)).data)

    def put(self, request):
        config = self.config(request)
        with transaction.atomic():
            config = PaymentReconciliationConfig.objects.select_for_update().get(pk=config.pk)
            serializer = RulesSerializer(config, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
        return Response(serializer.data)

    def post(self, request):
        return Response(status=405)
