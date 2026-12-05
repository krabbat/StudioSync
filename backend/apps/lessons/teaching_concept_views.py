"""Admin-only workspace. Existing pupil, board, lesson and material data are read-only."""
from uuid import uuid4

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.resources.access import resources_visible_to_student
from apps.resources.models import Resource, ResourceFolder
from apps.students.lesson_history import contract_start
from .board_access import board_students
from .models import Lesson, LessonParticipant, LessonPlan, StudentGoal, TeachingConceptProfile, TeachingConceptBlock, TeachingConceptDemo
from .teaching_concept_serializers import BlockSerializer, SaveSerializer, empty_state
from .teaching_concept_demo import example_state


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


def snapshot(profile):
    return {"state": profile.state or empty_state(), "revision": profile.revision} if profile else {"state": empty_state(), "revision": 0}


def block_data(block):
    return {"id": str(block.pk), "title": block.title, "instructions": block.instructions,
            "minutes": block.minutes, "topics": block.topics}


def pupil_lessons(student):
    return Lesson.objects.filter(studio_id=student.studio_id).filter(
        Q(student=student) | Q(participants__student=student) | Q(band__in=student.bands.all(), participants__isnull=True)
    ).distinct()


def profile_data(student):
    lessons = pupil_lessons(student)
    now = timezone.now()
    # Participant-specific attendance takes precedence for shared appointments.
    past = list(lessons.filter(scheduled_start__lt=now).order_by("-scheduled_start")[:100])
    participant_status = dict(LessonParticipant.objects.filter(student=student, lesson__in=past).values_list("lesson_id", "status"))
    cancelled_ids = LessonParticipant.objects.filter(student=student, status__in=("student_cancelled", "teacher_cancelled", "no_show")).values("lesson_id")
    next_appointment = lessons.filter(status="scheduled", scheduled_start__gte=now).exclude(pk__in=cancelled_ids).order_by("scheduled_start").first()
    next_date = next_appointment.scheduled_start if next_appointment else None
    folder = ResourceFolder.objects.filter(studio_id=student.studio_id, kind="personal", student=student).values_list("pk", flat=True).first()
    materials = resources_visible_to_student(Resource.objects.all(), student).order_by("title", "id")
    old_entries = StudentGoal.objects.filter(student=student).select_related("category", "repertoire_work__creator").prefetch_related("materials").order_by("-updated_at", "-id")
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
            "materials": [{"id": m.pk, "title": m.title} for m in entry.materials.all() if m.studio_id == student.studio_id],
        })
    return {
        "id": student.pk, "name": student.user.get_full_name(), "avatar": student.user.avatar.url if student.user.avatar else None,
        "instruments": list(dict.fromkeys([s for s in (student.instruments or []) if isinstance(s, str) and s] or ([student.instrument] if student.instrument else []))),
        "enrollment_date": contract_start(student) or student.enrollment_date,
        "teacher": student.primary_teacher.user.get_full_name() if student.primary_teacher_id else "",
        "next_lesson": next_date, "material_folder": folder,
        "next_appointment": {"id": next_appointment.pk, "date": next_date, "status": next_appointment.status} if next_appointment else None,
        "lessons": [{"id": lesson.pk, "date": lesson.scheduled_start,
                     "status": participant_status.get(lesson.pk) if participant_status.get(lesson.pk) not in (None, "inherit") else lesson.status,
                     "summary": lesson.summary} for lesson in past],
        "materials": list(materials.values("id", "title", "resource_type")[:100]),
        "board": board,
        "studio_blocks": [block_data(b) for b in TeachingConceptBlock.objects.filter(studio=student.studio)],
        "templates": [{"id": f"template:{p.pk}", "title": p.title,
                       "instructions": "\n\n".join(filter(None, (p.description, p.content))),
                       "minutes": p.estimated_duration_minutes, "topics": [], "template": True,
                       "materials": [{"id": m.pk, "title": m.title} for m in p.resources.all() if m.studio_id == student.studio_id]}
                      for p in LessonPlan.objects.filter(created_by__studio=student.studio).prefetch_related("resources")],
    }


class TeachingConceptViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]

    def list(self, request):
        require_admin(request)
        return Response([{"id": s.pk, "name": s.user.get_full_name(), "active": s.is_active}
                         for s in board_students(request).select_related("user").order_by("user__last_name", "user__first_name", "pk")])

    def retrieve(self, request, pk=None):
        student = pupil(request, pk)
        profile = TeachingConceptProfile.objects.filter(student=student).first()
        return Response({"profile": profile_data(student), "demo_available": TeachingConceptDemo.objects.filter(student=student).exists(), **snapshot(profile)})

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
        if any(new_events.get(event["id"]) != event for event in old_events):
            return Response({"code": "history_immutable"}, status=409)
        previous_refs = {row.get("lessonId") for row in old["state"]["events"] + old["state"]["plan"]}
        refs = {row["lessonId"] for row in state["events"] + state["plan"] if row.get("lessonId")} - previous_refs
        if refs:
            valid_ids = serializers.ListField(child=serializers.UUIDField()).run_validation(list(refs))
            if pupil_lessons(student).filter(pk__in=valid_ids).count() != len(valid_ids):
                raise serializers.ValidationError({"state": "invalid_lesson_reference"})
        if profile is None:
            profile = TeachingConceptProfile(student=student)
        profile.state = state
        profile.revision = old["revision"] + 1
        profile.save()
        return Response(snapshot(profile))

    @action(detail=True, methods=["post"], url_path="blocks")
    def blocks(self, request, pk=None):
        student = pupil(request, pk)
        serializer = BlockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        block = TeachingConceptBlock.objects.create(studio=student.studio, **serializer.validated_data)
        return Response(block_data(block), status=201)


    @action(detail=True, methods=["get", "post", "put", "delete"], url_path="demo")
    @transaction.atomic
    def demo(self, request, pk=None):
        student = pupil(request, pk, lock=True)
        demo = TeachingConceptDemo.objects.select_for_update().filter(student=student).first()
        if request.method == "GET":
            if demo is None:
                return Response({"code": "demo_missing"}, status=404)
        elif request.method == "POST":
            # Creating and resetting are explicit, distinct actions. A stale
            # reset request cannot silently discard another tab's changes.
            operation = request.data.get("operation")
            if operation not in ("load", "reset"):
                raise serializers.ValidationError({"operation": "invalid_operation"})
            if operation == "load" and demo is not None:
                pass
            else:
                if operation == "reset" and (demo is None or str(demo.generation) != request.data.get("generation") or demo.revision != request.data.get("revision")):
                    return Response({"code": "revision_conflict"}, status=409)
                if demo is None:
                    demo = TeachingConceptDemo(student=student)
                instruments = [s for s in (student.instruments or []) if isinstance(s, str) and s] or ([student.instrument] if student.instrument else [])
                demo.state = example_state(instruments, timezone.localdate(), request.data.get("language"))
                demo.generation = uuid4()
                demo.revision = 0
                demo.save()
        elif request.method == "DELETE":
            if demo is None:
                return Response(status=204)
            if str(demo.generation) != request.data.get("generation") or demo.revision != request.data.get("revision"):
                return Response({"code": "revision_conflict"}, status=409)
            demo.delete()
            return Response(status=204)
        elif request.method == "PUT":
            if demo is None or str(demo.generation) != request.data.get("generation"):
                return Response({"code": "revision_conflict"}, status=409)
            serializer = SaveSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            if serializer.validated_data["revision"] != demo.revision:
                return Response({"code": "revision_conflict"}, status=409)
            state = serializer.data["state"]
            if any(i.get("legacyId") or i.get("materialIds") for i in state["items"]):
                raise serializers.ValidationError({"state": "demo_legacy_reference"})
            if any(row.get("lessonId") for row in state["events"] + state["plan"]):
                raise serializers.ValidationError({"state": "demo_lesson_reference"})
            demo.state = state
            demo.revision += 1
            demo.save()
            return Response({**snapshot(demo), "generation": str(demo.generation)})
        # Only identity and instrument metadata are shared with the real pupil.
        # No real lesson, resource, board or studio block is shown or mutated.
        profile = profile_data(student)
        profile.update({"board": [], "lessons": [], "next_lesson": None, "next_appointment": None,
                        "material_folder": None, "materials": [], "studio_blocks": [], "templates": []})
        return Response({"profile": profile, "demo_available": True, **snapshot(demo), "generation": str(demo.generation)})
