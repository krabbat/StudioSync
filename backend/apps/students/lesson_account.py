"""Annual tuition quota from the real lesson calendar, with explicitly audited adjustments."""

from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.core.models import (
    TeachingContract, TeachingYearAccount, TeachingLessonAdjustment,
    TeachingLessonClassification, TeachingManualAbsence,
)
from apps.lessons.models import Lesson, LessonParticipant
from .contract_dates import LOCAL_TZ, today
from .travel_contract import ANNUAL_QUOTA, calendar_year_quota


def _year_limits(contract, requested):
    # The configured first year remains the bookkeeping start, not an
    # individual anniversary. Existing calendar-year rows keep their IDs.
    existing = set(TeachingYearAccount.objects.filter(
        student_id=contract.student_id
    ).values_list("year_start", flat=True))
    calendar_rows = {day for day in existing if day.month == 1 and day.day == 1}
    if existing - calendar_rows:
        raise serializers.ValidationError({
            "year_start": "Ein bestehendes Unterrichtskonto hat keinen Kalenderjahresbeginn."
        })
    bookkeeping_start = date(contract.contract_year_start.year, 1, 1)
    contract_start = date(contract.contract_start_date.year, 1, 1)
    # A newly recorded contract beginning in its creation year or later
    # must include its actual first (possibly partial) calendar year.
    # A future bookkeeping anchor must not skip this entitlement.
    # For older imported contracts retain the explicitly selected opening
    # year, and always preserve existing account rows and corrections.
    creation_year = timezone.localtime(contract.created_at, LOCAL_TZ).year
    first_year = contract_start if contract_start.year >= creation_year else bookkeeping_start
    first = min({first_year} | calendar_rows)
    last_year = max(today().year, contract_start.year)
    end_date = contract.student.contract_end_date
    if end_date:
        last_year = min(last_year, end_date.year)
    current = date(max(first.year, last_year), 1, 1)
    years = calendar_rows | {
        date(year, 1, 1) for year in range(first.year, current.year + 1)
    }
    # Keep a deliberately configured future bookkeeping year selectable,
    # without using it as the default instead of the real first year.
    if bookkeeping_start > current and (not end_date or bookkeeping_start <= end_date):
        years.add(bookkeeping_start)
    available = sorted(years)
    if requested:
        try:
            selected = date.fromisoformat(requested)
        except (TypeError, ValueError):
            raise serializers.ValidationError({"year_start": "Ungültiges Kalenderjahresdatum."})
        if selected not in available:
            raise serializers.ValidationError({
                "year_start": "Das ausgewählte Datum ist kein verfügbares Kalenderjahr."
            })
    else:
        selected = current
    return selected, date(selected.year + 1, 1, 1), available


def _effective_quota(contract, account, year):
    # A manually chosen quota (including an explicit override to 44)
    # takes precedence. Do not rewrite any existing account or correction.
    if account is not None and (account.quota_reason or account.quota != ANNUAL_QUOTA):
        return account.quota
    return calendar_year_quota(
        contract.contract_start_date, contract.student.contract_end_date, year
    )


def _entries_for(student, start, end):
    # Only student-specific private lessons and makeup lessons; never count
    # bands, group workshops or other types against the private tuition quota.
    return (
        Lesson.objects.filter(
            student=student, scheduled_start__date__gte=start,
            scheduled_start__date__lt=end,
            lesson_type__in=["private", "makeup"],
            status__in=["completed", "cancelled", "no_show"],
        )
        .select_related("cancelled_by", "tuition_classification")
        .order_by("scheduled_start")
    )


