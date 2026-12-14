import uuid
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("core", "0043_non_teaching_day")]

    operations = [
        migrations.AddField(
            model_name="teachingcontract",
            name="contract_adjustment_date",
            field=models.DateField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name="StudioContractTerms",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("version", models.CharField(max_length=120)),
                ("pdf", models.BinaryField()),
                ("sha256", models.CharField(max_length=64)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("studio", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="contract_terms", to="core.studio")),
            ],
            options={"db_table": "studio_contract_terms"},
        ),
        migrations.CreateModel(
            name="TeachingContractDocument",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("snapshot", models.JSONField()),
                ("contract_pdf", models.BinaryField()),
                ("withdrawal_pdf", models.BinaryField()),
                ("terms_pdf", models.BinaryField()),
                ("contract_sha256", models.CharField(max_length=64)),
                ("withdrawal_sha256", models.CharField(max_length=64)),
                ("terms_sha256", models.CharField(max_length=64)),
                ("signed_at", models.DateTimeField(auto_now_add=True)),
                ("created_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="created_contract_documents", to="core.user")),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="contract_documents", to="core.student")),
            ],
            options={"db_table": "teaching_contract_documents", "ordering": ["-signed_at", "-id"]},
        ),
    ]
