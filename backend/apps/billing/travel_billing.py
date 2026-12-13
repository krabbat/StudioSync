"""Calendar-year travel ledger, shared by monthly, final and manual billing.

All writes are serialized by the existing Studio row lock. Tuition and
travel have separate allocations; a trip never follows from tuition credit.
"""
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.models import Student, Studio, TeachingContract
from apps.lessons.models import Lesson
from apps.students.travel_contract import ANNUAL_QUOTA, round_money
from .models import Invoice, InvoiceLineItem, TravelTerms, TravelJourney, TravelPosting
from .payment_status import berlin_today

BERLIN = ZoneInfo("Europe/Berlin")
ZERO = Decimal("0.00")


def midnight(day):
    return datetime.combine(day, time.min, tzinfo=BERLIN)


def trip_cost(terms):
    return round_money(terms.rate * terms.distance_km * 2)


def monthly_amount(terms):
    return round_money(trip_cost(terms) * ANNUAL_QUOTA / 12)


def record_terms(contract):
    """Call under the studio lock; the previous tariff remains intact."""
    first = max(contract.contract_start_date, date(contract.contract_year_start.year, 1, 1))
    effective_at = max(timezone.now(), midnight(first))
    latest = TravelTerms.objects.filter(student=contract.student).order_by("-effective_at", "-pk").first()
    values = (contract.travel_enabled, contract.travel_rate, contract.travel_distance_km)
    if latest and (latest.enabled, latest.rate, latest.distance_km) == values:
        return
    if not latest and not contract.travel_enabled:
        return
    # If multiple settings are saved before a future first day, supersede
    # using the ordering key, not by altering the earlier row.
    TravelTerms.objects.create(student=contract.student, effective_at=effective_at,
        enabled=values[0], rate=values[1], distance_km=values[2])


def terms_at(student, moment):
    return TravelTerms.objects.filter(student=student, effective_at__lte=moment).order_by("-effective_at", "-pk").first()


def location_key(student):
    parts = [student.address_line1, student.postal_code, student.city]
    return tuple(" ".join(part.casefold().split()) for part in parts) if all(part.strip() for part in parts) else None


def duplicate_payers(student, moment):
    key = location_key(student)
    if not key:
        return False
    # The user selects exactly one payer at a shared teaching address.
    for other in Student.objects.filter(studio_id=student.studio_id).exclude(pk=student.pk):
        if location_key(other) == key:
            tariff = terms_at(other, moment)
            if tariff and tariff.enabled:
                contract = getattr(other, "teaching_contract", None)
                day = timezone.localtime(moment, BERLIN).date()
                if contract and contract.contract_start_date <= day and (
                    other.contract_end_date is None or day <= other.contract_end_date
                ):
                    return True
    return False


def lesson_state(lesson, participants):
    if lesson.is_non_teaching_day or lesson.is_online or lesson.room_id:
        return "none"
    if lesson.status == "completed" or any(p.status == "completed" for p in participants):
        return "occurred"
    if lesson.status == "cancelled" and lesson.cancelled_at and not lesson.actual_start:
        # Only an unambiguously early cancellation is automatic. A late
        # cancellation or tracker absence is NOT proof of a physical trip.
        if timezone.localtime(lesson.cancelled_at, BERLIN).date() < timezone.localtime(lesson.scheduled_start, BERLIN).date():
            return "none"
    return "review"


