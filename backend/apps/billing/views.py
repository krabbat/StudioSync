from django.db.models import Q
from django.db import transaction
from decimal import Decimal
from django.db.models import Sum
from django.http import HttpResponse
from django.utils import timezone
from zoneinfo import ZoneInfo
from uuid import UUID
import logging

LOG = logging.getLogger(__name__)

from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.core.tenancy import studio_for_request, studios_for_request
from apps.core.permissions import StaffWritePermission

from .models import Invoice, Payment, Subscription, SubscriptionPlan
from .family_billing import existing_period, generate_month
from .family_payments import book_allocated_payment
from .payment_status import MANUAL_PAYMENT_NOTE, berlin_today, open_amount
from .invoice_delivery import InvoiceDeliveryError, send_invoice, invoice_pdf_bytes
from .serializers import InvoiceSerializer, SubscriptionPlanSerializer, SubscriptionSerializer


def visible_invoices(user):
    """Invoices the user is allowed to see. No cross-studio fallback."""
    from apps.core.tenancy import studios_for_user

    studios = studios_for_user(user)
    if getattr(user, "role", None) == "admin":
        return Invoice.objects.filter(studio__in=studios)
    if getattr(user, "role", None) == "teacher" and hasattr(user, "teacher_profile"):
        return Invoice.objects.filter(studio=user.teacher_profile.studio).exclude(block_bill__test_only=True).filter(monthly_test=False)
    if hasattr(user, "student_profile"):
        student = user.student_profile
        return Invoice.objects.filter(student=student, studio=student.studio, family__isnull=True, band__isnull=True).exclude(block_bill__test_only=True).filter(monthly_test=False).distinct()
    # Guardians and collective invoices are handled through the family portal,
    # which checks the explicit grant and every pupil on a collective PDF.
    return Invoice.objects.none()


def payable_invoices(user):
    """Invoices this user is allowed to pay. Teachers are read-only."""
    if getattr(user, "role", None) == "teacher":
        return Invoice.objects.none()
    return visible_invoices(user).exclude(block_bill__test_only=True).filter(monthly_test=False)


