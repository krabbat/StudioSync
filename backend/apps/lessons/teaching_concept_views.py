"""Teaching workspace: staff writes and explicitly scoped learner/family reads."""
from copy import deepcopy
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.http import FileResponse

from apps.resources.access import FolderAccess, resources_visible_to_student
from apps.core.models import Student
from apps.core.views.family_access import portal_grants, allowed_students
from apps.resources.models import Resource, ResourceFolder, LinkLibraryEntry
from apps.students.lesson_history import contract_start
from .board_access import board_students
from .models import Lesson, LessonParticipant, LessonPlan, StudentGoal, TeachingConceptProfile, TeachingConceptBlock, RepertoireWork
from .teaching_concept_serializers import SharedBlockSerializer, SaveSerializer, empty_state, ident
from . import handwritten_notes as notes
from . import text_notes, absence_reviews, note_contributions
from .repertoire import RepertoireInput, save_work, work_data, normalize, material_file_extension
from .repertoire_sections import merge_sections, hydrate_sections


def require_admin(request):
    if request.user.role != "admin":
        raise PermissionDenied()


def pupil(request, pk, *, lock=False):
    require_admin(request)
    pk = serializers.UUIDField().run_validation(pk)
    student = get_object_or_404(board_students(request).select_related("user", "primary_teacher__user"), pk=pk)
    if lock:
        # Serialize first-create and revision updates, even when no workspace exists.
        type(student).objects.select_for_update().get(pk=student.pk)
    return student


def reader_students(request, *, detail=False):
    user = request.user
    if user.role == "admin":
        return board_students(request)
    if user.role in ("student", "parent"):
        family_scope = request.query_params.get("family") == "1"
        own = board_students(request) if user.role == "student" else Student.objects.none()
        if user.role == "student" and not family_scope and not detail:
            return own
        ids = set()
        for grant in portal_grants(user):
            ids.update(allowed_students(grant).values_list("pk", flat=True))
        if detail and user.role == "student":
            ids.update(own.values_list("pk", flat=True))
        students = Student.objects.filter(pk__in=ids, is_active=True)
        pinned = getattr(request, "studio", None)
        return students.filter(studio_id=pinned.pk) if pinned else students
    raise PermissionDenied()


def reader_pupil(request, pk):
    pk = serializers.UUIDField().run_validation(pk)
    return get_object_or_404(reader_students(request, detail=True).select_related("user", "primary_teacher__user"), pk=pk)


def reader_materials(request, student):
    own = request.user.role == "student" and request.user.pk == student.user_id
    return resources_visible_to_student(Resource.objects.all(), student,
        allow_personal=own, allow_folder_grants=own)


def reader_state(state, student, material_ids):
    state = with_section_templates(canonical_state(state, student), student)
    private_ids = {str(pk) for pk in StudentGoal.objects.filter(student=student).filter(
        Q(is_private=True) | Q(category__is_private=True)).values_list("pk", flat=True)}
    excluded = {item["id"] for item in state["items"] if str(item.get("legacyId")) in private_ids}
    excluded.update("legacy:" + pk for pk in private_ids)
    state["items"] = [item for item in state["items"] if item["id"] not in excluded]
    state["events"] = [event for event in state["events"] if event.get("itemId") not in excluded]
    state["plan"] = [row for row in state["plan"] if row.get("pieceId") not in excluded]
    for item in state["items"]:
        if "materialIds" in item:
            item["materialIds"] = [pk for pk in item["materialIds"] if str(pk) in material_ids]
    for block in state["blocks"]:
        block["materials"] = [row for row in block.get("materials", []) if str(row["id"]) in material_ids]
        block["library_links"] = []
    return state


def snapshot(profile):
    return {"state": profile.state or empty_state(), "revision": profile.revision} if profile else {"state": empty_state(), "revision": 0}