@transaction.atomic
def sync_journeys(studio_id, through):
    """Derive visits from finalized/past calendar appointments; keep snapshots.

    A shared appointment is counted once for the designated fee payer.
    Ambiguous payer assignments, absences and late cancellations need review.
    """
    Studio.objects.select_for_update().get(pk=studio_id)
    terms = list(TravelTerms.objects.filter(student__studio_id=studio_id).select_related(
        "student", "student__teaching_contract").order_by("effective_at", "pk"))
    if not terms:
        return
    by_student = {}
    for term in terms:
        by_student.setdefault(term.student_id, []).append(term)
    first = min(t.effective_at for t in terms)
    pupils = {p.pk: p for p in Student.objects.filter(studio_id=studio_id)
              .select_related("teaching_contract")}
    addresses = {}
    for pupil in pupils.values():
        key = location_key(pupil)
        if key and pupil.pk in by_student:
            addresses.setdefault(key, set()).add(pupil.pk)
    relevant = {p.pk for p in pupils.values() if p.pk in by_student or location_key(p) in addresses}
    limit = min(timezone.now(), midnight(through + timedelta(days=1)))
    lessons = list(Lesson.objects.filter(studio_id=studio_id, scheduled_start__gte=first,
        scheduled_end__lte=limit, lesson_type__in=["private", "makeup", "group"]
    ).filter(Q(student_id__in=relevant) | Q(participants__student_id__in=relevant)
    ).distinct().prefetch_related("participants").order_by("scheduled_start", "pk"))

    def member_ids(lesson):
        result = {p.student_id for p in lesson.participants.all()}
        if lesson.student_id:
            result.add(lesson.student_id)
        return result

    def valid_term(student_id, lesson):
        chosen = next((t for t in reversed(by_student.get(student_id, []))
                       if t.effective_at <= lesson.scheduled_start), None)
        if not chosen or not chosen.enabled:
            return None
        pupil = pupils[student_id]
        contract = getattr(pupil, "teaching_contract", None)
        day = timezone.localtime(lesson.scheduled_start, BERLIN).date()
        if contract and contract.contract_start_date <= day and (
            pupil.contract_end_date is None or day <= pupil.contract_end_date
        ):
            return chosen
        return None

    def adjacent(a, b):
        # Only overlapping or exactly adjacent appointments are a safely
        # inferred common visit. A separate appointment needs confirmation.
        if a.teacher_id != b.teacher_id or (
            a.location and b.location and a.location.casefold().strip() != b.location.casefold().strip()
        ):
            return False
        return a.scheduled_start <= b.scheduled_end and b.scheduled_start <= a.scheduled_end

    visits = {}
    for lesson in lessons:
        visits.setdefault((lesson.teacher_id, timezone.localtime(lesson.scheduled_start, BERLIN).date()), []).append(lesson)
    for lesson in lessons:
        day = timezone.localtime(lesson.scheduled_start, BERLIN).date()
        same_day = visits[(lesson.teacher_id, day)]
        index = same_day.index(lesson)
        participants = list(lesson.participants.all())
        direct = member_ids(lesson)
        possible = set(direct)
        for pupil_id in direct:
            pupil = pupils.get(pupil_id)
            if pupil:
                possible.update(addresses.get(location_key(pupil), set()))
        candidates = [term for student_id in possible if (term := valid_term(student_id, lesson))]
        for tariff in candidates:
            state = lesson_state(lesson, participants)
            # If a second pupil at the same address had a separate lesson,
            # the designated payer still gets a review when no continuous
            # visit can be proved. Never silently bill the other pupil.
            if tariff.student_id not in direct:
                if state == "none":
                    continue
                covered = any(tariff.student_id in member_ids(other)
                    and lesson_state(other, list(other.participants.all())) == "occurred"
                    and adjacent(lesson, other) for other in same_day if other.pk != lesson.pk)
                state = "none" if covered else "review"
            elif state == "occurred":
                earlier = any(tariff.student_id in member_ids(other)
                    and lesson_state(other, list(other.participants.all())) == "occurred"
                    and adjacent(lesson, other) for other in same_day[:index])
                if earlier:
                    state = "none"
            if state != "none" and len(candidates) > 1:
                state = "review"
            existing, created = TravelJourney.objects.get_or_create(
                student=tariff.student, source_key=str(lesson.pk),
                defaults={"lesson": lesson, "day": day, "rate": tariff.rate,
                          "distance_km": tariff.distance_km, "amount": trip_cost(tariff),
                          "state": state},
            )
            if not created and not existing.manual:
                state = "review" if existing.day != day else state
                if existing.state != state:
                    existing.state = state
                    existing.save(update_fields=["state", "updated_at"])


def ledger_balance(student, through):
    first = date(through.year, 1, 1)
    trips = TravelJourney.objects.filter(student=student, day__range=(first, through))
    postings = TravelPosting.objects.filter(student=student, year=through.year, through__lte=through)
    # Test invoices never have travel postings. A cancelled posting is not a
    # billed amount (issued ledger invoices otherwise cannot be altered).
    postings = postings.exclude(invoice__status="cancelled")
    actual = trips.filter(state="occurred").aggregate(total=Sum("amount"))["total"] or ZERO
    billed = postings.filter(kind="monthly").aggregate(total=Sum("amount"))["total"] or ZERO
    settled = postings.exclude(kind="monthly").aggregate(total=Sum("amount"))["total"] or ZERO
    return {"actual": actual, "billed": billed, "settled": settled,
            "balance": actual - billed - settled, "unresolved": trips.filter(state="review").count()}


