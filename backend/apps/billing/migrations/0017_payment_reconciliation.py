from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("billing", "0016_invoice_monthly_test")]
    operations = [
        migrations.CreateModel(name="PaymentReconciliationConfig", fields=[
            ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
            ("paypal_client_id", models.CharField(max_length=255, blank=True)),
            ("paypal_secret", models.TextField(blank=True)),
            ("import_from", models.DateField(null=True, blank=True)),
            ("automatic", models.BooleanField(default=False)),
            ("aliases", models.JSONField(default=dict, blank=True)),
            ("last_attempt", models.DateTimeField(null=True, blank=True)),
            ("last_success", models.DateTimeField(null=True, blank=True)),
            ("error", models.TextField(blank=True)),
            ("studio", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="payment_reconciliation", to="core.studio")),
        ]),
        migrations.CreateModel(name="IncomingPayment", fields=[
            ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
            ("provider", models.CharField(default="paypal", max_length=20)),
            ("external_id", models.CharField(max_length=200)),
            ("payer_name", models.CharField(blank=True, max_length=255)),
            ("received_at", models.DateTimeField()),
            ("amount", models.DecimalField(max_digits=10, decimal_places=2)),
            ("state", models.CharField(default="pending", max_length=20)),
            ("reason", models.CharField(blank=True, max_length=255)),
            ("payment", models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="incoming_transaction", to="billing.payment")),
            ("studio", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="incoming_payments", to="core.studio")),
        ], options={"ordering": ["-received_at", "-pk"], "constraints": [
            models.UniqueConstraint(fields=["studio", "provider", "external_id"], name="unique_incoming_transaction"),
        ]}),
    ]
