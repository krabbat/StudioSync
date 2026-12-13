from datetime import date, timedelta
from decimal import Decimal
import pytest
from django.db import transaction
from rest_framework.exceptions import ValidationError

from apps.core.models import Family, TeachingContract
from apps.lessons.models import Lesson
from apps.billing.models import TravelTerms, TravelJourney, TravelPosting
from apps.billing.family_billing import generate_month
from apps.billing.family_payments import book_allocated_payment
from apps.billing.travel_billing import (
    midnight, sync_journeys, ledger_balance, settle, set_journey, due_settlements,
)


def configure(student):
    TeachingContract.objects.create(
        student=student, contract_start_date=date(2025, 1, 1),
        contract_year_start=date(2025, 1, 1), lesson_minutes=45,
        monthly_amount=Decimal("135.00"), travel_enabled=True,
        travel_rate=Decimal("0.30"), travel_distance_km=Decimal("6.00"),
    )
    TravelTerms.objects.create(student=student, effective_at=midnight(date(2025, 1, 1)),
        enabled=True, rate=Decimal("0.30"), distance_km=Decimal("6.00"))


def visit(studio, student, teacher, day, status="completed", online=False):
    start = midnight(day) + timedelta(hours=10)
    Lesson.objects.bulk_create([Lesson(studio=studio, student=student, teacher=teacher,
        scheduled_start=start, scheduled_end=start + timedelta(minutes=45),
        status=status, lesson_type="private", is_online=online)])


@pytest.mark.django_db
def test_monthly_family_and_january_credit(studio, student, teacher, admin_user):
    family = Family.objects.create(studio=studio, name="Travel test", individual_billing=False)
    student.family = family
    student.save(update_fields=["family"])
    configure(student)
    invoices, skipped = generate_month(studio.pk, date(2025, 1, 1))
    assert not skipped
    invoice = invoices[0]
    assert invoice.family_id == family.pk
    assert invoice.total_amount == Decimal("148.20")
    assert invoice.line_items.get(description="Fahrtkostenpauschale").student_id is None
    assert not generate_month(studio.pk, date(2025, 1, 1))[0]
    visit(studio, student, teacher, date(2025, 1, 15))
    invoices, skipped = generate_month(studio.pk, date(2026, 1, 1))
    assert not skipped
    january = invoices[0]
    assert january.total_amount == Decimal("138.60")
    assert january.line_items.get(description="Fahrtkostenguthaben 2025").unit_price == Decimal("-9.60")
    assert TravelPosting.objects.filter(student=student, kind="annual", year=2025).count() == 1
    with transaction.atomic():
        payment = book_allocated_payment(january, None, "bank_transfer", admin_user, manual_full=True)
    assert payment.amount == Decimal("138.60")
    assert not generate_month(studio.pk, date(2026, 1, 1))[0]


@pytest.mark.django_db
def test_review_and_manual_settlement_are_idempotent(studio, student, teacher):
    configure(student)
    generate_month(studio.pk, date(2025, 1, 1))
    visit(studio, student, teacher, date(2025, 1, 15), status="no_show")
    cutoff = date(2025, 1, 31)
    sync_journeys(studio.pk, cutoff)
    row = TravelJourney.objects.get(student=student)
    assert row.state == "review"
    with pytest.raises(ValidationError):
        settle(student, cutoff, "manual")
    set_journey(student, row.pk, "occurred", "Anfahrt bestätigt")
    sync_journeys(studio.pk, cutoff)
    assert ledger_balance(student, cutoff)["actual"] == Decimal("3.60")
    credit = settle(student, cutoff, "manual")
    assert credit.total_amount == Decimal("-9.60")
    assert settle(student, cutoff, "manual") is None


@pytest.mark.django_db
def test_final_inactive_student_and_historical_tariff(studio, student, teacher):
    configure(student)
    generate_month(studio.pk, date(2025, 1, 1))
    visit(studio, student, teacher, date(2025, 1, 15))
    TravelTerms.objects.create(student=student, effective_at=midnight(date(2025, 2, 1)),
        enabled=True, rate=Decimal("0.40"), distance_km=Decimal("6.00"))
    visit(studio, student, teacher, date(2025, 2, 1))
    visit(studio, student, teacher, date(2025, 1, 20), online=True)
    student.contract_end_date = date(2025, 2, 1)
    student.is_active = False
    student.save(update_fields=["contract_end_date", "is_active"])
    invoices, skipped = due_settlements(studio.pk, date(2025, 2, 2))
    assert not skipped
    assert len(invoices) == 1
    assert invoices[0].total_amount == Decimal("-4.80")
    assert ledger_balance(student, date(2025, 2, 1))["balance"] == Decimal("0.00")
    assert not due_settlements(studio.pk, date(2025, 2, 2))[0]


@pytest.mark.django_db
def test_non_teaching_day_excludes_trip_without_manual_review(studio, student, teacher):
    configure(student)
    cutoff = date(2025, 1, 31)
    visit(studio, student, teacher, date(2025, 1, 15), status="no_show")
    sync_journeys(studio.pk, cutoff)
    assert TravelJourney.objects.get(student=student).state == "review"
    Lesson.objects.filter(studio=studio, student=student).update(cancellation_kind="non_teaching_day")
    sync_journeys(studio.pk, cutoff)
    assert TravelJourney.objects.get(student=student).state == "none"
    assert ledger_balance(student, cutoff)["actual"] == Decimal("0.00")
    assert ledger_balance(student, cutoff)["unresolved"] == 0