def lesson_account_response(student, requested_year=None):
    contract = TeachingContract.objects.filter(student=student).first()
    if contract is None:
        return {"available": False, "reason": "no_contract"}

    year_start, year_end, available_years = _year_limits(contract, requested_year)
    account = TeachingYearAccount.objects.filter(
        student=student, year_start=year_start
    ).first()
    quota = _effective_quota(contract, account, year_start.year)

    delivered = credited = student_cancelled = teacher_cancelled = makeups = unknown = non_teaching_days = 0
    entries = []
    for lesson in _entries_for(student, year_start, year_end):
        classification = getattr(lesson, "tuition_classification", None)
        # Ignore orphaned classification after a year boundary is changed.
        if classification is not None and (
            account is None or classification.year_account_id != account.id
        ):
            classification = None
        # The calendar cancellation selection is authoritative. Legacy
        # manually classified lessons retain their previous accounting result.
        kind = (
            lesson.cancellation_kind if lesson.status == "cancelled" and lesson.cancellation_kind
            else classification.kind if classification else ""
        )
        if lesson.is_non_teaching_day:
            kind = "non_teaching_day"
        resolution = (lesson.ha_attendance or {}).get("absence_resolution")
        if (lesson.status == "no_show" and lesson.lesson_type in ("private", "makeup") and not kind
                and isinstance(resolution, dict) and type(resolution.get("credited")) is bool):
            # An explicitly reviewed tracker absence has a definite credit,
            # without changing the calendar status to cancelled (iCloud deletion).
            kind = "student_cancelled" if resolution["credited"] else "teacher_cancelled"
        impact = 0
        if lesson.status == "completed":
            delivered += 1
            if lesson.lesson_type == "makeup":
                makeups += 1
                if kind == "makeup_credited":
                    impact = 1
                elif kind != "makeup_not_credited":
                    unknown += 1  # an unclassified makeup must not consume quota
            else:
                impact = 1
        elif (lesson.status == "no_show" and not kind
              and lesson.lesson_type == "private"
              and (lesson.ha_finalized_at or (lesson.ha_attendance or {}).get("checked_at"))):
            # A recorded HA no-show (also after a manual correction) consumes
            # one unit, without a second counter or classification record.
            kind = "student_cancelled"
            student_cancelled += 1
            impact = 1
        elif kind == "student_cancelled":
            student_cancelled += 1
            impact = 1
        elif kind == "teacher_cancelled":
            teacher_cancelled += 1
        elif kind == "non_teaching_day":
            non_teaching_days += 1
        else:
            unknown += 1  # ambiguous cancellation: do not auto-charge
        credited += impact
        entries.append({
            "id": str(lesson.id),
            "date": timezone.localtime(lesson.scheduled_start).date().isoformat(),
            "status": lesson.status,
            "lesson_type": lesson.lesson_type,
            "kind": kind,
            "delivered": lesson.status == "completed",
            "credited": impact,
            "reason": classification.reason if classification else lesson.cancellation_reason,
        })

    # A shared appointment is one calendar record, but each pupil has an
    # independent participation and quota credit. Never infer attendance
    # from a teacher's short/failed visit without a decided group rule.
    for participation in LessonParticipant.objects.filter(
        student=student, lesson__studio=student.studio,
        lesson__scheduled_start__date__gte=year_start,
        lesson__scheduled_start__date__lt=year_end,
    ).select_related("lesson").order_by("lesson__scheduled_start"):
        lesson = participation.lesson
        effective = participation.status
        reviewed = ((lesson.ha_attendance or {}).get("group_absence_resolutions") or {}).get(str(student.pk)) or {}
        if reviewed.get("reason") == "non_teaching_day" and effective == "teacher_cancelled":
            effective = "non_teaching_day"
        elif lesson.is_non_teaching_day:
            effective = "non_teaching_day"
        elif effective == "inherit":
            if lesson.status == "completed":
                effective = "completed"
            elif lesson.status == "cancelled":
                effective = lesson.cancellation_kind or "unknown"
            elif lesson.status == "no_show":
                effective = "unknown"
            else:
                continue
        impact = int(effective in ("completed", "student_cancelled", "no_show"))
        is_delivered = effective == "completed"
        delivered += int(is_delivered)
        credited += impact
        student_cancelled += int(effective in ("student_cancelled", "no_show"))
        teacher_cancelled += int(effective == "teacher_cancelled")
        non_teaching_days += int(effective == "non_teaching_day")
        unknown += int(effective == "unknown")
        entries.append({
            "id":str(lesson.pk),
            "date":timezone.localtime(lesson.scheduled_start).date().isoformat(),
            "status":"completed" if is_delivered else "no_show" if effective=="no_show" else "cancelled",
            "lesson_type":"group",
            "kind":"student_cancelled" if effective=="no_show" else effective if effective.endswith("_cancelled") or effective == "non_teaching_day" else "",
            "delivered":is_delivered, "credited":impact, "reason":reviewed.get("comment", ""),
        })
    entries.sort(key=lambda entry: entry["date"])

    adjustments = []
    if account is not None:
        for adj in account.adjustments.all().order_by("date", "created_at"):
            delivered += adj.delivered_delta
            credited += adj.credited_delta
            adjustments.append({
                "id": str(adj.id), "date": adj.date.isoformat(),
                "delivered_delta": adj.delivered_delta,
                "credited_delta": adj.credited_delta,
                "reason": adj.reason,
            })

    manual_absences = []
    manual_taught_delta = account.manual_taught_delta if account is not None else 0
    delivered += manual_taught_delta
    credited += manual_taught_delta

    if account is not None:
        for absence in account.manual_absences.all():
            is_student = absence.kind == "student_cancelled"
            student_cancelled += int(is_student)
            teacher_cancelled += int(absence.kind == "teacher_cancelled")
            non_teaching_days += int(absence.kind == "non_teaching_day")
            credited += int(is_student)
            manual_absences.append({
                "id": str(absence.id),
                "date": absence.date.isoformat(),
                "kind": absence.kind,
                "comment": absence.comment,
            })


    return {
        "available": True,
        "year_start": year_start.isoformat(),
        "year_end": (year_end - timedelta(days=1)).isoformat(),
        "available_years": [day.isoformat() for day in available_years],
        "quota": quota,
        "quota_reason": account.quota_reason if account else "",
        "lesson_minutes": contract.lesson_minutes,
        "manual_taught_delta": manual_taught_delta,
        "manual_absences": manual_absences,
        "summary": {
            "delivered": delivered, "credited": credited, "remaining": quota - credited,
            "student_cancelled": student_cancelled,
            "teacher_cancelled": teacher_cancelled,
            "non_teaching_days": non_teaching_days,
            "makeups": makeups,
            "unclassified": unknown,
        },
        "entries": entries,
        "adjustments": adjustments,
    }


class QuotaSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["set_quota"])
    quota = serializers.IntegerField(min_value=1, max_value=999)
    reason = serializers.CharField(max_length=1000, allow_blank=False, trim_whitespace=True)


class AdjustmentSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["add_adjustment"])
    date = serializers.DateField()
    delivered_delta = serializers.IntegerField(min_value=-999, max_value=999)
    credited_delta = serializers.IntegerField(min_value=-999, max_value=999)
    reason = serializers.CharField(max_length=1000, trim_whitespace=True)

    def validate(self, data):
        if data["delivered_delta"] == 0 and data["credited_delta"] == 0:
            raise serializers.ValidationError("Mindestens ein Korrekturwert muss ungleich null sein.")
        return data


class DeliveredTotalSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["set_delivered_total"])
    delivered_total = serializers.IntegerField(min_value=0, max_value=9999)


class ManualAbsenceSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["add_absence", "update_absence"])
    absence_id = serializers.UUIDField(required=False)
    date = serializers.DateField()
    kind = serializers.ChoiceField(choices=["student_cancelled", "teacher_cancelled", "non_teaching_day"])
    comment = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=1000, trim_whitespace=True
    )

    def validate(self, attrs):
        attrs = super().validate(attrs)
        action = attrs["action"]
        if action == "update_absence" and not attrs.get("absence_id"):
            raise serializers.ValidationError({"absence_id": "Eintrag-ID fehlt."})
        return attrs


class DeleteManualAbsenceSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["delete_absence"])
    absence_id = serializers.UUIDField()


class ClassificationSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["classify"])
    lesson_id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=[
        "student_cancelled", "teacher_cancelled", "non_teaching_day",
        "makeup_credited", "makeup_not_credited",
    ])
    reason = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=1000, trim_whitespace=True
    )


