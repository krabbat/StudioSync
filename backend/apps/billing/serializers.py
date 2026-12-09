from rest_framework import serializers
from apps.core.international_email import InternationalEmailField

from .models import Invoice, InvoiceLineItem, Payment, PaymentMethod, SubscriptionPlan, Subscription, StudentBillingProfile


class StudentBillingProfileSerializer(serializers.ModelSerializer):
    """Only explicit recipient details, never automatically copies student email."""
    recipient_email = InternationalEmailField(required=False, allow_blank=True)

    class Meta:
        model = StudentBillingProfile
        fields = [
            "payment_method", "recipient_name", "recipient_email",
            "recipient_address_line1", "recipient_postal_code", "recipient_city",
        ]


class InvoiceLineItemSerializer(serializers.ModelSerializer):
    allocated_paid = serializers.SerializerMethodField()
    allocated_credit = serializers.SerializerMethodField()
    payment_remaining = serializers.SerializerMethodField()

    def _line_balance(self, obj):
        from .family_payments import line_balances
        cache = getattr(self, "_line_balance_cache", None)
        if cache is None:
            self._line_balance_cache = cache = {}
        if obj.invoice_id not in cache:
            cache[obj.invoice_id] = line_balances(obj.invoice)
        return cache[obj.invoice_id][str(obj.pk)]

    def get_allocated_credit(self, obj):
        return str(self._line_balance(obj)["credit"])

    def get_payment_remaining(self, obj):
        return str(self._line_balance(obj)["remaining"])

    def get_allocated_paid(self, obj):
        return str(self._line_balance(obj)["paid"])
    class Meta:
        model = InvoiceLineItem
        fields = ["id", "description", "quantity", "unit_price", "total_price", "created_at", "student", "student_name_snapshot", "allocated_paid", "allocated_credit", "payment_remaining"]
        read_only_fields = ["total_price", "created_at", "student", "student_name_snapshot"]


