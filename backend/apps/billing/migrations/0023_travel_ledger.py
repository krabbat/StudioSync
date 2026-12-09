from datetime import datetime, time, date
from zoneinfo import ZoneInfo
from django.db import migrations, models
import django.db.models.deletion
from django.utils import timezone


def seed_terms(apps, schema_editor):
    Contract = apps.get_model("core", "TeachingContract")
    Terms = apps.get_model("billing", "TravelTerms")
    alias = schema_editor.connection.alias
    now = timezone.now()
    berlin = ZoneInfo("Europe/Berlin")
    for contract in Contract.objects.using(alias).filter(travel_enabled=True).iterator():
        # Phase 1 did not store historical tariffs. Do not invent historical trips.
        first = max(contract.contract_start_date, date(contract.contract_year_start.year, 1, 1))
        effective = max(now, datetime.combine(first, time.min, tzinfo=berlin))
        Terms.objects.using(alias).create(student_id=contract.student_id, effective_at=effective,
            enabled=True, rate=contract.travel_rate, distance_km=contract.travel_distance_km)


class Migration(migrations.Migration):
    dependencies = [
        ("billing", "0022_fints_manual_import"),
        ("core", "0042_teaching_contract_travel"),
        ("lessons", "0023_remove_teaching_concept_demo"),
    ]
    operations = [
        migrations.CreateModel(
            name="TravelTerms",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("effective_at", models.DateTimeField()),
                ("enabled", models.BooleanField(default=False)),
                ("rate", models.DecimalField(max_digits=7, decimal_places=2)),
                ("distance_km", models.DecimalField(max_digits=7, decimal_places=2)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="travel_terms", to="core.student")),
            ],
            options={"ordering": ["effective_at", "pk"], "indexes": [models.Index(fields=["student", "effective_at"], name="travel_terms_student_at")]},
        ),
        migrations.CreateModel(
            name="TravelJourney",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("source_key", models.CharField(max_length=80)),
                ("day", models.DateField()),
                ("rate", models.DecimalField(max_digits=7, decimal_places=2)),
                ("distance_km", models.DecimalField(max_digits=7, decimal_places=2)),
                ("amount", models.DecimalField(max_digits=10, decimal_places=2)),
                ("state", models.CharField(choices=[("occurred", "Anfahrt erfolgt"), ("none", "Keine Anfahrt"), ("review", "Zu klären")], max_length=12)),
                ("manual", models.BooleanField(default=False)),
                ("note", models.TextField(blank=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="travel_journeys", to="core.student")),
                ("lesson", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="travel_journeys", to="lessons.lesson")),
            ],
            options={
                "constraints": [models.UniqueConstraint(fields=("student", "source_key"), name="unique_travel_journey_source")],
                "indexes": [models.Index(fields=["student", "day"], name="travel_journey_student_day")],
            },
        ),
        migrations.CreateModel(
            name="TravelPosting",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("year", models.PositiveSmallIntegerField()),
                ("through", models.DateField()),
                ("kind", models.CharField(choices=[("monthly", "Monatspauschale"), ("manual", "Manueller Ausgleich"), ("annual", "Jahresausgleich"), ("final", "Schlussausgleich")], max_length=12)),
                ("amount", models.DecimalField(max_digits=10, decimal_places=2)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="travel_postings", to="core.student")),
                ("invoice", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="travel_postings", to="billing.invoice")),
                ("line_item", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="travel_postings", to="billing.invoicelineitem")),
            ],
            options={
                "constraints": [models.UniqueConstraint(fields=("student", "kind", "through"), condition=models.Q(kind__in=["monthly", "annual", "final"]), name="unique_travel_period_posting")],
                "indexes": [models.Index(fields=["student", "year"], name="travel_posting_student_year")],
            },
        ),
        migrations.RunPython(seed_terms, migrations.RunPython.noop),
    ]
