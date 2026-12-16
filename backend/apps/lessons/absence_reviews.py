"""Review measured absences or inconclusive tracking, without deleting Apple events."""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from .models import Lesson


class AbsenceReviewInput(serializers.Serializer):
    lesson_id = serializers.UUIDField()
    reason = serializers.ChoiceField(choices=("student_cancelled", "teacher_cancelled", "non_teaching_day", "tracking_error", "other"))
    comment = serializers.CharField(max_length=1000, allow_blank=True, required=False, default="")
    credited = serializers.BooleanField(required=False)
    participant_id = serializers.UUIDField(required=False)

    def validate(self, attrs):
        if attrs["reason"] == "other":
            if "credited" not in attrs or not attrs["comment"].strip():
                raise serializers.ValidationError("absence_reason_required")
        elif "credited" in attrs:
            raise serializers.ValidationError("unexpected_credit")
        return attrs


def group(lesson):
    return bool(lesson.teaching_family_id or lesson.teaching_group_id)


def open_participants(lesson):
    return list(lesson.participants.filter(status="inherit", student__studio_id=lesson.studio_id)
                .select_related("student__user").order_by("name_snapshot", "pk"))


def eligible(lesson):
    info = lesson.ha_attendance or {}
    if lesson.status == "cancelled" or lesson.scheduled_end > timezone.now():
        return False
    if group(lesson):
        if lesson.ha_manual_override and not (info.get("group_absence_resolutions") and info.get("absence_review_required")):
            return False
        return bool((info.get("absence_review_required") or info.get("tracking_review_required")
                     or (info.get("review_required") and lesson.ha_finalized_at))
                    and open_participants(lesson))
    if lesson.ha_manual_override or info.get("absence_resolution") or not lesson.student_id or lesson.band_id:
        return False
    if lesson.lesson_type not in ("private", "makeup"):
        return False
    if getattr(lesson, "tuition_classification", None) is not None:
        return False
    return bool(info.get("tracking_review_required") or
                (lesson.status == "no_show" and lesson.ha_finalized_at and not lesson.cancellation_kind))


def candidates():
    return Lesson.objects.filter(scheduled_end__lte=timezone.now()).exclude(status="cancelled").filter(
        Q(status="no_show", ha_finalized_at__isnull=False)
        | Q(ha_attendance__absence_review_required=True)
        | Q(ha_attendance__tracking_review_required=True)
        | Q(ha_attendance__review_required=True, ha_finalized_at__isnull=False)
    )


def pending_for(queryset, students):
    ids = set(students.values_list("pk", flat=True))
    rows = []
    for lesson in queryset.select_related("student__user", "teaching_family", "teaching_group", "tuition_classification").distinct().order_by("scheduled_start", "pk"):
        if not eligible(lesson):
            continue
        info = lesson.ha_attendance or {}
        participants = open_participants(lesson) if group(lesson) else []
        # The global queue uses an authorized member as the route anchor.
        anchor = lesson.student_id if lesson.student_id in ids else next(
            (p.student_id for p in lesson.participants.all() if p.student_id in ids), None
        )
        if anchor is None:
            continue
        rows.append({"id": str(lesson.pk), "student_id": str(anchor),
                     "name": lesson.group_name_snapshot or (
                         lesson.teaching_family.name if lesson.teaching_family_id else
                         lesson.teaching_group.name if lesson.teaching_group_id else
                         lesson.student.user.get_full_name()),
                     "start": lesson.scheduled_start, "end": lesson.scheduled_end,
                     "attendance_seconds": info.get("attendance_seconds"),
                     "tracking_uncertain": bool(info.get("tracking_review_required")),
                     "participants": [{"id": str(p.student_id), "name": p.name_snapshot or p.student.user.get_full_name()}
                                      for p in participants]})
    return rows


def pending(student):
    from apps.core.models import Student
    return pending_for(candidates().filter(studio_id=student.studio_id).filter(
        Q(student=student) | Q(participants__student=student)), Student.objects.filter(pk=student.pk))


def pending_all(students):
    return pending_for(candidates().filter(Q(student__in=students) | Q(participants__student__in=students)), students)


def resolution(actor, data, now, previous):
    reason = data["reason"]
    credited = reason in ("student_cancelled", "tracking_error") or (reason == "other" and data["credited"])
    return {"reason": reason, "comment": data["comment"], "credited": credited,
            "actor": str(actor.pk), "at": now.isoformat(), "previous_status": previous}


@transaction.atomic
def resolve(student, actor, data):
    lesson = Lesson.objects.select_for_update().filter(pk=data["lesson_id"], studio_id=student.studio_id).first()
    if (lesson is None or not (lesson.student_id == student.pk or lesson.participants.filter(student=student).exists())
            or not eligible(lesson)):
        return Response({"code": "absence_already_resolved", "pending": pending(student)}, status=409)
    now = timezone.now()
    evidence = dict(lesson.ha_attendance or {})
    result = resolution(actor, data, now, lesson.status)
    reason = result["reason"]
    if group(lesson):
        participants = open_participants(lesson)
        if "participant_id" in data:
            participants = [p for p in participants if p.student_id == data["participant_id"]]
        if not participants:
            return Response({"code": "absence_already_resolved", "pending": pending(student)}, status=409)
        resolutions = dict(evidence.get("group_absence_resolutions") or {})
        for p in participants:
            p.status = "completed" if reason == "tracking_error" else "student_cancelled" if result["credited"] else "teacher_cancelled"
            p.save(update_fields=["status"])
            resolutions[str(p.student_id)] = result
        evidence["group_absence_resolutions"] = resolutions
        remaining = open_participants(lesson)
        if remaining:
            # Keep unresolved participants independent of the reviewed ones.
            evidence["absence_review_required"] = True
        else:
            evidence.pop("absence_review_required", None)
            evidence.pop("tracking_review_required", None)
            evidence.pop("review_required", None)
            evidence["error"] = ""
            lesson.status = "completed" if lesson.participants.filter(status="completed").exists() else "no_show"
        # Preserve the physical absence in iCloud. Individual classifications
        # are authoritative even if another member actually received tuition.
    else:
        if "participant_id" in data:
            raise serializers.ValidationError("unexpected_participant")
        evidence.pop("absence_review_required", None)
        evidence.pop("tracking_review_required", None)
        evidence.pop("review_required", None)
        evidence["error"] = ""
        evidence["absence_resolution"] = result
        if reason == "tracking_error":
            lesson.status = "completed"
            lesson.cancellation_kind = ""
            lesson.cancellation_reason = ""
            lesson.cancelled_at = None
            lesson.cancelled_by = None
        else:
            lesson.status = "no_show"
            lesson.cancellation_reason = data["comment"]
            if reason == "non_teaching_day":
                lesson.cancellation_kind = "non_teaching_day"
    lesson.ha_attendance = evidence
    lesson.ha_manual_override = True
    lesson.ha_watch_active = False
    lesson.ha_finalized_at = lesson.ha_finalized_at or now
    lesson.save(update_fields=["ha_attendance", "ha_manual_override", "ha_watch_active", "ha_finalized_at",
        "status", "cancellation_kind", "cancellation_reason", "cancelled_at", "cancelled_by", "updated_at"])
    from .ha_diagnostics import event
    transaction.on_commit(lambda: event("absence_resolved", studio=str(lesson.studio_id),
        lesson=str(lesson.pk), status=lesson.status, reason=reason, manual_override=True))
    return Response({"id": str(lesson.pk), "status": lesson.status, "pending": pending(student)})
