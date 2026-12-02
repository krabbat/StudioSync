"""Admin-only, manual FinTS ingestion and reconciliation."""
from datetime import date, timedelta
import logging
from uuid import uuid4

from django.db import transaction
from django.utils import timezone
from django_q.tasks import async_task
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.tenancy import studio_for_request
from .fints_import import BANK_CODE, BANK_URL, BankImportError, read_bank
from .models import BankReconciliationConfig, IncomingPayment, PaymentReconciliationConfig
from .reconciliation import BERLIN, ReconciliationView, candidate_for, payload as reconciliation_payload

LOG = logging.getLogger(__name__)
PROVIDER = "bank_transfer"
ACTIVE = ("queued", "running", "approval", "approval_manual")
WORKER_TIMEOUT = 240
STALE_AFTER = timedelta(minutes=5)


def valid_product(value):
    return (len(value or "") == 25 and not value.startswith("ssenc:v1:")
            and all(33 <= ord(c) <= 126 for c in value))


class BankSetupSerializer(serializers.ModelSerializer):
    product_id = serializers.CharField(required=False, allow_blank=True, max_length=25, write_only=True)
    pin = serializers.CharField(required=False, allow_blank=True, max_length=100, trim_whitespace=False, write_only=True)

    class Meta:
        model = BankReconciliationConfig
        fields = ("product_id", "pin", "login_name", "iban", "tan_medium", "import_from")

    def validate_product_id(self, value):
        if value and not valid_product(value):
            raise serializers.ValidationError("Die FinTS-Produktregistrierungsnummer muss genau 25 Stellen haben.")
        return value

    def validate_pin(self, value):
        if value and (value.startswith("ssenc:v1:") or not value.strip() or any(ord(c) < 32 or ord(c) == 127 for c in value)):
            raise serializers.ValidationError("Ungültige Online-Banking-PIN.")
        return value

    def validate_iban(self, value):
        value = "".join(value.split()).upper()
        if not value:
            return value
        if len(value) != 22 or not value.startswith("DE") or not value[2:].isascii() or not value[2:].isdigit():
            raise serializers.ValidationError("Bitte eine gültige deutsche IBAN eingeben.")
        if int(value[4:] + "1314" + value[2:4]) % 97 != 1:
            raise serializers.ValidationError("IBAN-Prüfziffer ist ungültig.")
        if value[4:12] != BANK_CODE:
            raise serializers.ValidationError("IBAN gehört nicht zur Mittelbrandenburgischen Sparkasse.")
        return value

    def validate(self, attrs):
        # Like PayPal, an empty password field preserves the stored secret.
        for key in ("pin", "product_id"):
            if not attrs.get(key):
                attrs.pop(key, None)
        return attrs


def ready(config):
    return bool(valid_product(config.product_id) and config.pin and config.login_name and config.iban and config.import_from)


def expire(config):
    if config.run_state in ACTIVE and (not config.run_started or timezone.now() - config.run_started > STALE_AFTER):
        BankReconciliationConfig.objects.filter(pk=config.pk, run_token=config.run_token, run_state__in=ACTIVE).update(
            run_state="error", error="Abruf wurde nicht abgeschlossen. Bitte bei Bedarf erneut starten.", approval_requested=False)
        config.refresh_from_db()
    return config


def payload(config):
    config = expire(config)
    shared = PaymentReconciliationConfig.objects.get_or_create(studio_id=config.studio_id)[0]
    results = reconciliation_payload(shared, PROVIDER)
    return {**BankSetupSerializer(config).data,
        "product_saved": bool(config.product_id), "product_valid": valid_product(config.product_id),
        "pin_saved": bool(config.pin),
        "bank_name": "Mittelbrandenburgische Sparkasse",
        "bank_code": BANK_CODE, "server_url": BANK_URL,
        "protocol": "FinTS 3.0", "tan_method": "S-pushTAN",
        "connection_available": ready(config), "automatic": False,
        "run_state": config.run_state or "idle", "approval_requested": config.approval_requested,
        "last_success": config.last_success, "error": config.error,
        "rows": results["rows"], "invoices": results["invoices"]}