@transaction.atomic
def apply_lesson_account_change(student, actor, data):
    contract = TeachingContract.objects.filter(student=student).first()
    if contract is None:
        raise serializers.ValidationError("Zuerst muss ein Vertrag hinterlegt sein.")
    year_start, end, _ = _year_limits(contract, data.get("year_start"))
    action = data.get("action")
    if action == "set_quota":
        validated = QuotaSerializer(data=data)
    elif action == "add_adjustment":
        validated = AdjustmentSerializer(data=data)
    elif action == "classify":
        validated = ClassificationSerializer(data=data)
    elif action == "set_delivered_total":
        validated = DeliveredTotalSerializer(data=data)
    elif action in ("add_absence", "update_absence"):
        validated = ManualAbsenceSerializer(data=data)
    elif action == "delete_absence":
        validated = DeleteManualAbsenceSerializer(data=data)
    else:
        raise serializers.ValidationError({"action": "Unbekannte Aktion."})
    validated.is_valid(raise_exception=True)
    content = validated.validated_data

    if action in ("add_adjustment", "add_absence", "update_absence"):
        if not year_start <= content["date"] < end:
            raise serializers.ValidationError({"date": "Datum liegt außerhalb des Kalenderjahres."})

    if action == "classify":
        lesson = Lesson.objects.filter(
            pk=content["lesson_id"], student=student,
            scheduled_start__date__gte=year_start,
            scheduled_start__date__lt=end,
            lesson_type__in=["private", "makeup"],
        ).first()
        if lesson is None:
            raise serializers.ValidationError({"lesson_id": "Termin nicht gefunden."})
        kind = content["kind"]
        if kind.startswith("makeup_"):
            valid = lesson.status == "completed" and lesson.lesson_type == "makeup"
        else:
            valid = lesson.status in ["cancelled", "no_show"]
        if not valid:
            raise serializers.ValidationError({"kind": "Diese Zuordnung passt nicht zum Termin."})

    # Validate all references before creating an account or modifying a row.
    absence = None
    if action in ("update_absence", "delete_absence"):
        absence = TeachingManualAbsence.objects.filter(
            pk=content["absence_id"], year_account__student=student,
            year_account__year_start=year_start,
        ).first()
        if absence is None:
            raise serializers.ValidationError({"absence_id": "Eintrag nicht gefunden."})

    current_delivered = None
    current_credited = None
    if action == "set_delivered_total":
        summary = lesson_account_response(student, year_start.isoformat())["summary"]
        current_delivered = summary["delivered"]
        current_credited = summary["credited"]
        correction = content["delivered_total"] - current_delivered
        if current_credited + correction < 0:
            raise serializers.ValidationError({
                "delivered_total": "Der Gesamtwert würde negative angerechnete Einheiten erzeugen."
            })

    account, _ = TeachingYearAccount.objects.get_or_create(
        student=student, year_start=year_start, defaults={"quota": ANNUAL_QUOTA}
    )
    if action == "set_quota":
        account.quota = content["quota"]
        account.quota_reason = content["reason"]
        account.save(update_fields=["quota", "quota_reason", "updated_at"])
    elif action == "set_delivered_total":
        account.manual_taught_delta += content["delivered_total"] - current_delivered
        account.save(update_fields=["manual_taught_delta", "updated_at"])
    elif action == "add_absence":
        TeachingManualAbsence.objects.create(
            year_account=account, date=content["date"], kind=content["kind"],
            comment=content["comment"], created_by=actor,
        )
    elif action == "update_absence":
        absence.date = content["date"]
        absence.kind = content["kind"]
        absence.comment = content["comment"]
        absence.save(update_fields=["date", "kind", "comment", "updated_at"])
    elif action == "delete_absence":
        absence.delete()
    elif action == "add_adjustment":
        TeachingLessonAdjustment.objects.create(
            year_account=account, date=content["date"],
            delivered_delta=content["delivered_delta"],
            credited_delta=content["credited_delta"],
            reason=content["reason"], created_by=actor,
        )
    else:
        if content["kind"] in ("student_cancelled", "teacher_cancelled", "non_teaching_day"):
            # Keep manual student-account corrections and the calendar's
            # visible cancellation criterion synchronized.
            Lesson.objects.filter(pk=lesson.pk).update(
                cancellation_kind=content["kind"]
            )
        TeachingLessonClassification.objects.update_or_create(
            lesson=lesson,
            defaults={
                "year_account": account, "kind": content["kind"],
                "reason": content["reason"], "updated_by": actor,
            },
        )
