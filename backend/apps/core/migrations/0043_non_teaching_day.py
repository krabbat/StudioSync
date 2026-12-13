from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0042_teaching_contract_travel")]
    operations = [
        migrations.AlterField(model_name="teachinglessonclassification", name="kind", field=models.CharField(max_length=25, choices=[
            ("student_cancelled", "Schülerabsage – angerechnet"),
            ("teacher_cancelled", "Lehrerausfall – nicht angerechnet"),
            ("non_teaching_day", "Feiertag – nicht angerechnet"),
            ("makeup_credited", "Nachholstunde – angerechnet"),
            ("makeup_not_credited", "Nachholstunde – bereits angerechnet"),
        ])),
        migrations.AlterField(model_name="teachingmanualabsence", name="kind", field=models.CharField(max_length=20, choices=[
            ("student_cancelled", "Schülerabsage – angerechnet"),
            ("teacher_cancelled", "Lehrerausfall – nicht angerechnet"),
            ("non_teaching_day", "Feiertag – nicht angerechnet"),
        ])),
    ]
