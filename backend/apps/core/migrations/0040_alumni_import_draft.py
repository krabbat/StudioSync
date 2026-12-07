from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("core", "0039_alumni_import")]
    operations = [
        migrations.CreateModel(
            name="AlumniImportDraft",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("state", models.JSONField(default=dict)),
                ("revision", models.PositiveIntegerField(default=1)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("studio", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="alumni_import_drafts", to="core.studio")),
                ("owner", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="alumni_import_drafts", to="core.user")),
            ],
            options={"db_table": "alumni_import_drafts", "constraints": [models.UniqueConstraint(fields=("studio", "owner"), name="unique_alumni_import_draft")]},
        ),
    ]