def finish_import(config_id, token, snapshot):
    """Replace only the bank display, atomically; preserve booked records."""
    with transaction.atomic():
        config = BankReconciliationConfig.objects.select_for_update().get(pk=config_id)
        if config.run_token != token or config.run_state not in ACTIVE:
            return False
        shared = PaymentReconciliationConfig.objects.get_or_create(studio_id=config.studio_id)[0]
        shared = PaymentReconciliationConfig.objects.select_for_update().get(pk=shared.pk)
        rows = IncomingPayment.objects.filter(studio_id=config.studio_id, provider=PROVIDER)
        rows.update(in_current_result=False)
        rows.filter(payment__isnull=True).exclude(state="pending", external_id__in=snapshot).delete()
        for external, defaults in snapshot.items():
            row, created = rows.get_or_create(external_id=external, defaults={
                **defaults, "studio_id": config.studio_id, "provider": PROVIDER})
            if not created:
                row.in_current_result = True
                row.save(update_fields=["in_current_result"])
                if row.state == "pending" and not row.payment_id:
                    for key, value in defaults.items():
                        setattr(row, key, value)
                    row.save(update_fields=list(defaults))
            if row.state == "pending" and not row.payment_id:
                # A changed format/reference must not make a prior bank booking
                # look unambiguously new. Never book automatically.
                similar = rows.filter(received_at__date=row.received_at.date(), amount=row.amount,
                    payer_name=row.payer_name, payment__isnull=False).exclude(pk=row.pk).exists()
                candidate, reason = candidate_for(shared, row)
                row.reason = ("Möglicherweise bereits verbucht – bitte prüfen" if similar else
                    ("Vorschlag: " + candidate.invoice_number) if candidate else reason)[:255]
                row.save(update_fields=["reason"])
        config.run_state = "success"
        config.last_success = timezone.now()
        config.error = ""
        config.approval_requested = False
        config.save(update_fields=["run_state", "last_success", "error", "approval_requested"])
        return True


def run_bank_import(config_id, token, start_iso):
    """Queue entry point: only IDs in the queue, no secrets or bank data.
    The atomic claim also prevents broker redeliveries from trying a PIN again.
    """
    import time
    with transaction.atomic():
        config = BankReconciliationConfig.objects.select_for_update().filter(pk=config_id, run_token=token, run_state="queued").first()
        if config is None:
            return False
        expire(config)
        if config.run_state != "queued":
            return False
        config.run_started = timezone.now()
        config.run_state = "running"
        config.save(update_fields=["run_started", "run_state"])
    job = BankReconciliationConfig.objects.filter(pk=config_id, run_token=token, run_state__in=ACTIVE)

    def update(state):
        if not job.update(run_state=state, approval_requested=False):
            raise BankImportError("Abruf wurde beendet.")

    def active():
        return job.exists()

    def approved():
        return job.filter(approval_requested=True).exists()

    try:
        if not ready(config):
            raise BankImportError("Bitte vollständige Bank-Zugangsdaten speichern.")
        start = date.fromisoformat(start_iso)
        end = timezone.localdate(timezone=BERLIN)
        if start > end:
            raise BankImportError("Bitte ein Abrufdatum bis heute auswählen.")
        snapshot = read_bank(config, start, end, BERLIN, update, active, approved, time.monotonic() + 180)
        return finish_import(config_id, token, snapshot)
    except Exception as exc:
        # Never log the exception message/traceback; library errors may contain
        # wire data, identifiers or credentials.
        LOG.warning("FinTS import failed for configuration %s (%s)", config_id, type(exc).__name__)
        if isinstance(exc, BankImportError):
            message = str(exc)
            # BankImportError contains only fixed messages, validated numeric
            # response codes and class names; no bank text or request payload.
            LOG.warning("FinTS diagnostic: %s", message)
        elif type(exc).__name__ in ("FinTSClientPINError", "FinTSClientError", "FinTSDialogInitError", "FinTSClientTemporaryAuthError"):
            message = "Bank hat den Verbindungsaufbau abgelehnt. Registrierung, Zugang und PIN prüfen; keine wiederholten PIN-Versuche."
        elif type(exc).__name__ in ("FinTSConnectionError", "Timeout", "ConnectTimeout", "ReadTimeout"):
            message = "FinTS-Server nicht erreichbar oder Zeitlimit überschritten."
        else:
            message = "Bankabruf fehlgeschlagen. Vorherige Ergebnisse bleiben erhalten. Serverprotokoll prüfen."
        job.update(run_state="error", error=message[:255], approval_requested=False)
        return False


