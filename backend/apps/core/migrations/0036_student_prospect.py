import uuid
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0035_encrypt_integration_preferences")]
    operations = [
        migrations.CreateModel(
            name="StudentProspect",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("status", models.CharField(max_length=12, choices=[("inquiry", "Inquiry"), ("trial", "Trial")], default="inquiry")),
                ("first_name", models.CharField(max_length=100)),
                ("last_name", models.CharField(max_length=100)),
                ("email", models.EmailField(max_length=254, blank=True)),
                ("phone", models.CharField(max_length=40, blank=True)),
                ("instrument", models.CharField(max_length=100, blank=True)),
                ("address_line1", models.CharField(max_length=200, blank=True)),
                ("postal_code", models.CharField(max_length=20, blank=True)),
                ("city", models.CharField(max_length=100, blank=True)),
                ("notes", models.TextField(blank=True)),
                ("trial_date", models.DateField(null=True, blank=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("studio", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="student_prospects", to="core.studio")),
            ],
            options={"ordering": ["last_name", "first_name", "id"]},
        ),
    ]
