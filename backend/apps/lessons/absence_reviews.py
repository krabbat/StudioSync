"""Explicit resolution of a teacher tracker's automatic private no-show.

A pending no-show still consumes its provisional private tuition unit. The
existing cancellation categories and completion accounting remain authoritative.
Absence classification does not delete the original iCloud appointment.
"""
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from .models import Lesson


class AbsenceReviewInput(serializers.Serializer):
    lesson_id = serializers.UUIDField()
    reason = serializers.ChoiceField(choices=("student_cancelled", "teacher_cancelled", "non_teaching_day", "tracking_error", "other"))
    comment = serializers.CharField(max_length=1000, allow_blank=True, required=False, default="")
    credited = serializers.BooleanField(required=False)

    def validate(self, attrs):
        if attrs["reason"] == "other":
            if "credited" not in attrs or not attrs["comment"].strip():
                raise serializers.ValidationError("absence_reason_required")
        elif "credited" in attrs:
            raise serializers.ValidationError("unexpected_credit")
        return attrs


def unresolved(student):
    # Also include older, still-unclassified automatic no-shows. Exclude
    # already corrected appointments and any family/group attendance.
    return Lesson.objects.filter(
        studio_id=student.studio_id, student=student, lesson_type="private",
        status="no_show", ha_finalized_at__isnull=False, ha_manual_override=False,
        teaching_family__isnull=True, teaching_group__isnull=True, band__isnull=True,
        cancellation_kind="",
    ).exclude(ha_attendance__has_key="absence_resolution").filter(
        tuition_classification__isnull=True
    )


def pending(student):
    return [{"id": str(row.pk), "start": row.scheduled_start, "end": row.scheduled_end,
             "attendance_seconds": (row.ha_attendance or {}).get("attendance_seconds")}
            for row in unresolved(student).order_by("scheduled_start", "pk")]


@transaction.atomic
def resolve(student, actor, data):
    # Lock the base row first, not the nullable reverse classification join.
    # Recheck the pending predicate under the lock before changing anything.
    lesson = Lesson.objects.select_for_update().filter(
        pk=data["lesson_id"], studio_id=student.studio_id, student=student
    ).first()
    if lesson is None or not unresolved(student).filter(pk=lesson.pk).exists():
        return Response({"code": "absence_already_resolved", "pending": pending(student)}, status=409)
    reason = data["reason"]
    comment = data["comment"]
    credited = reason in ("student_cancelled", "tracking_error") or (reason == "other" and data["credited"])
    now = timezone.now()
    evidence = dict(lesson.ha_attendance or {})
    evidence.pop("absence_review_required", None)
    evidence["absence_resolution"] = {
        "reason": reason, "comment": comment, "credited": credited,
        "actor": str(actor.pk), "at": now.isoformat(), "previous_status": lesson.status,
    }
    lesson.ha_attendance = evidence
    lesson.ha_manual_override = True
    lesson.ha_watch_active = False
    if reason == "tracking_error":
        # Actual times were not measured reliably. Do not invent them.
        lesson.status = "completed"
        lesson.cancellation_kind = ""
        lesson.cancellation_reason = ""
        lesson.cancelled_at = None
        lesson.cancelled_by = None
    else:
        # Keep the physical absence status. Setting "cancelled" would cause
        # the iCloud synchronizer to remove the original calendar occurrence.
        # The reviewed credit is read by the existing tuition accounting.
        lesson.status = "no_show"
        lesson.cancellation_reason = comment
        if reason == "non_teaching_day":
            lesson.cancellation_kind = "non_teaching_day"
    lesson.save(update_fields=["ha_attendance", "ha_manual_override", "ha_watch_active",
        "status", "cancellation_kind", "cancellation_reason", "cancelled_at", "cancelled_by", "updated_at"])
    from .ha_diagnostics import event
    transaction.on_commit(lambda: event("absence_resolved", studio=str(lesson.studio_id),
        lesson=str(lesson.pk), status=lesson.status, reason=reason, credited=credited,
        manual_override=True))
    return Response({"id": str(lesson.pk), "status": lesson.status, "pending": pending(student)})