def canonical_state(state, student):
    state = deepcopy(state)
    items = [i for i in state["items"] if i["domain"] == "repertoire"]
    if not items:
        return state
    works = RepertoireWork.objects.filter(creator__studio_id=student.studio_id).select_related("creator")
    by_id = {str(w.pk): w for w in works}
    by_name = {}
    for w in by_id.values():
        by_name.setdefault((normalize(w.title), normalize(w.creator.display_name)), []).append(w)
    sources = {str(b.pk): str(b.repertoire_work_id) for b in StudentGoal.objects.filter(student=student, repertoire_work__isnull=False)}
    for item in items:
        work = by_id.get(str(item.get("workId", "")))
        if not work and not item.get("workId"):
            work = by_id.get(sources.get(item.get("legacyId")))
            if not work and item.get("composer"):
                matches = by_name.get((normalize(item["title"]), normalize(item["composer"])), [])
                if len(matches) == 1:
                    work = matches[0]
        if work:
            item.update(workId=str(work.pk), title=work.title, composer=work.creator.display_name)
    return state


def public_repertoire_items(student, state):
    # Legacy private entries must never become shared templates.
    public_legacy = {str(pk) for pk in StudentGoal.objects.filter(student=student, is_private=False)
                     .filter(Q(category__isnull=True) | Q(category__is_private=False))
                     .values_list("pk", flat=True)}
    return [item for item in state["items"] if item["domain"] == "repertoire"
            and item.get("workId") and (not item.get("legacyId") or item["legacyId"] in public_legacy)]


def with_section_templates(state, student):
    items = public_repertoire_items(student, state)
    if not items:
        return state
    works = {str(w.pk): w.section_template for w in RepertoireWork.objects.filter(
        pk__in={i["workId"] for i in items}, creator__studio_id=student.studio_id)}
    replacements = {i["id"]: hydrate_sections(i, works.get(i["workId"]), student.pk) for i in items}
    return {**state, "items": [replacements.get(i["id"], i) for i in state["items"]]}


def sync_section_templates(student, state, old_items):
    grouped = {}
    for item in public_repertoire_items(student, state):
        grouped.setdefault(item["workId"], []).append(item)
    if not grouped:
        return state
    works = RepertoireWork.objects.filter(pk__in=grouped, creator__studio_id=student.studio_id)
    for work in works.select_for_update(of=("self",)).order_by("pk"):
        template = work.section_template or {}
        for item in grouped[str(work.pk)]:
            old = old_items.get(item["id"], {})
            if old.get("workId") != item["workId"]:
                # A genuine reassignment must not reuse another work's IDs.
                if old.get("workId"):
                    item.pop("sectionTemplateSeen", None)
                    for part in item.get("parts", []):
                        part.pop("templateId", None)
                old = {}
            # Preserve the association established by the previous save even
            # when the browser has not yet received the enriched JSON.
            previous = old.get("parts", [])
            seen = set(item.get("sectionTemplateSeen", [])) | set(old.get("sectionTemplateSeen", []))
            template, bound = merge_sections(template, item.get("parts", []), previous)
            seen.update(p["templateId"] for p in bound if p.get("templateId"))
            if bound or "parts" in item:
                item["parts"] = bound
                item["sectionTemplateSeen"] = sorted(seen)
        if template != work.section_template:
            work.section_template = template
            work.save(update_fields=["section_template"])
    return state


def shared_block_materials(studio_id):
    # Personal pupil folders, including their descendants, are not a shared library.
    access = FolderAccess(studio_id)
    return Resource.objects.filter(studio_id=studio_id, band__isnull=True).filter(
        Q(folder__isnull=True) | Q(folder_id__in=access.general_folders())
    )


def shared_block_links(studio_id):
    return LinkLibraryEntry.objects.filter(studio_id=studio_id)


def block_data(block, allowed_material_ids=None):
    if allowed_material_ids is None:
        allowed_material_ids = set(shared_block_materials(block.studio_id).values_list("pk", flat=True))
    return {
        "id": str(block.pk), "title": block.title, "instructions": block.instructions,
        "minutes": block.minutes, "topics": block.topics,
        "instruments": block.instruments, "learning_goal": block.learning_goal,
        "external_links": block.external_links,
        "materials": [{"id": str(m.pk), "title": m.title} for m in block.materials.all() if m.pk in allowed_material_ids],
        "library_links": [{"id": str(link.pk), "title": link.title, "kind": link.kind}
                          for link in block.library_links.all() if link.studio_id == block.studio_id],
    }


