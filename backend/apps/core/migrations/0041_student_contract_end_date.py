from django.db import migrations, models
from django.utils import timezone

TASK = "apps.core.tasks.deactivate_expired_students"


def register(apps, schema_editor):
    Schedule = apps.get_model("django_q", "Schedule")
    Schedule.objects.get_or_create(func=TASK, defaults={
        "name": "Expire student contracts",
        "schedule_type": "I", "minutes": 5, "repeats": -1,
        "next_run": timezone.now(),
    })


def unregister(apps, schema_editor):
    apps.get_model("django_q", "Schedule").objects.filter(func=TASK).delete()


class Migration(migrations.Migration):
    dependencies = [("core", "0040_alumni_import_draft"), ("django_q", "0018_task_success_index")]
    operations = [
        migrations.AddField(
            model_name="student", name="contract_end_date",
            field=models.DateField(null=True, blank=True),
        ),
        migrations.RunPython(register, unregister),
    ]
