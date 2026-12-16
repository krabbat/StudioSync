"""Recover sections added after the old first-copy freeze, without altering results."""
import unicodedata
from django.db import migrations
from apps.lessons.repertoire_sections import merge_sections


def normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value or "").casefold().split())


def backfill(apps, schema_editor):
    Work = apps.get_model("lessons", "RepertoireWork")
    Profile = apps.get_model("lessons", "TeachingConceptProfile")
    Goal = apps.get_model("lessons", "StudentGoal")
    db = schema_editor.connection.alias
    works = {str(w.pk): w for w in Work.objects.using(db).select_related("creator")}
    templates = {pk: w.section_template or {} for pk, w in works.items()}
    by_name = {}
    for pk, work in works.items():
        creator = work.creator
        display = creator.group_name if creator.kind == "group" else " ".join(
            x for x in (creator.first_name, creator.last_name) if x)
        by_name.setdefault((creator.studio_id, normalize(work.title), normalize(display)), []).append(pk)
    for profile in Profile.objects.using(db).select_related("student").order_by("pk").iterator():
        state = profile.state or {}
        legacy = {str(pk): (str(work_id) if work_id else "", private or category_private)
                  for pk, work_id, private, category_private in Goal.objects.using(db).filter(
                      student_id=profile.student_id).values_list(
                      "pk", "repertoire_work_id", "is_private", "category__is_private")}
        changed = False
        for item in state.get("items", []):
            if item.get("domain") != "repertoire" or not item.get("parts"):
                continue
            linked = item.get("legacyId")
            if linked and (linked not in legacy or legacy[linked][1]):
                continue
            work_id = str(item.get("workId") or (legacy.get(linked) or ("", False))[0])
            if not work_id and item.get("composer"):
                matches = by_name.get((profile.student.studio_id, normalize(item.get("title")),
                                       normalize(item.get("composer"))), [])
                if len(matches) == 1:
                    work_id = matches[0]
            work = works.get(work_id)
            if not work or work.creator.studio_id != profile.student.studio_id:
                continue
            template, bound = merge_sections(templates[work_id], item["parts"])
            templates[work_id] = template
            seen = sorted(set(item.get("sectionTemplateSeen", [])) |
                          {part["templateId"] for part in bound if part.get("templateId")})
            if bound != item["parts"] or seen != item.get("sectionTemplateSeen", []):
                item["parts"] = bound
                item["sectionTemplateSeen"] = seen
                changed = True
        if changed:
            Profile.objects.using(db).filter(pk=profile.pk).update(state=state, revision=profile.revision + 1)
    for pk, template in templates.items():
        if template != works[pk].section_template:
            Work.objects.using(db).filter(pk=pk).update(section_template=template)


class Migration(migrations.Migration):
    dependencies = [("lessons", "0027_repertoire_section_template")]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
