import uuid
import django.db.models.deletion
from django.db import migrations, models
from apps.core.encrypted_fields import EncryptedSecretField


class Migration(migrations.Migration):
    dependencies = [("core", "0042_teaching_contract_travel"), ("resources", "0014_resource_upload_help")]
    operations = [
        migrations.CreateModel(name="LinkMediaStorage", fields=[
            ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
            ("name", models.CharField(max_length=100)),
            ("host", models.CharField(max_length=253)),
            ("port", models.PositiveIntegerField(default=23)),
            ("username", models.CharField(max_length=200)),
            ("password", EncryptedSecretField(blank=True)),
            ("fingerprint", models.CharField(max_length=80)),
            ("root", models.CharField(max_length=500)),
            ("gateway", models.URLField(max_length=500)),
            ("gateway_secret", EncryptedSecretField(blank=True)),
            ("quota_gb", models.PositiveIntegerField(default=40)),
            ("revision", models.UUIDField(default=uuid.uuid4, editable=False)),
            ("studio", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="link_media_storage", to="core.studio")),
        ]),
        migrations.CreateModel(name="LinkLibraryCategory", fields=[
            ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ("label", models.CharField(max_length=120)),
            ("parent_key", models.CharField(blank=True, max_length=160)),
            ("studio", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to="core.studio")),
        ]),
        migrations.CreateModel(name="LinkLibraryEntry", fields=[
            ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ("kind", models.CharField(choices=[("link", "Link"), ("video", "Video")], max_length=10)),
            ("title", models.CharField(max_length=300)),
            ("category_key", models.CharField(blank=True, max_length=160)),
            ("original_url", models.URLField(blank=True, max_length=2048)),
            ("tags", models.JSONField(blank=True, default=list)),
            ("note", models.TextField(blank=True)),
            ("media_path", models.CharField(blank=True, max_length=1000)),
            ("size_bytes", models.PositiveBigIntegerField(default=0)),
            ("duration", models.FloatField(blank=True, null=True)),
            ("width", models.PositiveIntegerField(blank=True, null=True)),
            ("height", models.PositiveIntegerField(blank=True, null=True)),
            ("created_at", models.DateTimeField(auto_now_add=True)),
            ("studio", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to="core.studio")),
        ], options={"ordering": ["-created_at"], "constraints": [
            models.UniqueConstraint(condition=models.Q(kind="video"), fields=("studio", "media_path"), name="unique_library_video_path"),
            models.UniqueConstraint(condition=models.Q(kind="link"), fields=("studio", "original_url"), name="unique_library_external_url"),
        ]}),
    ]