def _line(invoice, description, amount):
    # The payer is kept in the ledger, not exposed as a personal line item.
    return InvoiceLineItem.objects.create(invoice=invoice, description=description,
        quantity=Decimal("1"), unit_price=amount)


def add_monthly(invoice, student, month, *, test=False):
    terms = terms_at(student, midnight(month))
    if not terms or not terms.enabled:
        return
    if not test and TravelPosting.objects.filter(student=student, kind="monthly", through=month).exists():
        return
    if not test and closed(student, month.year):
        raise ValidationError({"code": "travel_year_closed", "detail": "Fahrtkostenjahr bereits abgeschlossen."})
    if duplicate_payers(student, midnight(month)):
        raise ValidationError({"code": "duplicate_travel_payer", "detail": "Mehrere Fahrtkostenverträge am gemeinsamen Unterrichtsort."})
    amount = monthly_amount(terms)
    if amount <= ZERO:
        return
    line = _line(invoice, "Fahrtkostenpauschale", amount)
    if not test:
        TravelPosting.objects.create(student=student, year=month.year, through=month,
            kind="monthly", amount=amount, invoice=invoice, line_item=line)


def closed(student, year):
    return TravelPosting.objects.filter(student=student, year=year, kind__in=["annual", "final"]).exclude(invoice__status="cancelled").exists()


def has_activity(student, year):
    return (TravelJourney.objects.filter(student=student, day__year=year).exists()
            or TravelPosting.objects.filter(student=student, year=year).exists())


def has_tariff_year(student, year):
    start = midnight(date(year, 1, 1))
    first = terms_at(student, start)
    return bool(first and first.enabled) or TravelTerms.objects.filter(
        student=student, enabled=True, effective_at__gt=start,
        effective_at__lt=midnight(date(year + 1, 1, 1))
    ).exists()


def recipient_invoice(student, due_date=None):
    family = student.family
    if family and (family.individual_billing or family.archived_at is not None):
        family = None
    today = berlin_today()
    return Invoice.objects.create(studio=student.studio, family=family,
        student=None if family else student, issue_date=today,
        due_date=due_date or today + timedelta(days=7), status="draft")


def settle(student, through, kind, invoice=None):
    """Under Studio lock, settle only the unpaid difference; no duplicate closure."""
    if kind not in ("manual", "annual", "final"):
        raise ValueError("Invalid settlement kind")
    if kind != "manual" and closed(student, through.year):
        return None
    if kind != "manual" and not (has_activity(student, through.year) or has_tariff_year(student, through.year)):
        return None
    if TravelPosting.objects.filter(student=student, year=through.year, through__gt=through
        ).exclude(kind="monthly").exclude(invoice__status="cancelled").exists():
        raise ValidationError({"code": "travel_cutoff_before_settlement", "detail": "Stichtag liegt vor einem bereits abgerechneten Ausgleich."})
    data = ledger_balance(student, through)
    if data["unresolved"]:
        raise ValidationError({"code": "unresolved_travel", "detail": "Zuerst offene Fahrten klären."})
    amount = data["balance"]
    line = None
    if amount:
        family = student.family
        if family and (family.individual_billing or family.archived_at is not None):
            family = None
        recipient = Q(invoice__family_id=family.pk) if family else Q(invoice__student_id=student.pk, invoice__family__isnull=True)
        if TravelPosting.objects.filter(student=student, year=through.year, through__lte=through,
            invoice__isnull=False).exclude(invoice__status="cancelled").exclude(recipient).exists():
            raise ValidationError({"code": "travel_recipient_changed", "detail": "Abrechnungsempfänger hat sich geändert. Fahrtkostenausgleich manuell prüfen."})
        if invoice is None:
            invoice = recipient_invoice(student)
        label = "Fahrtkostennachzahlung" if amount > ZERO else "Fahrtkostenguthaben"
        suffix = str(through.year) if kind == "annual" else f"bis {through:%d.%m.%Y}"
        line = _line(invoice, f"{label} {suffix}", amount)
        invoice.calculate_totals()
    if amount or kind != "manual":
        TravelPosting.objects.create(student=student, year=through.year, through=through,
            kind=kind, amount=amount, invoice=invoice if amount else None, line_item=line)
    return invoice if amount else None