class InvoiceSerializer(serializers.ModelSerializer):
    line_items = InvoiceLineItemSerializer(many=True, required=False)
    balance_due = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    is_overdue = serializers.BooleanField(read_only=True)
    test_only = serializers.SerializerMethodField()
    def get_test_only(self, obj):
        return obj.monthly_test or bool(getattr(getattr(obj, "block_bill", None), "test_only", False))

    pdf_available = serializers.SerializerMethodField()
    email_sent = serializers.SerializerMethodField()
    payment_status = serializers.SerializerMethodField()
    payment_remaining = serializers.SerializerMethodField()
    payment_received = serializers.SerializerMethodField()
    payment_entries = serializers.SerializerMethodField()

    def get_payment_entries(self, obj):
        entries = []
        for payment in obj.payments.filter(status="completed").select_related("incoming_transaction", "incoming_part__incoming").prefetch_related("allocations__line_item").order_by("processed_at", "pk"):
            incoming = getattr(payment, "incoming_transaction", None)
            if incoming is None:
                part = getattr(payment, "incoming_part", None)
                incoming = part.incoming if part else None
            entries.append({
                "id": str(payment.pk), "amount": str(payment.amount),
                "method": payment.payment_method,
                "received_at": incoming.received_at.isoformat() if incoming else None,
                "recorded_at": payment.created_at.isoformat(),
                "allocations": [{"student": str(a.line_item.student_id) if a.line_item.student_id else None,
                                 "amount": str(a.amount)} for a in payment.allocations.all()],
            })
        return entries

    effective_due_date = serializers.SerializerMethodField()

    def get_effective_due_date(self, obj):
        from .payment_status import effective_due_date
        return effective_due_date(obj).isoformat()

    def get_payment_status(self, obj):
        from .payment_status import payment_state
        return payment_state(obj)

    def get_payment_remaining(self, obj):
        from .payment_status import open_amount
        return str(open_amount(obj))

    def get_payment_received(self, obj):
        from .payment_status import paid_amount
        return str(paid_amount(obj))
    recipient = serializers.SerializerMethodField()
    lesson_subject = serializers.SerializerMethodField()

    def get_lesson_subject(self, obj):
        from .invoice_pdf import lesson_subject
        if obj.document_snapshot and obj.document_snapshot.get("lesson_subject"):
            return obj.document_snapshot["lesson_subject"]
        return lesson_subject(obj.student)

    def get_recipient(self, obj):
        """Public invoice addressee, frozen after sending, never student login email."""
        snapshot = obj.document_snapshot
        if snapshot:
            return {
                "name": snapshot.get("recipient_name", ""),
                "street": snapshot.get("recipient_street", ""),
                "postal_code": snapshot.get("recipient_postal_code", ""),
                "city": snapshot.get("recipient_city", ""),
            }
        if obj.family_id:
            f = obj.family
            return {"name": f.billing_recipient_name, "street": f.address_line1, "postal_code": f.postal_code, "city": f.city}
        if not obj.student:
            return {"name": "", "street": "", "postal_code": "", "city": ""}
        profile = getattr(obj.student, "billing_profile", None)
        has_override = profile and (
            profile.recipient_address_line1 or
            profile.recipient_postal_code or profile.recipient_city
        )
        return {
            "name": profile.recipient_name if profile else "",
            "street": profile.recipient_address_line1 if has_override else obj.student.address_line1,
            "postal_code": profile.recipient_postal_code if has_override else obj.student.postal_code,
            "city": profile.recipient_city if has_override else obj.student.city,
        }

    def get_pdf_available(self, obj):
        return bool(obj.pdf_created_at)

    def get_email_sent(self, obj):
        return bool(obj.sent_at)

    # Display fields
    student_name = serializers.SerializerMethodField()
    band_name = serializers.SerializerMethodField()
    stripe_transaction_id = serializers.SerializerMethodField()

    def get_stripe_transaction_id(self, obj):
        payment = obj.payments.filter(status='completed').order_by('-processed_at').first()
        if payment and payment.transaction_id:
            return payment.transaction_id
        return obj.stripe_session_id or None

    def get_student_name(self, obj):
        if obj.family_id:
            return obj.document_snapshot.get("family_name") or str(obj.family)
        if obj.student and obj.student.user:
            return obj.student.user.get_full_name()
        return ""

    def get_band_name(self, obj):
        return obj.band.name if obj.band else ""

    class Meta:
        model = Invoice
        fields = [
            "id",
            "invoice_number",
            "test_only",
            "monthly_test",
            "status",
            "issue_date",
            "due_date",
            "effective_due_date",
            "service_month",
            "service_month_end",
            "subtotal",
            "tax_amount",
            "discount_amount",
            "total_amount",
            "amount_paid",
            "balance_due",
            "is_overdue",
            "pdf_available",
            "email_sent",
            "payment_status",
            "payment_remaining",
            "payment_received",
            "payment_entries",
            "recipient",
            "lesson_subject",
            "sent_at",
            "line_items",
            "created_at",
            "notes",
            "band",
            "student",
            "family",
            "teacher",
            "band_name",
            "student_name",
            "stripe_transaction_id",
        ]
        read_only_fields = [
            "invoice_number",
            "monthly_test",
            "family",
            "subtotal",
            "total_amount",
            "amount_paid",
            "balance_due",
            "is_overdue",
            "created_at",
            "sent_at",
        ]

    def validate(self, attrs):
        if self.instance is None:
            items = attrs.get("line_items") or []
            if not items:
                raise serializers.ValidationError({
                    "line_items": "Mindestens eine Rechnungsposition ist erforderlich."
                })
            for item in items:
                if item["quantity"] <= 0 or item["unit_price"] < 0:
                    raise serializers.ValidationError({
                        "line_items": "Menge muss positiv sein; Preise dürfen nicht negativ sein."
                    })
            if attrs.get("tax_amount", 0):
                raise serializers.ValidationError({
                    "tax_amount": "MUSart-Unterricht ist umsatzsteuerfrei (§ 4 Nr. 21 Buchst. c UStG)."
                })
        start = attrs.get("service_month", getattr(self.instance, "service_month", None))
        end = attrs.get("service_month_end", getattr(self.instance, "service_month_end", None))
        if start and start.day != 1:
            raise serializers.ValidationError({
                "service_month": "Bitte den Monatsersten als Leistungsmonat angeben."
            })
        if end and end.day != 1:
            raise serializers.ValidationError({
                "service_month_end": "Bitte den Monatsersten als Endmonat angeben."
            })
        if end and not start:
            raise serializers.ValidationError({
                "service_month_end": "Für einen Endmonat muss ein Anfangsmonat angegeben sein."
            })
        if start and end and end < start:
            raise serializers.ValidationError({
                "service_month_end": "Der Endmonat darf nicht vor dem Anfangsmonat liegen."
            })
        return attrs

    def create(self, validated_data):
        line_items_data = validated_data.pop("line_items", [])
        invoice = Invoice.objects.create(**validated_data)
        for item_data in line_items_data:
            InvoiceLineItem.objects.create(invoice=invoice, **item_data)
        invoice.calculate_totals()
        return invoice

    def update(self, instance, validated_data):
        if validated_data.get("status") == "sent":
            raise serializers.ValidationError(
                "Status 'versendet' darf nur durch erfolgreichen E-Mail-Versand entstehen."
            )
        if (instance.monthly_test or instance.tuition_months.exists() or instance.travel_postings.exists() or hasattr(instance, "block_bill")) and validated_data:
            raise serializers.ValidationError("Tuition allocations are immutable.")
        if instance.sent_at and set(validated_data) - {"status"}:
            raise serializers.ValidationError(
                "Eine versendete Rechnung darf inhaltlich nicht verändert werden."
            )
        line_items_data = validated_data.pop("line_items", [])
        # Update main fields
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()

        # improving nested update is complex (match IDs etc).
        # For MVP, if line items are provided, replace them? Or just append?
        # Let's assume replacement for now if provided, or append.
        # Actually simpler to just ignore nested update for now unless user asks.
        # But create is strict requirement.

        if line_items_data:
            # Clear old items? Or just add new ones?
            # Safe bet: delete old and re-create if it's a "draft" invoice edit
            if instance.status == "draft":
                instance.line_items.all().delete()
                for item_data in line_items_data:
                    InvoiceLineItem.objects.create(invoice=instance, **item_data)
                instance.calculate_totals()

        return instance