def shared_blocks_data(student):
    blocks = list(TeachingConceptBlock.objects.filter(studio=student.studio).prefetch_related("materials", "library_links"))
    if not blocks:
        return []
    allowed = set(shared_block_materials(student.studio_id).values_list("pk", flat=True))
    return [block_data(block, allowed) for block in blocks]


@transaction.atomic
def write_shared_block(request, student, block=None):
    serializer = SharedBlockSerializer(
        data=request.data, partial=block is not None,
        context={"materials": shared_block_materials(student.studio_id), "links": shared_block_links(student.studio_id)},
    )
    serializer.is_valid(raise_exception=True)
    data = dict(serializer.validated_data)
    material_ids = data.pop("material_ids", None)
    link_ids = data.pop("link_ids", None)
    if block is None:
        block = TeachingConceptBlock.objects.create(studio=student.studio, **data)
    else:
        for field, value in data.items():
            setattr(block, field, value)
        if data:
            block.save(update_fields=list(data))
    if material_ids is not None:
        block.materials.set(material_ids)
    if link_ids is not None:
        block.library_links.set(link_ids)
    return block_data(block)


def pupil_lessons(student):
    return Lesson.objects.filter(studio_id=student.studio_id).filter(
        Q(student=student) | Q(participants__student=student) | Q(band__in=student.bands.all(), participants__isnull=True)
    ).distinct()


