from django.db import migrations
from apps.core.encrypted_fields import EncryptedPreferencesField, transform_preferences, encrypt_secret, decrypt_secret


def transform(apps, schema_editor, fn):
    User = apps.get_model("core", "User")
    alias = schema_editor.connection.alias
    for user in User.objects.using(alias).only("pk", "preferences").iterator():
        value = transform_preferences(user.preferences, fn)
        if value != user.preferences:
            User.objects.using(alias).filter(pk=user.pk).update(preferences=value)


def forwards(apps, schema_editor):
    transform(apps, schema_editor, encrypt_secret)


def backwards(apps, schema_editor):
    transform(apps, schema_editor, decrypt_secret)


class Migration(migrations.Migration):
    dependencies = [("core", "0034_two_factor_settings")]
    operations = [
        migrations.RunPython(forwards, backwards),
        migrations.AlterField(model_name="user", name="preferences", field=EncryptedPreferencesField(default=dict, blank=True)),
    ]
