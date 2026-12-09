"""Shared monthly tuition billing. Draft generation never sends mail."""
from calendar import monthrange
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import ValidationError

from apps.core.models import Family, Student, Studio, TeachingGroup
from .models import Invoice, InvoiceLineItem, TuitionMonth
from .invoice_pdf import lesson_subject
from .payment_status import berlin_today
from .travel_billing import add_monthly, settle, sync_journeys


def existing_period(student, start, end):
    """Includes legacy manually created single-student invoices and new allocations."""
    return (TuitionMonth.objects.filter(student=student, month__range=(start, end)).exists()
            or Invoice.objects.filter(student=student, service_month__lte=end, monthly_test=False)
            .exclude(status="cancelled")
            .filter(Q(service_month_end__gte=start) |
                    Q(service_month_end__isnull=True, service_month__gte=start)).exists())


@transaction.atomic
def generate_month(studio_id, month, family_id=None, *, monthly_test=False, group_id=None, due_date=None):
    """Serialize with manual creation; one charge per student and month.

    Contract starts during the month are flagged for manual review, not prorated
    without an agreed rule. Inactive students are never automatically charged.
    """
    if month.day != 1:
        raise ValidationError({"code": "invalid_month"})
    studio = Studio.objects.select_for_update().get(pk=studio_id)
    families = {f.pk: f for f in Family.objects.filter(studio=studio, archived_at__isnull=True)}
    if family_id is not None and family_id not in families:
        raise ValidationError({"code": "invalid_family"})
    students = Student.objects.filter(studio=studio, is_active=True, user__role="student",
                                       teaching_contract__isnull=False).exclude(block_billing__enabled=True)
    if family_id is not None and group_id is not None:
        raise ValidationError({"detail": "Bitte Familie oder Gruppe auswählen."})
    if family_id is not None:
        students = students.filter(family_id=family_id)
    if group_id is not None:
        group = TeachingGroup.objects.filter(pk=group_id, studio=studio, archived_at__isnull=True).first()
        if group is None:
            raise ValidationError({"detail": "Unterrichtsgruppe nicht gefunden."})
        member_ids = group.members.filter(studio=studio, is_active=True).values_list("pk", flat=True)
        collective_ids = group.members.filter(studio=studio, is_active=True,
            family__in=[f.pk for f in families.values() if not f.individual_billing]).values_list("family_id", flat=True)
        students = students.filter(Q(pk__in=member_ids) | Q(family_id__in=collective_ids))
    students = list(students.select_related("user", "teaching_contract").order_by("pk"))
    end = month.replace(day=monthrange(month.year, month.month)[1])
    skipped = []
    groups = {}
    for student in students:
        contract = student.teaching_contract
        if contract.contract_start_date > end or (student.contract_end_date and student.contract_end_date < month):
            continue
        if existing_period(student, month, month):
            skipped.append({"student": str(student.pk), "code": "already_billed"})
            continue
        if contract.contract_start_date > month:
            skipped.append({"student": str(student.pk), "code": "partial_start"})
            continue
        family = families.get(student.family_id)
        key = ("family", family.pk) if family and not family.individual_billing else ("student", student.pk)
        groups.setdefault(key, []).append(student)
    created = []
    if not monthly_test and month.month == 1 and month <= berlin_today():
        sync_journeys(studio.pk, month - timedelta(days=1))
    for (kind, key), members in groups.items():
        family = families[key] if kind == "family" else None
        today = berlin_today()
        invoice = Invoice.objects.create(studio=studio, family=family, monthly_test=monthly_test,
            student=None if family else members[0], service_month=month,
            issue_date=today, due_date=due_date or today+timedelta(days=7), status="draft")
        for student in members:
            name = student.user.get_full_name()
            item = InvoiceLineItem.objects.create(invoice=invoice, student=student,
                student_name_snapshot=name, description=f"{lesson_subject(student)} – {name}",
                quantity=Decimal("1"), unit_price=student.teaching_contract.monthly_amount)
            if not monthly_test:
                TuitionMonth.objects.create(student=student, month=month, invoice=invoice, line_item=item)
            # Do not silently charge one payer twice at a shared address.
            try:
                with transaction.atomic():
                    add_monthly(invoice, student, month, test=monthly_test)
            except ValidationError as exc:
                # The tuition allocation is independent; keep travel pending
                # rather than silently creating a duplicate journey charge.
                skipped.append({"student": str(student.pk), "code": str(exc.detail.get("code", "travel_review"))
                    if isinstance(exc.detail, dict) else "travel_review"})
            if not monthly_test and month.month == 1 and month <= berlin_today():
                try:
                    with transaction.atomic():
                        settle(student, month - timedelta(days=1), "annual", invoice)
                except ValidationError as exc:
                    skipped.append({"student": str(student.pk), "code": str(exc.detail.get("code", "travel_review"))
                        if isinstance(exc.detail, dict) else "travel_review"})
        invoice.calculate_totals()
        # Line items and student/month allocations are frozen; recipient details freeze at issue.
        created.append(invoice)
    return created, skipped
