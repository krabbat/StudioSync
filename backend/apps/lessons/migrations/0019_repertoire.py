import uuid
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0036_student_prospect"), ("lessons", "0018_board_default_tile_size")]
    operations = [
        migrations.CreateModel(
            name="RepertoireCreator",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("kind", models.CharField(max_length=8, choices=[("person","Person"),("group","Group")])),
                ("first_name", models.CharField(max_length=100, blank=True)),
                ("last_name", models.CharField(max_length=100, blank=True)),
                ("group_name", models.CharField(max_length=200, blank=True)),
                ("name_key", models.CharField(max_length=64)),
                ("studio", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="repertoire_creators", to="core.studio")),
            ],
            options={"ordering": ["last_name","first_name","group_name","id"]},
        ),
        migrations.AddConstraint(model_name="repertoirecreator", constraint=models.UniqueConstraint(fields=("studio","name_key"), name="unique_repertoire_creator_key")),
        migrations.CreateModel(
            name="RepertoireWork",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("title", models.CharField(max_length=200)),
                ("title_key", models.CharField(max_length=64)),
                ("creator", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="works", to="lessons.repertoirecreator")),
            ],
            options={"ordering": ["title","id"]},
        ),
        migrations.AddConstraint(model_name="repertoirework", constraint=models.UniqueConstraint(fields=("creator","title_key"), name="unique_repertoire_work_key")),
        migrations.AddField(model_name="studentgoal", name="repertoire_work", field=models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, related_name="board_entries", to="lessons.repertoirework")),
    ]