def profile_data(student, reader=None):
    lessons = pupil_lessons(student)
    now = timezone.now()
    # Participant-specific attendance takes precedence for shared appointments.
    # Include today even when its appointment is still scheduled or upcoming.
    from datetime import timedelta
    from zoneinfo import ZoneInfo
    local_now = timezone.localtime(now, ZoneInfo("Europe/Berlin"))
    tomorrow = (local_now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    past = list(lessons.filter(scheduled_start__lt=tomorrow).order_by("-scheduled_start")[:100])
    participant_status = dict(LessonParticipant.objects.filter(student=student, lesson__in=past).values_list("lesson_id", "status"))
    cancelled_ids = LessonParticipant.objects.filter(student=student, status__in=("student_cancelled", "teacher_cancelled", "no_show")).values("lesson_id")
    next_appointment = lessons.filter(status="scheduled", scheduled_start__gte=now).exclude(pk__in=cancelled_ids).order_by("scheduled_start").first()
    next_date = next_appointment.scheduled_start if next_appointment else None
    folder = ResourceFolder.objects.filter(studio_id=student.studio_id, kind="personal", student=student).values_list("pk", flat=True).first()
    materials = (reader_materials(reader, student) if reader else resources_visible_to_student(Resource.objects.all(), student)).order_by("title", "id")
    material_ids = set(materials.values_list("pk", flat=True)) if reader else None
    old_entries = StudentGoal.objects.filter(student=student).select_related("category", "repertoire_work__creator").prefetch_related("materials").order_by("-updated_at", "-id")
    if reader:
        old_entries = old_entries.filter(is_private=False).filter(Q(category__isnull=True) | Q(category__is_private=False))
        if reader.user.pk != student.user_id:
            folder = None
    board = []
    for entry in old_entries[:200]:
        work = entry.repertoire_work
        board.append({
            "id": entry.pk, "title": entry.title,
            "category": entry.category.key if entry.category_id else ("shortGoals" if entry.legacy else ""),
            "category_name": entry.category.name if entry.category_id else "",
            "status": entry.status, "archived": entry.archived,
            "created": entry.created_at, "updated": entry.updated_at,
            "work_id": work.pk if work else None, "work_title": work.title if work else None,
            "composer": work.creator.display_name if work else "", "achieved_date": entry.achieved_date,
            "materials": [{"id": m.pk, "title": m.title, "resource_type": m.resource_type, "file_extension": material_file_extension(m.file)} for m in entry.materials.all() if m.studio_id == student.studio_id and (material_ids is None or m.pk in material_ids)],
        })
    blocks = shared_blocks_data(student)
    if reader:
        # The instructional library is readable, but not hidden material or
        # staff-only link-library references.
        visible_ids = {str(pk) for pk in material_ids}
        for block in blocks:
            block["materials"] = [row for row in block["materials"] if str(row["id"]) in visible_ids]
            block["library_links"] = []
    return {
        "id": student.pk, "name": student.user.get_full_name(), "avatar": student.user.avatar.url if student.user.avatar else None,
        **({"family_id": student.family_id} if reader and reader.user.role in ("parent", "student") else {}),
        "instruments": list(dict.fromkeys([s for s in (student.instruments or []) if isinstance(s, str) and s] or ([student.instrument] if student.instrument else []))),
        "enrollment_date": contract_start(student) or student.enrollment_date,
        "teacher": student.primary_teacher.user.get_full_name() if student.primary_teacher_id else "",
        "next_lesson": next_date, "material_folder": folder,
        "next_appointment": {"id": next_appointment.pk, "date": next_date, "status": next_appointment.status} if next_appointment else None,
        "lessons": [{"id": lesson.pk, "date": lesson.scheduled_start, "end": lesson.scheduled_end,
                     "appointment_status": lesson.status,
                     "status": "non_teaching_day" if lesson.is_non_teaching_day else participant_status.get(lesson.pk) if participant_status.get(lesson.pk) not in (None, "inherit") else lesson.status,
                     "summary": "" if reader else lesson.summary} for lesson in past],
        "materials": [{"id": m.pk, "title": m.title, "resource_type": m.resource_type, "file_extension": material_file_extension(m.file)} for m in materials[:100]],
        "board": board,
        "studio_blocks": blocks,
        "templates": [] if reader else [{"id": f"template:{p.pk}", "title": p.title,
                       "instructions": "\n\n".join(filter(None, (p.description, p.content))),
                       "minutes": p.estimated_duration_minutes, "topics": [], "template": True,
                       "materials": [{"id": m.pk, "title": m.title} for m in p.resources.all() if m.studio_id == student.studio_id]}
                      for p in LessonPlan.objects.filter(created_by__studio=student.studio).prefetch_related("resources")],
    }


class TeachingConceptViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]

    def list(self, request):
        return Response([{"id": s.pk, "name": s.user.get_full_name(), "active": s.is_active}
                         for s in reader_students(request).select_related("user").order_by("user__last_name", "user__first_name", "pk")],
                        headers={"Cache-Control": "private, no-store"})

    @action(detail=False, methods=["get"], url_path="board-overview")
    def board_overview(self, request):
        profiles = TeachingConceptProfile.objects.filter(
            student__in=reader_students(request)
        ).select_related("student__user")
        rows = []
        for profile in profiles:
            state = (canonical_state(snapshot(profile)["state"], profile.student) if request.user.role == "admin"
                     else reader_state(snapshot(profile)["state"], profile.student, set()))
            last_played = {}
            for event in state["events"]:
                if event.get("kind") == "play" and event.get("itemId") and event.get("date"):
                    item_id = event["itemId"]
                    last_played[item_id] = max(last_played.get(item_id, ""), event["date"])
            for item in state["items"]:
                if item["domain"] == "repertoire":
                    rows.append({
                        "id": item["id"], "student": str(profile.student_id),
                        "student_name": profile.student.user.get_full_name(),
                        "title": item["title"], "composer": item.get("composer", ""),
                        "status": item["status"], "last_played": last_played.get(item["id"]),
                    })
        rows.sort(key=lambda row: (row["student_name"].casefold(), row["title"].casefold(), row["id"]))
        rows.sort(key=lambda row: row["last_played"] or "", reverse=True)
        return Response(rows, headers={"Cache-Control": "private, no-store"})

    def retrieve(self, request, pk=None):
        student = reader_pupil(request, pk)
        profile = TeachingConceptProfile.objects.filter(student=student).first()
        data = snapshot(profile)
        reader = request if request.user.role != "admin" else None
        state = (reader_state(data["state"], student, {str(pk) for pk in reader_materials(request, student).values_list("pk", flat=True)})
                 if reader else with_section_templates(canonical_state(data["state"], student), student))
        return Response({"profile": profile_data(student, reader), **data, "state": state},
                        headers={"Cache-Control": "private, no-store"})

    @transaction.atomic
    def update(self, request, pk=None):
        student = pupil(request, pk, lock=True)
        serializer = SaveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = TeachingConceptProfile.objects.select_for_update().filter(student=student).first()
        old = snapshot(profile)
        if serializer.validated_data["revision"] != old["revision"]:
            return Response({"code": "revision_conflict"}, status=409)
        # Use the serializer's JSON representation, including ISO dates.
        state = serializer.data["state"]
        old_items = {i["id"]: i for i in old["state"]["items"]}
        for item in state["items"]:
            if item["domain"] != "repertoire":
                continue
            if item.get("workId"):
                if not RepertoireWork.objects.filter(pk=item["workId"], creator__studio_id=student.studio_id).exists() and old_items.get(item["id"], {}).get("workId") != item["workId"]:
                    raise serializers.ValidationError({"state": "invalid_work_reference"})
            elif item["id"] not in old_items or any(item.get(k) != old_items[item["id"]].get(k) for k in ("title", "composer")):
                raise serializers.ValidationError({"state": "work_reference_required"})
        state = canonical_state(state, student)
        # New piece links must point to this pupil's repertoire. Retain the
        # title and link of already planned pieces if they are later removed.
        old_piece_refs = {p["pieceId"] for p in old["state"]["plan"] if p.get("pieceId")}
        new_piece_refs = {p["pieceId"] for p in state["plan"] if p.get("pieceId")} - old_piece_refs
        current_pieces = {i["id"] for i in state["items"] if i["domain"] == "repertoire"}
        legacy_refs = new_piece_refs - current_pieces
        if legacy_refs:
            if any(not ref.startswith("legacy:") for ref in legacy_refs):
                raise serializers.ValidationError({"state": "invalid_planned_piece"})
            legacy_ids = serializers.ListField(child=serializers.UUIDField()).run_validation(
                [ref.split(":", 1)[1] for ref in legacy_refs])
            if StudentGoal.objects.filter(student=student, pk__in=legacy_ids).count() != len(legacy_ids):
                raise serializers.ValidationError({"state": "invalid_planned_piece"})
        # Never accept a disposable example dataset through the real profile endpoint.
        if "generation" in request.data or any(row["id"].startswith("demo:") for key in ("topics", "blocks", "events", "items", "plan") for row in state[key]):
            raise serializers.ValidationError({"state": "demo_data_not_allowed"})
        if any(part["id"].startswith("demo:") for item in state["items"] for part in item.get("parts", [])):
            raise serializers.ValidationError({"state": "demo_data_not_allowed"})
        old_legacy = {i.get("legacyId") for i in old["state"].get("items", [])}
        new_legacy = {i["legacyId"] for i in state["items"] if i.get("legacyId")} - old_legacy
        if new_legacy and StudentGoal.objects.filter(student=student, pk__in=new_legacy).count() != len(new_legacy):
            raise serializers.ValidationError({"state": "invalid_legacy_piece"})
        old_materials = {m for i in old["state"].get("items", []) for m in i.get("materialIds", [])}
        new_materials = {m for i in state["items"] for m in i.get("materialIds", [])} - old_materials
        if new_materials and resources_visible_to_student(Resource.objects.all(), student).filter(pk__in=new_materials).distinct().count() != len(new_materials):
            raise serializers.ValidationError({"state": "invalid_piece_material"})
        old_events = old["state"].get("events", [])
        new_events = {event["id"]: event for event in state["events"]}
        # Explicit deletions and note removal only; other historical values remain protected.
        deleted = set(serializer.validated_data["deletedEventIds"])
        cleared = set(serializer.validated_data["clearedNoteIds"])
        old_ids = {event["id"] for event in old_events}
        if deleted != old_ids - set(new_events) or not cleared.issubset(old_ids & set(new_events)):
            return Response({"code": "history_immutable"}, status=409)
        for event in old_events:
            if event["id"] in deleted:
                continue
            expected = dict(event)
            if event["id"] in cleared:
                expected.pop("note", None)
            if new_events.get(event["id"]) != expected:
                return Response({"code": "history_immutable"}, status=409)
        excluded = set(state.get("excludedLegacyIds", []))
        added_excluded = excluded - set(old["state"].get("excludedLegacyIds", []))
        if added_excluded and StudentGoal.objects.filter(student=student, pk__in=added_excluded).count() != len(added_excluded):
            raise serializers.ValidationError({"state": "invalid_legacy_piece"})
        previous_refs = {row.get("lessonId") for row in old["state"]["events"] + old["state"]["plan"]}
        refs = {row["lessonId"] for row in state["events"] + state["plan"] if row.get("lessonId")} - previous_refs
        if refs:
            valid_ids = serializers.ListField(child=serializers.UUIDField()).run_validation(list(refs))
            if pupil_lessons(student).filter(pk__in=valid_ids).count() != len(valid_ids):
                raise serializers.ValidationError({"state": "invalid_lesson_reference"})
        if profile is None:
            profile = TeachingConceptProfile(student=student)
        profile.state = sync_section_templates(student, state, old_items)
        profile.revision = old["revision"] + 1
        profile.save()
        return Response(snapshot(profile))

    @action(detail=True, methods=["get", "post"], url_path="notes")
    def notes(self, request, pk=None):
        student = reader_pupil(request, pk) if request.method == "GET" or request.user.role in ("student", "parent") else pupil(request, pk)
        if request.method == "GET":
            topic = None if request.query_params.get("all") == "1" else ident().run_validation(request.query_params.get("topic"))
            rows = notes.list_notes(student, topic)
            if request.user.role != "admin":
                for row in rows:
                    row["can_edit"] = False
            return Response(note_contributions.decorate(student, "drawing", rows), headers={"Cache-Control": "private, no-store"})
        if request.data.get("layer") == "student" or request.user.role in ("student", "parent"):
            if request.data.get("layer") != "student":
                raise PermissionDenied()
            serializer = note_contributions.LayerDrawingInput(data=request.data)
            serializer.is_valid(raise_exception=True)
            return note_contributions.save(student, request.user, "drawing", serializer.validated_data)
        serializer = notes.NoteInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        return notes.save_note(student, request.user, serializer.validated_data)

    @action(detail=False, methods=["get"], url_path="pending-absence-reviews")
    def pending_absence_reviews(self, request):
        require_admin(request)
        return Response(absence_reviews.pending_all(board_students(request)),
                        headers={"Cache-Control": "private, no-store"})

    @action(detail=True, methods=["get", "post"], url_path="absence-reviews")
    def absence_reviews(self, request, pk=None):
        student = pupil(request, pk)
        if request.method == "GET":
            return Response(absence_reviews.pending(student))
        serializer = absence_reviews.AbsenceReviewInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        return absence_reviews.resolve(student, request.user, serializer.validated_data)

    @action(detail=True, methods=["get", "post"], url_path="text-notes")
    def text_notes(self, request, pk=None):
        student = reader_pupil(request, pk) if request.method == "GET" or request.user.role in ("student", "parent") else pupil(request, pk)
        if request.method == "GET":
            return Response(note_contributions.decorate(student, "text", text_notes.list_notes(student)), headers={"Cache-Control": "private, no-store"})
        if request.data.get("layer") == "student" or request.user.role in ("student", "parent"):
            if request.data.get("layer") != "student":
                raise PermissionDenied()
            serializer = note_contributions.LayerTextInput(data=request.data)
            serializer.is_valid(raise_exception=True)
            return note_contributions.save(student, request.user, "text", serializer.validated_data)
        serializer = text_notes.TextNoteInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        return text_notes.save_note(student, request.user, serializer.validated_data)

    @action(detail=True, methods=["get", "delete"], url_path=r"text-notes/(?P<note_id>[^/.]+)")
    def text_note(self, request, pk=None, note_id=None):
        student = reader_pupil(request, pk) if request.method == "GET" else pupil(request, pk)
        note_id = serializers.UUIDField().run_validation(note_id)
        if request.method == "DELETE":
            version = serializers.CharField(max_length=80).run_validation(request.query_params.get("version"))
            return text_notes.delete_note(student, note_id, version)
        return Response(note_contributions.detail(student, "text", text_notes.get_note(student, note_id)), headers={"Cache-Control": "private, no-store"})

    @action(detail=True, methods=["get", "delete"], url_path=r"notes/(?P<note_id>[^/.]+)")
    def note(self, request, pk=None, note_id=None):
        student = reader_pupil(request, pk) if request.method == "GET" else pupil(request, pk)
        note_id = serializers.UUIDField().run_validation(note_id)
        topic = ident().run_validation(request.query_params.get("topic"))
        if request.method == "DELETE":
            version = serializers.CharField(max_length=80).run_validation(request.query_params.get("version"))
            return notes.delete_note(student, topic, note_id, version)
        data = notes.get_note(student, topic, note_id)
        if request.user.role != "admin":
            data["can_edit"] = False
        return Response(note_contributions.detail(student, "drawing", data), headers={"Cache-Control": "private, no-store"})

    @action(detail=True, methods=["get"], url_path=r"notes/(?P<note_id>[^/.]+)/preview")
    def note_preview(self, request, pk=None, note_id=None):
        student = reader_pupil(request, pk)
        note_id = serializers.UUIDField().run_validation(note_id)
        resource = get_object_or_404(
            notes.archive_resources(student, notes.folder_for(student)), pk=note_id
        )
        contribution = note_contributions.TeachingNoteContribution.objects.filter(resource=resource).first()
        # This is scoped to an authorized pupil's teaching archive, not the
        # general material library. Guardians do not gain folder access.
        output = notes.preview_note(resource, contribution.content.get("drawing") if contribution else None)
        return FileResponse(output, content_type="image/png",
            headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})

    @action(detail=True, methods=["post"], url_path="works")
    def works(self, request, pk=None):
        student = pupil(request, pk)
        serializer = RepertoireInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(work_data(save_work(student.studio_id, serializer.validated_data), include_sections=True))

    @action(detail=True, methods=["get"], url_path=r"works/(?P<work_id>[^/.]+)")
    def work(self, request, pk=None, work_id=None):
        student = pupil(request, pk)
        work_id = serializers.UUIDField().run_validation(work_id)
        return Response(work_data(get_object_or_404(RepertoireWork.objects.select_related("creator"), pk=work_id, creator__studio_id=student.studio_id), include_sections=True))

    @action(detail=True, methods=["get", "post"], url_path="blocks")
    def blocks(self, request, pk=None):
        student = pupil(request, pk)
        if request.method == "GET":
            materials = shared_block_materials(student.studio_id).order_by("title", "id")
            links = shared_block_links(student.studio_id).order_by("title", "id")
            return Response({
                "materials": [{"id": str(m.pk), "title": m.title} for m in materials.only("id", "title")],
                "library_links": [{"id": str(link.pk), "title": link.title, "kind": link.kind} for link in links.only("id", "title", "kind")],
            })
        return Response(write_shared_block(request, student), status=201)


    @action(detail=True, methods=["delete", "patch"], url_path=r"blocks/(?P<block_id>[^/.]+)")
    def delete_block(self, request, pk=None, block_id=None):
        student = pupil(request, pk)
        block_id = serializers.UUIDField().run_validation(block_id)
        block = get_object_or_404(TeachingConceptBlock, studio=student.studio, pk=block_id)
        if request.method == "PATCH":
            return Response(write_shared_block(request, student, block))
        block.delete()
        return Response(status=204)
