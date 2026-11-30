from django.db import migrations, models


def hide_historical_bookings(apps, schema_editor):
    apps.get_model("billing", "IncomingPayment").objects.exclude(state="pending").update(in_current_result=False)


class Migration(migrations.Migration):
    dependencies = [("billing", "0017_payment_reconciliation")]
    operations = [
        migrations.AddField(model_name="incomingpayment", name="in_current_result", field=models.BooleanField(default=True)),
        migrations.RunPython(hide_historical_bookings, migrations.RunPython.noop),
    ]
