from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("billing", "0018_incomingpayment_in_current_result")]
    operations = [
        migrations.CreateModel(
            name="BankReconciliationConfig",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("product_id", models.CharField(max_length=100, blank=True)),
                ("login_name", models.CharField(max_length=100, blank=True)),
                ("iban", models.CharField(max_length=34, blank=True)),
                ("import_from", models.DateField(blank=True, null=True)),
                ("studio", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="bank_reconciliation", to="core.studio")),
            ],
        ),
    ]
