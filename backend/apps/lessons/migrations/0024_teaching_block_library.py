from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("lessons", "0023_remove_teaching_concept_demo"),
        ("resources", "0015_link_library"),
    ]
    operations = [
        migrations.AddField(model_name="teachingconceptblock", name="instruments", field=models.JSONField(default=list, blank=True)),
        migrations.AddField(model_name="teachingconceptblock", name="learning_goal", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="teachingconceptblock", name="external_links", field=models.JSONField(default=list, blank=True)),
        migrations.AddField(model_name="teachingconceptblock", name="materials", field=models.ManyToManyField(to="resources.resource", blank=True, related_name="+")),
        migrations.AddField(model_name="teachingconceptblock", name="library_links", field=models.ManyToManyField(to="resources.linklibraryentry", blank=True, related_name="+")),
    ]