class InvoiceViewSet(viewsets.ModelViewSet):
    """
    API endpoint for managing invoices
    """

    serializer_class = InvoiceSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = visible_invoices(self.request.user)
        student_id = self.request.query_params.get("student")
        if student_id:
            try:
                UUID(student_id)
            except (TypeError, ValueError):
                raise ValidationError({"student": "Ungültige Schüler-ID."})
            queryset = queryset.filter(Q(student_id=student_id) | Q(tuition_months__student_id=student_id) |
                                       Q(monthly_test=True, line_items__student_id=student_id)).distinct()
        family_id = self.request.query_params.get("family")
        if family_id:
            if self.request.user.role != "admin":
                raise PermissionDenied()
            from apps.core.models import Family
            family = Family.objects.filter(pk=family_id, studio__in=studios_for_request(self.request)).first()
            if not family:
                raise ValidationError({"code": "invalid_family"})
            queryset = queryset.filter(Q(family=family) | Q(student__family=family)).distinct()
        return queryset.defer("pdf_document")

    def create(self, request, *args, **kwargs):
        """Issue a draft; send only through the real mailer and report the outcome."""
        if request.user.role != "admin":
            raise PermissionDenied("Nur Administratoren dürfen Rechnungen erstellen.")
        studio = studio_for_request(request)
        if studio is None:
            raise ValidationError("Kein zugeordnetes Studio vorhanden.")
        from apps.core.models import Student
        student_id = request.data.get("student")
        if not Student.objects.filter(pk=student_id, studio=studio).exists():
            raise ValidationError({"student": "Schüler gehört nicht zu diesem Studio."})
        if request.data.get("band"):
            raise ValidationError({"band": "MUSart-Rechnungen werden einzelnen Schülern zugeordnet."})

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            from apps.core.models import Studio
            Studio.objects.select_for_update().get(pk=studio.pk)
            student = Student.objects.select_related("family").get(pk=student_id, studio=studio)
            start = serializer.validated_data.get("service_month")
            end = serializer.validated_data.get("service_month_end") or start
            if start and getattr(getattr(student, "block_billing", None), "enabled", False):
                raise ValidationError({"code": "block_billing_required"})
            if start and student.family_id and not student.family.individual_billing:
                raise ValidationError({"code": "family_billing_required"})
            if start and existing_period(student, start, end):
                raise ValidationError({"code": "already_billed"})
            invoice = serializer.save(
                studio=studio,
                status="draft",
                issue_date=timezone.localdate(timezone=ZoneInfo("Europe/Berlin")),
            )
            if start:
                from datetime import date, timedelta
                from .travel_billing import add_monthly, settle, sync_journeys
                contract = getattr(student, "teaching_contract", None)
                current = start
                while contract and current <= end:
                    if contract.contract_start_date <= current and (
                        student.contract_end_date is None or student.contract_end_date >= current
                    ):
                        add_monthly(invoice, student, current)
                        if current.month == 1 and current <= berlin_today():
                            sync_journeys(studio.pk, current - timedelta(days=1))
                            settle(student, current - timedelta(days=1), "annual", invoice)
                    current = date(current.year + (current.month == 12), current.month % 12 + 1, 1)
                invoice.calculate_totals()

        error_message = ""
        if request.data.get("send_now") is True:
            try:
                send_invoice(invoice.pk)
            except InvoiceDeliveryError as exc:
                error_message = str(exc)

        invoice.refresh_from_db()
        data = self.get_serializer(invoice).data
        data["email_error"] = error_message
        return Response(data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["get", "put"], url_path="automation")
    def automation(self, request):
        if request.user.role != "admin":
            raise PermissionDenied()
        studio = studio_for_request(request)
        if studio is None:
            raise ValidationError({"detail": "Kein zugeordnetes Studio vorhanden."})
        from .automation import settings_payload, save_settings
        if request.method == "PUT":
            return Response(save_settings(studio, request.data))
        return Response(settings_payload(studio))

    @action(detail=False, methods=["get"], url_path="billing-targets")
    def billing_targets(self, request):
        if request.user.role != "admin":
            raise PermissionDenied()
        studio = studio_for_request(request)
        if studio is None:
            raise ValidationError({"detail": "Kein zugeordnetes Studio vorhanden."})
        from apps.core.models import Family, TeachingGroup, Student
        students = Student.objects.filter(studio=studio, is_active=True, user__role="student",
            teaching_contract__isnull=False).exclude(block_billing__enabled=True).select_related("user", "family", "teaching_contract")
        families = list(Family.objects.filter(studio=studio, archived_at__isnull=True))
        collective = {family.pk for family in families if not family.individual_billing}
        def member(s):
            return {"id": str(s.pk), "name": s.user.get_full_name(),
                "monthly_amount": str(s.teaching_contract.monthly_amount),
                "family": str(s.family) if s.family_id in collective else ""}
        rows = list(students)
        return Response({
            "families": [{"id": str(f.pk), "name": str(f), "individual": f.individual_billing,
                "members": [member(s) for s in rows if s.family_id == f.pk]} for f in families],
            "groups": [{"id": str(g.pk), "name": g.name, "members": [
                member(s) for s in rows if s.pk in ids or s.family_id in linked
            ]} for g in TeachingGroup.objects.filter(studio=studio, archived_at__isnull=True)
                for ids in [set(g.members.filter(studio=studio, is_active=True).values_list("pk", flat=True))]
                for linked in [set(g.members.filter(pk__in=ids, family_id__in=collective).values_list("family_id", flat=True))]]
        })

    @action(detail=False, methods=["post"], url_path="generate-month")
    def generate_monthly(self, request):
        if request.user.role != "admin":
            raise PermissionDenied()
        studio = studio_for_request(request)
        if studio is None:
            raise ValidationError({"code": "invalid_studio"})
        from datetime import date
        try:
            month = date.fromisoformat(request.data.get("month", ""))
            end = date.fromisoformat(request.data["month_end"]) if request.data.get("month_end") else month
            family_id = UUID(str(request.data["family"])) if request.data.get("family") else None
            group_id = UUID(str(request.data["group"])) if request.data.get("group") else None
            due_date = date.fromisoformat(request.data["due_date"]) if request.data.get("due_date") else None
            if month.day != 1 or end.day != 1 or end < month or (end.year-month.year)*12+end.month-month.month >= 24:
                raise ValueError
            if family_id and group_id:
                raise ValueError
        except (ValueError, TypeError):
            raise ValidationError({"detail": "Ungültiger Zeitraum oder Rechnungsempfänger (maximal 24 Monate)."})
        invoices, skipped = [], []
        with transaction.atomic():
            current = month
            while current <= end:
                created, excluded = generate_month(studio.pk, current, family_id, group_id=group_id, due_date=due_date)
                invoices.extend(created)
                skipped.extend({**row, "month": current.isoformat()} for row in excluded)
                current = date(current.year + (current.month == 12), current.month % 12 + 1, 1)
                if current > end:
                    break
        # Generate and commit all allocations first. Only then send the newly
        # created invoices, never existing invoices from an earlier run.
        errors = {}
        if request.data.get("send_now") is True:
            for invoice in invoices:
                try:
                    send_invoice(invoice.pk)
                except InvoiceDeliveryError as exc:
                    errors[str(invoice.pk)] = str(exc)
                except Exception:
                    LOG.exception("Manual monthly invoice dispatch failed for %s", invoice.pk)
                    errors[str(invoice.pk)] = "Versandstatus unklar; bitte manuell prüfen."
                invoice.refresh_from_db()
        data = self.get_serializer(invoices, many=True).data
        for row in data:
            row["email_error"] = errors.get(str(row["id"]), "")
        return Response({"invoices": data, "skipped": skipped})

    @action(detail=True, methods=["get"], url_path="pdf")
    def pdf(self, request, pk=None):
        """Serve archive/preview via authorized API, never via public media files."""
        invoice = self.get_object()
        if not invoice.student and not invoice.family_id:
            raise ValidationError({"detail": "Für diese Rechnung ist keine Schüler-PDF-Vorlage vorhanden."})
        pdf_data = invoice_pdf_bytes(invoice)
        response = HttpResponse(pdf_data, content_type="application/pdf")
        response["Content-Disposition"] = (
            f'attachment; filename="MUSart-Rechnung-{invoice.invoice_number}.pdf"'
        )
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=True, methods=["post"], url_path="send")
    def send(self, request, pk=None):
        """Explicit admin action: send again, including already issued invoices."""
        if request.user.role != "admin":
            raise PermissionDenied("Nur Administratoren dürfen Rechnungen versenden.")
        invoice = self.get_object()
        try:
            delivered = send_invoice(invoice.pk, resend=True)
        except InvoiceDeliveryError as exc:
            return Response(
                {"detail": str(exc), "email_sent": False},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({
            "detail": "Rechnung erneut per E-Mail verschickt." if invoice.sent_at else "Rechnung per E-Mail verschickt.",
            "email_sent": True,
            "already_sent": bool(invoice.sent_at),
        })

    @action(detail=True, methods=["post"], url_path="book-payment")
    def book_payment(self, request, pk=None):
        if request.user.role != "admin":
            raise PermissionDenied()
        invoice = self.get_object()
        with transaction.atomic():
            invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
            book_allocated_payment(invoice, request.data.get("allocations"),
                                   request.data.get("payment_method"), request.user)
        return Response(self.get_serializer(invoice).data)

    @action(detail=True, methods=["post"], url_path="mark-paid")
    def mark_paid(self, request, pk=None):
        """Manually book payment for the remaining invoice amount."""
        if request.user.role != "admin":
            raise PermissionDenied("Nur Administratoren dürfen Zahlungen verbuchen.")
        invoice = self.get_object()
        with transaction.atomic():
            invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
            if invoice.status == "cancelled":
                raise ValidationError({"detail": "Stornierte Rechnungen können nicht bezahlt werden."})
            if invoice.total_amount <= 0 and invoice.travel_postings.exists():
                raise ValidationError({"detail": "Ein Fahrtkostenguthaben ist keine erhaltene Zahlung."})
            remaining = open_amount(invoice)
            if remaining > 0:
                profile = getattr(invoice.student, "billing_profile", None) if invoice.student else None
                method = "cash" if hasattr(invoice, "block_bill") else invoice.family.payment_method if invoice.family_id else (profile.payment_method if profile else "bank_transfer")
                if invoice.monthly_test or invoice.tuition_months.exists():
                    book_allocated_payment(invoice, None, method, request.user, manual_full=True)
                    return Response(self.get_serializer(invoice).data)
                Payment.objects.create(
                    invoice=invoice,
                    amount=remaining,
                    payment_method=method,
                    status="completed",
                    notes=MANUAL_PAYMENT_NOTE,
                    processed_by=request.user,
                )
            invoice.amount_paid = invoice.total_amount
            invoice.paid_date = berlin_today()
            invoice.status = "paid"
            invoice.save(update_fields=["amount_paid", "paid_date", "status", "updated_at"])
        return Response(self.get_serializer(invoice).data)

    @action(detail=True, methods=["post"], url_path="mark-pending")
    def mark_pending(self, request, pk=None):
        """Reverse manually booked payments, preserving independent transactions."""
        if request.user.role != "admin":
            raise PermissionDenied("Nur Administratoren dürfen Zahlungen zurücknehmen.")
        invoice = self.get_object()
        with transaction.atomic():
            invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
            manual = invoice.payments.filter(status="completed", notes=MANUAL_PAYMENT_NOTE)
            manually_paid = manual.aggregate(total=Sum("amount"))["total"] or Decimal("0")
            if not manually_paid:
                raise ValidationError({
                    "detail": "Keine manuell verbuchte Zahlung zum Zurücknehmen vorhanden."
                })
            manual.delete()
            invoice.amount_paid = max(Decimal("0"), invoice.amount_paid - manually_paid)
            invoice.paid_date = None
            invoice.status = ("partial" if invoice.amount_paid > 0 else
                              "sent" if invoice.sent_at else "draft")
            invoice.save(update_fields=["amount_paid", "paid_date", "status", "updated_at"])
        return Response(self.get_serializer(invoice).data)

    def update(self, request, *args, **kwargs):
        if request.user.role != "admin":
            return Response(
                {"detail": "Only admins can update invoices."}, status=status.HTTP_403_FORBIDDEN
            )
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        if request.user.role != "admin":
            return Response(
                {"detail": "Only admins can update invoices."}, status=status.HTTP_403_FORBIDDEN
            )
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        if request.user.role != "admin":
            return Response(
                {"detail": "Only admins can delete invoices."}, status=status.HTTP_403_FORBIDDEN
            )
        invoice = self.get_object()
        with transaction.atomic():
            from apps.core.models import Studio
            Studio.objects.select_for_update().get(pk=invoice.studio_id)
            invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
            if invoice.travel_postings.exists():
                if invoice.sent_at or invoice.payments.exists() or invoice.amount_paid or invoice.status in ("paid", "partial"):
                    raise ValidationError({"detail": "Bereits ausgegebene Fahrtkostenabrechnungen sind geschützt."})
                invoice.travel_postings.all().delete()
            if invoice.payments.filter(Q(incoming_transaction__isnull=False) | Q(incoming_part__isnull=False)).exists():
                raise ValidationError({"detail": "Rechnung mit abgeglichenem Zahlungseingang kann nicht gelöscht werden."})
            if invoice.monthly_test:
                invoice.payments.all().delete()
                invoice.delete()
                return Response(status=204)
            if hasattr(invoice, "block_bill"):
                raise ValidationError({"detail": "Blockrechnungen sind mit den Unterrichtseinheiten verknüpft und dürfen nicht gelöscht werden."})
            if invoice.tuition_months.exists():
                # Unpaid monthly invoices may be removed even after dispatch,
                # as with manual single-student invoices. Never erase payments.
                if (invoice.payments.exists() or invoice.amount_paid
                        or invoice.status in ("paid", "partial")
                        or invoice.line_items.filter(payment_allocations__isnull=False).exists()):
                    raise ValidationError({"code": "tuition_invoice_protected",
                        "detail": "Rechnung mit verbuchten Zahlungen kann nicht gelöscht werden."})
                invoice.tuition_months.all().delete()
                invoice.delete()
                return Response(status=204)
        return super().destroy(request, *args, **kwargs)

class SubscriptionPlanViewSet(viewsets.ModelViewSet):
    serializer_class = SubscriptionPlanSerializer
    permission_classes = [StaffWritePermission]

    def get_queryset(self):
        user = self.request.user
        studios = studios_for_request(self.request)
        if user.role == "admin":
            return SubscriptionPlan.objects.filter(studio__in=studios)
        if user.role == "teacher" and hasattr(user, "teacher_profile"):
            return SubscriptionPlan.objects.filter(studio=user.teacher_profile.studio)
        if hasattr(user, "student_profile"):
            return SubscriptionPlan.objects.filter(studio=user.student_profile.studio, is_active=True)
        return SubscriptionPlan.objects.none()

    def perform_create(self, serializer):
        if self.request.user.role != "admin":
            raise permissions.PermissionDenied("Only admins can create subscription plans.")
        studio = studio_for_request(self.request)
        if studio is None:
            raise ValidationError("No studio found to associate with this plan.")
        serializer.save(studio=studio)

    def update(self, request, *args, **kwargs):
        if request.user.role != "admin":
            raise permissions.PermissionDenied("Only admins can update subscription plans.")
        return super().update(request, *args, **kwargs)


class SubscriptionViewSet(viewsets.ModelViewSet):
    serializer_class = SubscriptionSerializer
    permission_classes = [StaffWritePermission]

    def get_queryset(self):
        user = self.request.user
        studios = studios_for_request(self.request)
        if user.role == "admin":
            return Subscription.objects.filter(studio__in=studios)
        if user.role == "teacher" and hasattr(user, "teacher_profile"):
            return Subscription.objects.filter(studio=user.teacher_profile.studio)
        if hasattr(user, "student_profile"):
            return Subscription.objects.filter(student=user.student_profile)
        return Subscription.objects.none()

    def perform_create(self, serializer):
        user = self.request.user
        if user.role not in ["admin", "student"]:
            raise permissions.PermissionDenied("Only admins or students can create subscriptions.")

        if user.role == "admin":
            studio = studio_for_request(self.request)
        else:
            student = getattr(user, "student_profile", None)
            studio = getattr(student, "studio", None)
        if studio is None:
            raise ValidationError("No studio found to associate with this subscription.")
        plan = serializer.validated_data.get("plan")
        if plan is not None and plan.studio_id != studio.id:
            raise ValidationError("That plan belongs to a different studio.")
        serializer.save(studio=studio)

