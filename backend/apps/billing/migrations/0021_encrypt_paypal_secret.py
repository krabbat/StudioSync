from django.db import migrations
from apps.core.encrypted_fields import EncryptedSecretField, encrypt_secret, decrypt_secret


def transform(apps, schema_editor, fn):
    Config = apps.get_model("billing", "PaymentReconciliationConfig")
    alias = schema_editor.connection.alias
    for row in Config.objects.using(alias).only("pk", "paypal_secret").iterator():
        value = fn(row.paypal_secret)
        if value != row.paypal_secret:
            Config.objects.using(alias).filter(pk=row.pk).update(paypal_secret=value)


def forwards(apps, schema_editor):
    transform(apps, schema_editor, encrypt_secret)


def backwards(apps, schema_editor):
    transform(apps, schema_editor, decrypt_secret)


class Migration(migrations.Migration):
    dependencies = [("billing", "0020_reconciliation_rules"), ("core", "0035_encrypt_integration_preferences")]
    operations = [
        migrations.RunPython(forwards, backwards),
        migrations.AlterField(model_name="paymentreconciliationconfig", name="paypal_secret", field=EncryptedSecretField(blank=True)),
    ]
