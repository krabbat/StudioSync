"""Read-only, explicitly granted family calendar; never expose staff metadata."""
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo
from django.db.models import Q, Prefetch
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from apps.core.views.family_access import portal_grants, allowed_students
from apps.core.models import Student
from .models import Lesson, LessonParticipant

TZ = ZoneInfo("Europe/Berlin")


def calendar_response(request):
    if request.user.role not in ("parent", "student"):
        raise PermissionDenied()
    grants = portal_grants(request.user)
    if not grants.exists():
        raise PermissionDenied()
    ids = set()
    for grant in grants:
        ids.update(allowed_students(grant).values_list("pk", flat=True))
    pinned = getattr(request, "studio", None)
    members = Student.objects.filter(pk__in=ids)
    if pinned:
        members = members.filter(studio_id=pinned.pk)
    members = list(members.select_related("user").order_by("user__last_name", "user__first_name"))
    ids = {member.pk for member in members}
    lookup = {member.pk: member for member in members}
    field = serializers.DateField()
    start = field.run_validation(request.query_params.get("start_date"))
    end = field.run_validation(request.query_params.get("end_date"))
    if not timedelta(0) < end-start <= timedelta(days=62):
        raise serializers.ValidationError("Invalid calendar date range.")
    lower = datetime.combine(start, time.min, tzinfo=TZ)
    upper = datetime.combine(end, time.min, tzinfo=TZ)
    lessons = Lesson.objects.filter(
        scheduled_start__gte=lower, scheduled_start__lt=upper,
        studio_id__in={member.studio_id for member in members},
    ).filter(Q(student_id__in=ids) | Q(participants__student_id__in=ids)).distinct().select_related(
        "student__user", "teacher__user",
    ).prefetch_related(Prefetch("participants",
        queryset=LessonParticipant.objects.filter(student_id__in=ids),
        to_attr="family_participants")).order_by("scheduled_start", "pk")
    rows = []
    for lesson in lessons:
        # Also require the member and appointment to belong to the same studio.
        participants = []
        for p in lesson.family_participants:
            member = lookup[p.student_id]
            if member.studio_id != lesson.studio_id:
                continue
            status = lesson.status if p.status == "inherit" else p.status
            if status in ("student_cancelled", "teacher_cancelled") or lesson.is_non_teaching_day:
                status = "cancelled"
            participants.append({"id": str(member.pk), "name": member.user.get_full_name(),
                "first_name": member.user.first_name, "instrument": p.instrument_snapshot or member.instrument,
                "status": status})
        direct = lookup.get(lesson.student_id)
        if direct and direct.studio_id == lesson.studio_id and not any(p["id"] == str(direct.pk) for p in participants):
            participants.append({"id": str(direct.pk), "name": direct.user.get_full_name(),
                "first_name": direct.user.first_name, "instrument": direct.instrument,
                "status": "cancelled" if lesson.is_non_teaching_day else lesson.status})
        if not participants:
            continue
        statuses = {p["status"] for p in participants}
        # A joint appointment appears once, with each authorized participant's status.
        status = next(iter(statuses)) if len(statuses) == 1 else lesson.status
        rows.append({
            "id": str(lesson.pk), "scheduled_start": lesson.scheduled_start.isoformat(),
            "scheduled_end": lesson.scheduled_end.isoformat(), "duration_minutes": lesson.duration_minutes,
            "student_name": ", ".join(p["name"] for p in participants),
            "student_instrument": ", ".join(dict.fromkeys(p["instrument"] for p in participants if p["instrument"])),
            "member_ids": [p["id"] for p in participants], "family_participants": participants,
            "group_participants": participants if len(participants) > 1 else [],
            "teacher_name": lesson.teacher.user.get_full_name(), "lesson_type": lesson.lesson_type,
            "status": status, "cancellation_kind": "non_teaching_day" if lesson.is_non_teaching_day else "",
            "is_online": lesson.is_online, "online_meeting_url": lesson.online_meeting_url if lesson.is_online else "",
        })
    return Response({"members": [{"id": str(s.pk), "name": s.user.get_full_name()} for s in members],
                     "lessons": rows}, headers={"Cache-Control": "private, no-store"})
