"""Allocate tuition payments only to explicitly selected invoice lines."""
from decimal import Decimal, InvalidOperation
from django.db.models import Sum
from rest_framework.exceptions import ValidationError
from .models import Payment, PaymentAllocation
from .payment_status import berlin_today, MANUAL_PAYMENT_NOTE

ZERO = Decimal("0.00")


def line_paid(line):
    return line.payment_allocations.filter(payment__status="completed").aggregate(
        total=Sum("amount"))["total"] or ZERO


def line_balances(invoice):
    """Credits reduce line dues, not the amount of cash received.

    First apply a group-level travel credit to group-level positive charges;
    any remaining credit reduces positive tuition lines in stable order.
    """
    lines = list(invoice.line_items.order_by("created_at", "pk"))
    credits = -sum((min(ZERO, line.total_price) for line in lines), ZERO)
    credit_by_line = {str(line.pk): ZERO for line in lines}
    for line in sorted(lines, key=lambda row: bool(row.student_id)):
        applied = min(credits, max(ZERO, line.total_price))
        credit_by_line[str(line.pk)] = applied
        credits -= applied
    paid = {str(line.pk): line_paid(line) for line in lines}
    return {str(line.pk): {
        "paid": paid[str(line.pk)],
        "credit": credit_by_line[str(line.pk)],
        "remaining": max(ZERO, line.total_price - credit_by_line[str(line.pk)] - paid[str(line.pk)]),
    } for line in lines}


def line_remaining(line):
    return line_balances(line.invoice)[str(line.pk)]["remaining"]


def book_allocated_payment(invoice, raw_allocations, method, actor, manual_full=False, *, notes=MANUAL_PAYMENT_NOTE, transaction_id='', processed_at=None):
    """Call inside transaction with invoice row locked."""
    if invoice.status == "cancelled" or not (invoice.monthly_test or invoice.tuition_months.exists()):
        raise ValidationError({"code": "invalid_invoice"})
    if method not in {"bank_transfer", "paypal", "cash"}:
        raise ValidationError({"code": "invalid_method"})
    lines = {str(line.pk): line for line in invoice.line_items.all()}
    balances = line_balances(invoice)
    paid_by_line = {key: value["paid"] for key, value in balances.items()}
    if sum(paid_by_line.values(), ZERO) != invoice.amount_paid:
        raise ValidationError({"code": "unallocated_payment"})
    if manual_full:
        amounts = {key: value["remaining"] for key, value in balances.items() if value["remaining"] > ZERO}
    else:
        if not isinstance(raw_allocations, dict) or not raw_allocations or set(raw_allocations)-set(lines):
            raise ValidationError({"code": "invalid_allocation"})
        amounts = {}
        for key, value in raw_allocations.items():
            try:
                amount = Decimal(str(value))
                if not amount.is_finite() or amount <= 0 or amount != amount.quantize(Decimal("0.01")):
                    raise ValueError()
            except (InvalidOperation, ValueError, TypeError):
                raise ValidationError({"code": "invalid_amount"})
            if amount > balances[key]["remaining"]:
                raise ValidationError({"code": "amount_exceeds_line"})
            amounts[key] = amount
    total = sum(amounts.values(), ZERO)
    if total <= 0 or invoice.amount_paid+total > invoice.total_amount:
        raise ValidationError({"code": "invalid_amount"})
    payment = Payment.objects.create(invoice=invoice, amount=total, payment_method=method,
        status="completed", processed_by=actor, notes=notes, transaction_id=transaction_id,
        **({"processed_at": processed_at} if processed_at else {}))
    PaymentAllocation.objects.bulk_create([PaymentAllocation(payment=payment,line_item=lines[key],amount=amount)
                                            for key,amount in amounts.items()])
    invoice.amount_paid += total
    invoice.status = "paid" if invoice.amount_paid == invoice.total_amount else "partial"
    from zoneinfo import ZoneInfo
    invoice.paid_date = (processed_at.astimezone(ZoneInfo("Europe/Berlin")).date() if processed_at else berlin_today()) if invoice.status == "paid" else None
    invoice.save(update_fields=["amount_paid", "status", "paid_date", "updated_at"])
    return payment
