from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("core", "0038_user_personal_studio_cover")]
    operations = [
        migrations.CreateModel(
            name="AlumniImport",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("source", models.CharField(max_length=64)),
                ("title", models.CharField(max_length=500)),
                ("slots", models.JSONField(default=list)),
                ("first_date", models.DateField()),
                ("last_date", models.DateField()),
                ("lesson_count", models.PositiveIntegerField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("studio", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="alumni_imports", to="core.studio")),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="alumni_imports", to="core.student")),
            ],
            options={"db_table": "alumni_imports", "indexes": [models.Index(fields=["studio", "source"], name="alumni_studio_source_idx")]},
        ),
    ]