class BankPostingView(ReconciliationView):
    # Reuse the PayPal manual posting rules, but never its source or scheduler.
    provider = PROVIDER


class BankReconciliationSetupView(APIView):
    permission_classes = [IsAuthenticated]

    def config(self, request):
        studio = studio_for_request(request)
        if request.user.role != "admin" or studio is None:
            raise PermissionDenied()
        return BankReconciliationConfig.objects.get_or_create(studio=studio)[0]

    def locked_config(self, request):
        return expire(BankReconciliationConfig.objects.select_for_update().get(pk=self.config(request).pk))

    def get(self, request):
        return Response(payload(self.config(request)), headers={"Cache-Control": "private, no-store"})

    def put(self, request):
        with transaction.atomic():
            config = self.locked_config(request)
            if config.run_state in ACTIVE:
                raise ValidationError("Während eines Abrufs können die Zugangsdaten nicht geändert werden.")
            serializer = BankSetupSerializer(config, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            changed_account = any(key in serializer.validated_data and serializer.validated_data[key] != getattr(config, key)
                for key in ("iban", "login_name"))
            changed_access = changed_account or any(key in serializer.validated_data for key in ("pin", "product_id", "tan_medium"))
            serializer.save()
            if changed_access:
                config.last_success = None
                config.run_state = ""
                config.error = ""
                config.save(update_fields=["last_success", "run_state", "error"])
            if changed_account:
                IncomingPayment.objects.filter(studio_id=config.studio_id, provider=PROVIDER).update(in_current_result=False)
        return Response(payload(config), headers={"Cache-Control": "private, no-store"})

    def post(self, request):
        action = request.data.get("action")
        if action == "sync":
            with transaction.atomic():
                config = self.locked_config(request)
                if config.run_state in ACTIVE:
                    raise ValidationError("Ein Bankabruf läuft bereits.")
                if not ready(config):
                    raise ValidationError("Bitte zuerst Produktregistrierung, Anmeldename, PIN, IBAN und Abrufbeginn speichern.")
                try:
                    start = date.fromisoformat(request.data.get("from_date") or config.import_from.isoformat())
                    if start > timezone.localdate(timezone=BERLIN):
                        raise ValueError()
                except (ValueError, TypeError):
                    raise ValidationError("Bitte ein Abrufdatum bis heute auswählen.") from None
                token = str(uuid4())
                config.run_token = token
                config.run_started = timezone.now()
                config.run_state = "queued"
                config.approval_requested = False
                config.error = ""
                config.save(update_fields=["run_token", "run_started", "run_state", "approval_requested", "error"])
            try:
                async_task("apps.billing.bank_reconciliation.run_bank_import", config.pk, token, start.isoformat(),
                    q_options={"timeout": WORKER_TIMEOUT, "ack_failure": True, "save": False})
            except Exception:
                BankReconciliationConfig.objects.filter(pk=config.pk, run_token=token, run_state="queued").update(
                    run_state="error", error="Bankabruf konnte nicht gestartet werden.")
            config.refresh_from_db()
        elif action == "confirm_approval":
            with transaction.atomic():
                config = self.locked_config(request)
                if config.run_state != "approval_manual":
                    raise ValidationError("Keine manuelle Freigabebestätigung ausstehend.")
                config.approval_requested = True
                config.save(update_fields=["approval_requested"])
        elif action in ("clear", "assign", "delete", "ignore"):
            with transaction.atomic():
                config = self.locked_config(request)
                if config.run_state in ACTIVE:
                    raise ValidationError("Bitte den laufenden Abruf abwarten.")
                BankPostingView().post(request)
        else:
            raise ValidationError("Ungültige Aktion.")
        return Response(payload(config), headers={"Cache-Control": "private, no-store"})
