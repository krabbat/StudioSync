"""Explicit, atomic cutover of the old board's active pieces; never delete source rows."""
from copy import deepcopy
import re
from uuid import uuid4

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.core.models import Student
from apps.lessons.models import StudentGoal, TeachingConceptProfile
from apps.lessons.repertoire import normalize
from apps.lessons.teaching_concept_serializers import StateSerializer, empty_state


def name_key(text):
    return normalize(re.sub(r"\s*[-–—]\s*", " - ", text or ""))


def matching_piece(source, item):
    if item.get("domain") != "repertoire":
        return False
    if source.repertoire_work_id and item.get("workId"):
        return str(source.repertoire_work_id) == str(item["workId"])
    title = item.get("title", "")
    composer = item.get("composer", "")
    candidates = {name_key(title)}
    if composer:
        candidates.update((name_key(composer + " - " + title), name_key(title + " - " + composer)))
    return name_key(source.title) in candidates


def apply_entry(state, source):
    legacy_id = str(source.pk)
    if legacy_id in state.get("excludedLegacyIds", []):
        raise CommandError("A source entry was deliberately excluded in the new board; no data changed.")
    linked = [i for i in state["items"] if i.get("legacyId") == legacy_id]
    if linked:
        # A previous cutover or manual adoption already owns this source; do not
        # reset subsequent teaching progress on a repeated import.
        if linked[0]["status"] not in ("begun", "working"):
            raise CommandError("A linked piece is no longer current in the new board; no data changed.")
        return "linked"
    matches = [i for i in state["items"] if matching_piece(source, i)]
    if len(matches) > 1 or any(i.get("legacyId") for i in matches):
        raise CommandError("Ambiguous existing repertoire match; no data changed.")
    work = source.repertoire_work
    material_ids = [str(m.pk) for m in source.materials.all() if m.studio_id == source.student.studio_id]
    if len(material_ids) != source.materials.count():
        raise CommandError("Unexpected cross-studio material reference; no data changed.")
    if matches:
        item = matches[0]
        if item["status"] not in ("begun", "working"):
            item["status"] = "working"
        item["legacyId"] = legacy_id
        if work and not item.get("workId"):
            item.update(workId=str(work.pk), title=work.title, composer=work.creator.display_name)
        note = source.description or ""
        if note and note not in (item.get("note") or ""):
            item["note"] = "\n\n".join(filter(None, (item.get("note"), note)))
        item["materialIds"] = list(dict.fromkeys([*(item.get("materialIds") or []), *material_ids]))
        return "matched"
    item = {
        "id": str(uuid4()), "domain": "repertoire", "legacyId": legacy_id,
        "title": work.title if work else source.title,
        "composer": work.creator.display_name if work else "",
        "status": "working", "note": source.description or "", "parts": [],
        "materialIds": material_ids,
    }
    if work:
        item["workId"] = str(work.pk)
    instruments = source.student.instruments or ([source.student.instrument] if source.student.instrument else [])
    if len(instruments) == 1:
        item["instrument"] = instruments[0]
    # Creation/target dates are not evidence of an actual teaching start or play.
    state["items"].append(item)
    return "created"


class Command(BaseCommand):
    help = "Preview or import exactly the expected active board entries into the new repertoire."

    def add_arguments(self, parser):
        parser.add_argument("--expected-count", type=int, required=True)
        parser.add_argument("--studio", help="Studio UUID, required if more than one studio has source entries")
        parser.add_argument("--apply", action="store_true", help="Persist the validated import")

    @transaction.atomic
    def handle(self, *args, **options):
        sources = StudentGoal.objects.filter(archived=False)
        if options["studio"]:
            sources = sources.filter(student__studio_id=options["studio"])
        studio_ids = list(sources.values_list("student__studio_id", flat=True).distinct().order_by())
        if len(studio_ids) != 1:
            raise CommandError("Expected exactly one source studio; specify --studio if necessary.")
        sources = sources.filter(student__studio_id=studio_ids[0])
        student_ids = sorted(set(sources.values_list("student_id", flat=True)), key=str)
        # Match the existing profile write lock order.
        list(Student.objects.select_for_update().filter(pk__in=student_ids).order_by("pk"))
        entries = list(sources.select_related("student", "repertoire_work__creator").prefetch_related("materials").order_by("pk"))
        expected = options["expected_count"]
        if expected < 1 or len(entries) != expected or any(e.status != "active" for e in entries):
            raise CommandError(f"Expected {expected} non-archived active entries; found {len(entries)} non-archived entries, {sum(e.status == 'active' for e in entries)} active. No data changed.")
        if {e.student_id for e in entries} != set(student_ids):
            raise CommandError("Source changed during preparation; retry. No data changed.")
        profiles = {p.student_id: p for p in TeachingConceptProfile.objects.select_for_update().filter(student_id__in=student_ids)}
        planned = {}
        counts = {"created": 0, "matched": 0, "linked": 0}
        for entry in entries:
            if entry.student_id not in planned:
                profile = profiles.get(entry.student_id)
                planned[entry.student_id] = deepcopy(profile.state or empty_state()) if profile else empty_state()
            result = apply_entry(planned[entry.student_id], entry)
            counts[result] += 1
        for student_id, state in planned.items():
            serializer = StateSerializer(data=state)
            if not serializer.is_valid():
                raise CommandError("The resulting profile failed validation; no data changed.")
        if options["apply"]:
            for student_id, state in planned.items():
                profile = profiles.get(student_id)
                if profile and profile.state == state:
                    continue
                if profile is None:
                    profile = TeachingConceptProfile(student_id=student_id)
                profile.state = state
                profile.revision += 1
                profile.save()
        mode = "Applied" if options["apply"] else "Preview only"
        self.stdout.write(self.style.SUCCESS(f"{mode}: {len(entries)} source entries; {counts['created']} new, {counts['matched']} matched, {counts['linked']} already linked. Original rows retained."))
