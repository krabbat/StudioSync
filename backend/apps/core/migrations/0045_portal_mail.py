import uuid
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion as deletion


class Migration(migrations.Migration):
    dependencies = [("core", "0044_teaching_contract_documents")]

    operations = [
        migrations.CreateModel(
            name="PortalMail",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("subject", models.CharField(max_length=220, blank=True)),
                ("body", models.TextField(blank=True)),
                ("status", models.CharField(max_length=12, default="draft", choices=[("draft","Draft"),("queued","Queued"),("sent","Sent")])),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("sent_at", models.DateTimeField(null=True, blank=True)),
                ("studio", models.ForeignKey(on_delete=deletion.CASCADE, to="core.studio")),
                ("sender", models.ForeignKey(on_delete=deletion.CASCADE, related_name="portal_mail_sent", to=settings.AUTH_USER_MODEL)),
                ("recipient", models.ForeignKey(on_delete=deletion.CASCADE, related_name="portal_mail_received", to=settings.AUTH_USER_MODEL, null=True, blank=True)),
            ],
            options={"db_table":"portal_mail"},
        ),
        migrations.CreateModel(
            name="PortalMailAttachment",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("filename", models.CharField(max_length=200)),
                ("payload", models.BinaryField()),
                ("size", models.PositiveIntegerField()),
                ("message", models.ForeignKey(on_delete=deletion.CASCADE, related_name="files", to="core.portalmail")),
            ],
            options={"db_table":"portal_mail_attachment"},
        ),
        migrations.CreateModel(
            name="PortalMailState",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("reference", models.CharField(max_length=80)),
                ("folder", models.CharField(max_length=12, blank=True, default="")),
                ("read", models.BooleanField(default=False)),
                ("user", models.ForeignKey(on_delete=deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
            ],
            options={"db_table":"portal_mail_state"},
        ),
        migrations.AddConstraint(model_name="portalmailstate",
            constraint=models.UniqueConstraint(fields=["user","reference"], name="unique_portal_mail_state")),
    ]