def account_payload(student, through):
    trips = TravelJourney.objects.filter(student=student, day__range=(date(through.year, 1, 1), through)).order_by("-day", "-pk")
    data = ledger_balance(student, through)
    return {
        "through": through.isoformat(), "closed": closed(student, through.year),
        **{key: str(value) if isinstance(value, Decimal) else value for key, value in data.items()},
        "journeys": [{"id": row.pk, "day": row.day.isoformat(), "state": row.state,
                      "amount": str(row.amount), "note": row.note, "manual": row.manual}
                     for row in trips],
        "postings": [{"kind": p.kind, "through": p.through.isoformat(), "amount": str(p.amount),
                      "invoice": str(p.invoice_id) if p.invoice_id else None}
                     for p in TravelPosting.objects.filter(student=student, year=through.year, through__lte=through)
                        .order_by("through", "pk")],
    }


def set_journey(student, row_id, state, note):
    if state not in ("occurred", "none", "review"):
        raise ValidationError({"state": "Ungültiger Fahrtstatus."})
    row = TravelJourney.objects.filter(student=student, pk=row_id).first()
    if not row:
        raise ValidationError({"id": "Fahrt nicht gefunden."})
    if state == "occurred" and row.lesson_id and TravelJourney.objects.filter(
        lesson_id=row.lesson_id, state="occurred"
    ).exclude(pk=row.pk).exists():
        raise ValidationError("Für diesen gemeinsamen Termin ist bereits eine Fahrt erfasst.")
    row.state, row.note, row.manual = state, note, True
    row.save(update_fields=["state", "note", "manual", "updated_at"])


def add_manual_journey(student, day, note, token=None):
    # A manually added trip still uses the tariff valid on that day.
    tariff = terms_at(student, midnight(day + timedelta(days=1)) - timedelta(microseconds=1))
    if not tariff or not tariff.enabled:
        raise ValidationError("Für diesen Tag ist kein Fahrtkostentarif hinterlegt.")
    contract = getattr(student, "teaching_contract", None)
    if not contract or day < contract.contract_start_date or (student.contract_end_date and day > student.contract_end_date):
        raise ValidationError("Fahrt liegt außerhalb der Vertragslaufzeit.")
    row, created = TravelJourney.objects.get_or_create(
        student=student, source_key="manual:" + str(token or uuid4()),
        defaults={"day": day, "rate": tariff.rate, "distance_km": tariff.distance_km,
                  "amount": trip_cost(tariff), "state": "occurred", "manual": True, "note": note},
    )
    if not created and row.day != day:
        raise ValidationError("Fahrt-ID wurde bereits für einen anderen Tag verwendet.")
    return row


@transaction.atomic
def due_settlements(studio_id, today, *, annual_ready=False):
    """Retry unresolved closures after review, including inactive former pupils."""
    Studio.objects.select_for_update().get(pk=studio_id)
    candidates = Student.objects.filter(studio_id=studio_id,
        teaching_contract__isnull=False).filter(
            Q(travel_terms__isnull=False) | Q(travel_postings__isnull=False)
        ).distinct().select_related("family", "teaching_contract").order_by("pk")
    invoices, skipped, pending = [], [], []
    for student in candidates:
        first_term = student.travel_terms.order_by("effective_at", "pk").first()
        if not first_term:
            continue
        first_year = timezone.localtime(first_term.effective_at, BERLIN).year
        end = student.contract_end_date
        expired = end is not None and end < today
        last_year = max(today.year - 1 if annual_ready else first_year - 1,
                        end.year if expired else first_year - 1)
        if expired:
            last_year = min(last_year, end.year)
        for year in range(first_year, last_year + 1):
            through = min(date(year, 12, 31), end) if end else date(year, 12, 31)
            if through >= today or closed(student, year):
                continue
            if not (has_activity(student, year) or has_tariff_year(student, year)):
                continue
            kind = "final" if expired and year == end.year else "annual"
            pending.append((student, through, kind))
    if not pending:
        return invoices, skipped
    sync_journeys(studio_id, today - timedelta(days=1))
    for student, through, kind in pending:
        end = student.contract_end_date
        if kind == "final" and TravelPosting.objects.filter(
            student=student, kind="monthly", through__gt=end
        ).exclude(invoice__status="cancelled").exists():
            skipped.append({"student": str(student.pk), "code": "travel_future_prepayment"})
            continue
        try:
            with transaction.atomic():
                invoice = settle(student, through, kind)
                if invoice is not None:
                    invoices.append(invoice)
        except ValidationError as exc:
            skipped.append({"student": str(student.pk), "code": str(exc.detail.get("code", "travel_review"))
                if isinstance(exc.detail, dict) else "travel_review"})
    return invoices, skipped
