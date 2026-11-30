import uuid
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("core", "0033_student_shared_lessons_delta")]
    operations = [
        migrations.CreateModel(name="TwoFactorSettings", fields=[
            ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
            ("enabled", models.BooleanField(default=False)),
            ("secret", models.TextField(blank=True)),
            ("pending_secret", models.TextField(blank=True)),
            ("pending_until", models.DateTimeField(blank=True, null=True)),
            ("version", models.UUIDField(default=uuid.uuid4)),
            ("last_counter", models.BigIntegerField(default=-1)),
            ("recovery_hashes", models.JSONField(blank=True, default=list)),
            ("failures", models.PositiveSmallIntegerField(default=0)),
            ("locked_until", models.DateTimeField(blank=True, null=True)),
            ("user", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="two_factor_settings", to=settings.AUTH_USER_MODEL)),
        ]),
    ]