class PaymentSerializer(serializers.ModelSerializer):
    """Serializer for payments"""

    invoice_number = serializers.ReadOnlyField(source="invoice.invoice_number")
    processed_by_name = serializers.ReadOnlyField(source="processed_by.get_full_name")

    class Meta:
        model = Payment
        fields = [
            "id",
            "invoice",
            "invoice_number",
            "amount",
            "payment_method",
            "status",
            "transaction_id",
            "notes",
            "processed_by",
            "processed_by_name",
            "processed_at",
            "refunded_at",
            "created_at",
        ]
        read_only_fields = ["processed_by", "processed_at", "created_at"]


class PaymentMethodSerializer(serializers.ModelSerializer):
    """Serializer for payment methods"""

    display_name = serializers.SerializerMethodField()

    class Meta:
        model = PaymentMethod
        fields = [
            "id",
            "band",
            "provider",
            "provider_payment_method_id",
            "card_last_four",
            "card_brand",
            "expiry_month",
            "expiry_year",
            "is_default",
            "is_active",
            "display_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def get_display_name(self, obj):
        """Get friendly display name for payment method"""
        return str(obj)

class SubscriptionPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubscriptionPlan
        fields = [
            "id",
            "studio",
            "name",
            "description",
            "price",
            "interval",
            "is_active",
            "stripe_price_id",
            "stripe_product_id",
        ]
        read_only_fields = ["studio"]

class SubscriptionSerializer(serializers.ModelSerializer):
    plan_details = SubscriptionPlanSerializer(source="plan", read_only=True)
    student_name = serializers.ReadOnlyField(source="student.user.get_full_name")

    class Meta:
        model = Subscription
        fields = [
            "id",
            "studio",
            "plan",
            "plan_details",
            "student",
            "student_name",
            "status",
            "stripe_subscription_id",
            "current_period_start",
            "current_period_end",
            "cancel_at_period_end",
        ]
        read_only_fields = ["studio", "status", "stripe_subscription_id", "current_period_start", "current_period_end"]

