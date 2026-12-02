from django.db import migrations, models
from apps.core.encrypted_fields import EncryptedSecretField, encrypt_secret, decrypt_secret


def encrypt_products(apps, schema_editor):
    Config = apps.get_model("billing", "BankReconciliationConfig")
    alias = schema_editor.connection.alias
    for row in Config.objects.using(alias).only("pk", "product_id").iterator():
        if row.product_id:
            Config.objects.using(alias).filter(pk=row.pk).update(product_id=encrypt_secret(row.product_id))


def decrypt_products(apps, schema_editor):
    Config = apps.get_model("billing", "BankReconciliationConfig")
    alias = schema_editor.connection.alias
    for row in Config.objects.using(alias).only("pk", "product_id").iterator():
        if row.product_id:
            Config.objects.using(alias).filter(pk=row.pk).update(product_id=decrypt_secret(row.product_id))


class Migration(migrations.Migration):
    dependencies = [("billing", "0021_encrypt_paypal_secret")]
    operations = [
        # Widen before encryption; ciphertext does not fit the old 100-char column.
        migrations.AlterField(model_name="bankreconciliationconfig", name="product_id", field=models.TextField(blank=True)),
        migrations.RunPython(encrypt_products, decrypt_products),
        migrations.AlterField(model_name="bankreconciliationconfig", name="product_id", field=EncryptedSecretField(blank=True)),
        migrations.AddField(model_name="bankreconciliationconfig", name="pin", field=EncryptedSecretField(blank=True, default=""), preserve_default=False),
        migrations.AddField(model_name="bankreconciliationconfig", name="tan_medium", field=models.CharField(max_length=100, blank=True, default=""), preserve_default=False),
        migrations.AddField(model_name="bankreconciliationconfig", name="run_token", field=models.CharField(max_length=36, blank=True, default=""), preserve_default=False),
        migrations.AddField(model_name="bankreconciliationconfig", name="run_state", field=models.CharField(max_length=20, blank=True, default=""), preserve_default=False),
        migrations.AddField(model_name="bankreconciliationconfig", name="run_started", field=models.DateTimeField(null=True, blank=True)),
        migrations.AddField(model_name="bankreconciliationconfig", name="last_success", field=models.DateTimeField(null=True, blank=True)),
        migrations.AddField(model_name="bankreconciliationconfig", name="error", field=models.TextField(blank=True, default=""), preserve_default=False),
        migrations.AddField(model_name="bankreconciliationconfig", name="approval_requested", field=models.BooleanField(default=False)),
    ]
