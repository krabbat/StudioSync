from django.db import migrations, models
from apps.lessons.repertoire_sections import structure, candidate, seed


def backfill(apps, schema_editor):
    Work = apps.get_model("lessons", "RepertoireWork")
    Profile = apps.get_model("lessons", "TeachingConceptProfile")
    Goal = apps.get_model("lessons", "StudentGoal")
    db = schema_editor.connection.alias
    works = {str(pk): str(studio) for pk, studio in Work.objects.using(db).values_list("pk", "creator__studio_id")}
    defaults = {}
    for profile in Profile.objects.using(db).select_related("student").order_by("pk").iterator():
        items = (profile.state or {}).get("items", [])
        legacy = {str(pk): (str(work_id) if work_id else "", private or category_private)
                  for pk, work_id, private, category_private in Goal.objects.using(db).filter(
                      student_id=profile.student_id).values_list(
                      "pk", "repertoire_work_id", "is_private", "category__is_private")}
        for item in items:
            if item.get("domain") != "repertoire" or not isinstance(item.get("id"), str):
                continue
            linked = item.get("legacyId")
            if linked and (linked not in legacy or legacy[linked][1]):
                continue
            work_id = str(item.get("workId") or (legacy.get(linked) or ("", False))[0])
            if works.get(work_id) != str(profile.student.studio_id):
                continue
            parts = structure(item.get("parts", []))
            if parts:
                defaults[work_id] = seed(defaults.get(work_id, {}), candidate(profile.student_id, item, parts))
    for work_id, template in defaults.items():
        Work.objects.using(db).filter(pk=work_id, section_template={}).update(section_template=template)


class Migration(migrations.Migration):
    dependencies = [("lessons", "0026_teaching_note_contribution")]
    operations = [
        migrations.AddField(model_name="repertoirework", name="section_template",
                            field=models.JSONField(default=dict, blank=True)),
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
