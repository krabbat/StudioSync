from django.db import migrations, models
import django.db.models.deletion


def disarm(apps, schema_editor):
    apps.get_model("billing", "PaymentReconciliationConfig").objects.update(automatic=False)


class Migration(migrations.Migration):
    dependencies = [("billing", "0019_bank_reconciliation_config")]
    operations = [
        migrations.AddField(model_name="paymentreconciliationconfig", name="frequency", field=models.PositiveSmallIntegerField(default=1)),
        migrations.AddField(model_name="paymentreconciliationconfig", name="first_time", field=models.TimeField(default="10:00")),
        migrations.AddField(model_name="paymentreconciliationconfig", name="second_time", field=models.TimeField(default="18:00")),
        migrations.AddField(model_name="paymentreconciliationconfig", name="lookback_days", field=models.PositiveSmallIntegerField(default=14)),
        migrations.AddField(model_name="paymentreconciliationconfig", name="cutoff_day", field=models.PositiveSmallIntegerField(default=25)),
        migrations.AddField(model_name="paymentreconciliationconfig", name="retry_minutes", field=models.PositiveSmallIntegerField(default=60)),
        migrations.AddField(model_name="paymentreconciliationconfig", name="last_auto_attempt", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="paymentreconciliationconfig", name="last_auto_success", field=models.DateTimeField(blank=True, null=True)),
        migrations.CreateModel(name="IncomingPaymentPart", fields=[
            ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
            ("incoming", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="additional_parts", to="billing.incomingpayment")),
            ("payment", models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name="incoming_part", to="billing.payment")),
        ]),
        migrations.RunPython(disarm, migrations.RunPython.noop),
    ]
