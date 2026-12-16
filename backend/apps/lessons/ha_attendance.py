"""Read-only HA attendance, independent of teaching quota and raw GPS storage."""
import json
import logging
import os
import re
import ssl
import unicodedata
from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, timedelta, time, timezone as utc_timezone
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPSHandler
from zoneinfo import ZoneInfo

from django.db import connection, transaction
from django.db.models import Q
from django.utils import timezone

from apps.core.models import Studio
from apps.core.views.home_assistant import _NoRedirect
from apps.lessons.models import Lesson
from apps.lessons.ha_diagnostics import event

LOG = logging.getLogger(__name__)
LOCAL = ZoneInfo("Europe/Berlin")
TOLERANCE = timedelta(minutes=30)
DEPARTURE_CONFIRMATION = timedelta(minutes=4)
MIN_SECONDS = 1200  # Legacy constant retained for existing imports
INVALID = {"unknown", "unavailable", ""}
DEFAULT_BASE = "https://musart.myds.me:8123"


def norm(value):
    return " ".join(unicodedata.normalize("NFKC", str(value or "")).casefold().split())


def stamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def iso(value):
    return value.astimezone(utc_timezone.utc).isoformat()


class HA:
    def __init__(self, owner):
        cfg = (owner.preferences or {}).get("technical") or {}
        env = os.getenv("HA_BASE_URL", DEFAULT_BASE).strip().rstrip("/")
        self.base = str(cfg.get("ha_base_url") or env).strip().rstrip("/")
        self.token = str(cfg.get("ha_access_token") or (
            os.getenv("HA_ACCESS_TOKEN", "") if self.base == env else "")).strip()
        self.tracker = str(cfg.get("ha_tracker_entity_id") or os.getenv("HA_TRACKER_ENTITY_ID", "")).strip()
        parts = urlsplit(self.base)
        if (self.base not in {DEFAULT_BASE, env} or parts.scheme != "https"
                or not parts.hostname or parts.username is not None or parts.password is not None
                or parts.path or parts.query or parts.fragment or not self.token
                or not re.fullmatch(r"device_tracker\.[a-z0-9_]+", self.tracker)):
            raise ValueError("HA configuration incomplete")
        self.opener = build_opener(_NoRedirect(), HTTPSHandler(context=ssl.create_default_context()))

    def get(self, path):
        req = Request(self.base + path, headers={"Authorization": "Bearer " + self.token,
                       "Accept": "application/json"}, method="GET")
        with self.opener.open(req, timeout=8) as response:
            return json.loads(response.read(8_000_000))

    def states(self):
        states = self.get("/api/states")
        if not isinstance(states, list):
            raise ValueError("Invalid HA states")
        zones = defaultdict(list)
        current = None
        for item in states:
            entity = item.get("entity_id", "")
            if entity.startswith("zone."):
                name = item.get("attributes", {}).get("friendly_name")
                if name:
                    zones[norm(name)].append((entity, name))
            elif entity == self.tracker:
                current = norm(item.get("state"))
        return zones, current

    def history(self, start, end):
        query = urlencode({"filter_entity_id": self.tracker, "end_time": iso(end)})
        data = self.get("/api/history/period/" + quote(iso(start), safe="") + "?" + query)
        return intervals(data, start, end, self.tracker)


def intervals(data, start, end, tracker):
    """History must include the initial state; never infer absence from a gap."""
    if end <= start or not isinstance(data, list) or len(data) != 1 or not data[0]:
        raise ValueError("Missing tracker history")
    changes = []
    for item in data[0]:
        if item.get("entity_id", tracker) != tracker:
            raise ValueError("Unexpected tracker")
        changed = stamp(item["last_changed"])
        if changed.tzinfo is None:
            raise ValueError("Missing timezone")
        changes.append((changed, norm(item.get("state"))))
    changes.sort(key=lambda x: x[0])
    if changes[0][0] > start + timedelta(seconds=1):
        raise ValueError("History does not cover start")
    result = []
    for i, (at, state) in enumerate(changes):
        left = max(start, at)
        right = min(end, changes[i+1][0] if i+1 < len(changes) else end)
        if right <= left:
            continue
        if result and result[-1][2] == state and result[-1][1] == left:
            result[-1] = (result[-1][0], right, state)
        else:
            result.append((left, right, state))
    if not result or result[0][0] > start + timedelta(seconds=1) or result[-1][1] < end:
        raise ValueError("Incomplete tracker history")
    return result


def subject(lesson):
    if getattr(lesson, "teaching_family_id", None):
        return norm(lesson.teaching_family.ha_zone_entity_id)
    if getattr(lesson, "teaching_group_id", None):
        return norm(lesson.group_ha_zone)
    if lesson.student_id:
        student = lesson.student
        family = getattr(student, "family", None)
        if family is not None:
            return norm(family.ha_zone_entity_id)
        return norm(student.user.get_full_name())
    return norm(lesson.guest_name)


def zone_for(lesson, zones):
    name = subject(lesson)
    matches = zones.get(name, []) if name else []
    if name.startswith("zone."):
        matches = list({zone for values in zones.values() for zone in values if norm(zone[0]) == name})
    return matches[0] if len(matches) == 1 else None


def matching(state, zone):
    return state not in INVALID and state in {norm(zone[1]), norm(zone[0]), norm(zone[0][5:])}


def window(lesson):
    return lesson.scheduled_start - TOLERANCE, lesson.scheduled_end + TOLERANCE


def allocate(rows, lessons, zones, full=False):
    """Allocate zone intervals once; split overlaps at actual scheduled boundaries.
    Full statistics assign each segment to nearest plausible lesson, even beyond its window.
    """
    output = defaultdict(list)
    def bounds(lesson):
        return window(lesson) if full else (lesson.scheduled_start, lesson.scheduled_end)
    mapped = [(lesson, zone_for(lesson, zones)) for lesson in lessons]
    for left, right, state in rows:
        candidates = [(lesson, zone) for lesson, zone in mapped
                      if zone and matching(state, zone)
                      and max(left, bounds(lesson)[0]) < min(right, bounds(lesson)[1])]
        if not candidates:
            continue
        cuts = {left, right}
        for lesson, _ in candidates:
            for cut in (*window(lesson), lesson.scheduled_start, lesson.scheduled_end):
                if left < cut < right:
                    cuts.add(cut)
        cuts = sorted(cuts)
        for a, b in zip(cuts, cuts[1:]):
            mid = a + (b-a)/2
            eligible = [lesson for lesson, _ in candidates if full or lesson.scheduled_start <= mid < lesson.scheduled_end]
            if not eligible:
                continue
            def distance(lesson):
                return max((lesson.scheduled_start-mid).total_seconds(),
                           (mid-lesson.scheduled_end).total_seconds(), 0)
            # An overlapping calendar booking is ambiguous, not evidence for either lesson.
            if not full and len(eligible) > 1:
                continue
            eligible.sort(key=lambda lesson: (distance(lesson), lesson.scheduled_start, str(lesson.pk)))
            output[eligible[0].pk].append((a,b))
    return output


def seconds(parts):
    return int(sum((b-a).total_seconds() for a,b in parts))


def required_seconds(lesson):
    # Integer ceiling of two thirds; avoid floating point boundary errors.
    duration = (lesson.scheduled_end - lesson.scheduled_start).total_seconds()
    import math
    return max(1, math.ceil(duration * 2 / 3))


def confirmed_departure(rows, now, zone, current):
    """Require a continuous, known absence and an agreeing current tracker state."""
    if current is None or current in INVALID or matching(current, zone) or not rows:
        return False
    cutoff = now - DEPARTURE_CONFIRMATION
    cursor = now
    for start, end, state in reversed(rows):
        if end < cursor or state in INVALID or matching(state, zone):
            return False
        cursor = min(cursor, start)
        if cursor <= cutoff:
            return True
    return False


def attendance_decision(lesson, now, valid, amount, present):
    if now >= lesson.scheduled_end:
        if not valid:
            return None
        return "completed" if amount >= required_seconds(lesson) else "no_show"
    if now >= lesson.scheduled_start and present:
        return "in_progress"
    return None


def teacher_scope(studio):
    # A single configured tracker belongs to the owner/only active teacher.
    ids = list(studio.teachers.filter(is_active=True).values_list("pk", "user_id"))
    own = [pk for pk, uid in ids if uid == studio.owner_id]
    return own[0] if own else (ids[0][0] if len(ids) == 1 else None)


def lessons_for(studio, activation):
    teacher = teacher_scope(studio)
    return Lesson.objects.filter(studio=studio, teacher_id=teacher,
        scheduled_start__gte=activation, is_online=False).filter(
        Q(student__isnull=False) | ~Q(guest_name="") | Q(teaching_family__isnull=False) | Q(teaching_group__isnull=False)).select_related("student__user", "student__family", "teaching_family", "teaching_group")


@contextmanager
def locked(job):
    if connection.vendor != "postgresql":
        yield True
        return
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_try_advisory_lock(%s, %s)", [74321, job])
        acquired = cursor.fetchone()[0]
    try:
        yield acquired
    finally:
        if acquired:
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_advisory_unlock(%s, %s)", [74321, job])


def update_live(lesson, zone, tracker, current, rows, assigned, now):
    low, high = window(lesson)
    parts = assigned.get(lesson.pk, [])
    amount = seconds(parts)
    start = lesson.scheduled_start
    end = min(now, lesson.scheduled_end)
    valid = (end > start and bool(rows) and rows[0][0] <= start
             and rows[-1][1] >= end and not any(state in INVALID for a,b,state in rows
                                               if a < end and b > start))
    present = current is not None and matching(current, zone)
    with transaction.atomic():
        obj = Lesson.objects.select_for_update().get(pk=lesson.pk)
        if (obj.scheduled_start != lesson.scheduled_start or obj.scheduled_end != lesson.scheduled_end
                or obj.student_id != lesson.student_id or obj.guest_name != lesson.guest_name
                or obj.teaching_family_id != lesson.teaching_family_id or obj.teaching_group_id != lesson.teaching_group_id
                or obj.group_ha_zone != lesson.group_ha_zone or obj.status == "cancelled"):
            return
        info = dict(obj.ha_attendance or {})
        previous_status = obj.status
        previous_watch = obj.ha_watch_active
        first_check = not info.get("checked_at")
        info.update(zone=zone[0], zone_name=zone[1], tracker=tracker, checked_at=iso(now),
                    present=present, required_seconds=required_seconds(lesson),
                    attendance_rule="two_thirds_scheduled_window")
        if rows and not obj.ha_finalized_at:
            info["attendance_seconds"] = amount
            info["arrival"] = iso(parts[0][0]) if parts else None
            info["departure"] = iso(parts[-1][1]) if parts and not present else None
        if not obj.ha_finalized_at:
            info["error"] = "" if valid else "Standortverlauf unvollständig"
            if now >= high:
                info["final_attempted_at"] = iso(now)
        obj.ha_attendance = info
        # Continue observing a matching visit beyond the deadline until departure.
        if present and now >= low and (now <= high + timedelta(minutes=4) or obj.ha_watch_active):
            obj.ha_watch_active = True
        elif current is not None and current not in INVALID:
            obj.ha_watch_active = False
        if not obj.ha_manual_override and not obj.ha_finalized_at and obj.status in {"scheduled", "in_progress"}:
            decision = attendance_decision(obj, now, valid, amount, present)
            # A departure only ends the provisional live display. The scheduled
            # deadline still determines credit; a return can resume live status.
            if (decision is None and obj.status == "in_progress"
                    and obj.scheduled_start <= now < obj.scheduled_end and valid
                    and now - obj.scheduled_start >= DEPARTURE_CONFIRMATION
                    and confirmed_departure(rows, now, zone, current)):
                decision = "scheduled"
            if now >= high and not valid:
                # Missing/ambiguous evidence must not count as a pupil absence.
                info["tracking_review_required"] = True
            if decision:
                info.pop("tracking_review_required", None)
                obj.status = decision
                if decision == "completed":
                    info.pop("review_required", None)
                if decision == "no_show" and (
                    (obj.lesson_type in ("private", "makeup") and obj.student_id and not obj.band_id)
                    or obj.teaching_family_id or obj.teaching_group_id
                ):
                    # The teacher's presence is measured once per appointment;
                    # individual group attendance and quota need explicit review.
                    info["absence_review_required"] = True
                if decision in {"completed", "no_show"}:
                    obj.ha_finalized_at = now
                if decision == "completed":
                    obj.actual_start = parts[0][0]
                    obj.actual_end = parts[-1][1]
        obj.save(update_fields=["ha_attendance","ha_watch_active","ha_finalized_at",
                                "status","actual_start","actual_end","updated_at"])
        details = dict(studio=str(obj.studio_id), lesson=str(obj.pk), zone=zone[1],
                       tracker=tracker, scheduled_start=iso(obj.scheduled_start),
                       scheduled_end=iso(obj.scheduled_end), previous_status=previous_status,
                       status=obj.status, present=present, history_valid=valid,
                       attendance_seconds=info.get("attendance_seconds"), required_seconds=required_seconds(obj),
                       arrival=info.get("arrival"), departure=info.get("departure"),
                       watch_active=obj.ha_watch_active, manual_override=obj.ha_manual_override,
                       finalized=bool(obj.ha_finalized_at))
        def emit():
            if first_check:
                event("recording_started", **details, window_start=iso(low), window_end=iso(high))
            event("attendance_checked", **details)
            if previous_status != obj.status:
                event("status_changed", **details,
                      reason={"in_progress": "zone_present", "completed": "threshold_reached",
                              "no_show": "threshold_not_reached_at_deadline",
                               "scheduled": "zone_departure_confirmed"}.get(obj.status, "status_update"))
            if previous_watch != obj.ha_watch_active:
                event("zone_watch_started" if obj.ha_watch_active else "zone_watch_stopped", **details)
            if now >= high and not valid and not obj.ha_finalized_at:
                event("finalization_deferred", **details, reason="invalid_history")
        transaction.on_commit(emit)


def mark_tracking_review(lesson, now, error):
    if now < window(lesson)[1]:
        return
    with transaction.atomic():
        obj = Lesson.objects.select_for_update().get(pk=lesson.pk)
        if (obj.ha_manual_override or obj.ha_finalized_at or obj.status not in ("scheduled", "in_progress")
                or obj.scheduled_start != lesson.scheduled_start or obj.scheduled_end != lesson.scheduled_end):
            return
        info = dict(obj.ha_attendance or {})
        info.update(tracking_review_required=True, error=error, checked_at=iso(now),
                    final_attempted_at=iso(now))
        obj.ha_attendance = info
        obj.ha_watch_active = False
        obj.save(update_fields=["ha_attendance", "ha_watch_active", "updated_at"])


def recover_legacy_group_reviews(base, now):
    # Old worker deliberately finalized group no-shows while leaving status
    # scheduled. Recover only its exact marker and measured short attendance.
    candidates = base.filter(
        Q(teaching_family__isnull=False) | Q(teaching_group__isnull=False),
        status="scheduled", scheduled_end__lte=now, ha_finalized_at__isnull=False,
        ha_manual_override=False, ha_attendance__review_required=True,
        ha_attendance__error="Gruppentermin: Mindestanwesenheit nicht erreicht")
    for pk in candidates.values_list("pk", flat=True):
        with transaction.atomic():
            obj = candidates.select_for_update(of=("self",)).filter(pk=pk).first()
            if obj is None:
                continue
            info = dict(obj.ha_attendance or {})
            amount = info.get("attendance_seconds")
            if type(amount) is not int or not 0 <= amount < required_seconds(obj):
                continue
            info.pop("review_required", None)
            info["error"] = ""
            info["absence_review_required"] = True
            obj.status = "no_show"
            obj.ha_attendance = info
            obj.save(update_fields=["status", "ha_attendance", "updated_at"])
            transaction.on_commit(lambda pk=pk: event("legacy_group_review_recovered", lesson=str(pk),
                previous_status="scheduled", status="no_show", finalized=True))


def live_studio(studio, activation, now, only=None):
    base = lessons_for(studio, activation)
    if not only:
        recover_legacy_group_reviews(base, now)
        # An interrupted or formerly failed final attempt must not leave an
        # expired appointment silently scheduled. Recent unattempted lessons
        # still get the normal historical recovery below.
        unresolved = base.filter(scheduled_end__lt=now-TOLERANCE-timedelta(minutes=4),
            status__in=["scheduled", "in_progress"], ha_finalized_at__isnull=True,
            ha_manual_override=False).filter(
                Q(ha_attendance__has_key="final_attempted_at") | Q(scheduled_end__lt=now-timedelta(days=2))
            ).exclude(ha_attendance__has_key="tracking_review_required")
        for lesson in unresolved:
            mark_tracking_review(lesson, now, (lesson.ha_attendance or {}).get("error") or "Trackingauswertung fehlt")
    # No HA request without a real lesson window or an already tracked visit.
    qs = base.filter(Q(scheduled_start__lte=now+TOLERANCE,
                       scheduled_end__gte=now-TOLERANCE-timedelta(minutes=4),
                       status__in=["scheduled","in_progress"], ha_finalized_at__isnull=True,
                       ha_manual_override=False)
                     | Q(ha_watch_active=True)).exclude(status="cancelled")
    if only:
        qs = base.filter(pk=only).exclude(status="cancelled")
    selected = list(qs)
    if not only:
        # One historical recovery attempt for recently missed deadlines; no perpetual polling.
        overdue = base.filter(scheduled_end__lt=now-TOLERANCE-timedelta(minutes=4),
            scheduled_end__gte=now-timedelta(days=2), status__in=["scheduled","in_progress"],
            ha_finalized_at__isnull=True, ha_manual_override=False).exclude(
                ha_attendance__has_key="final_attempted_at")
        seen = {l.pk for l in selected}
        recovery = [l for l in overdue if l.pk not in seen]
        # Reserve the one-time recovery attempt before contacting HA, including outages.
        for lesson in recovery:
            with transaction.atomic():
                obj = Lesson.objects.select_for_update().get(pk=lesson.pk)
                info = dict(obj.ha_attendance or {})
                info["final_attempted_at"] = iso(now)
                obj.ha_attendance = info
                obj.save(update_fields=["ha_attendance", "updated_at"])
        selected.extend(recovery)
    if not selected:
        return
    event("live_poll_started", studio=str(studio.pk), candidate_count=len(selected),
          source="manual" if only else "scheduled")
    try:
        ha = HA(studio.owner)
        zones, current = ha.states()
    except Exception:
        for lesson in selected:
            mark_tracking_review(lesson, now, "Home Assistant nicht verfügbar")
        raise
    for lesson in selected:
        if not zone_for(lesson, zones):
            event("zone_missing_or_ambiguous", studio=str(studio.pk), lesson=str(lesson.pk),
                  scheduled_start=iso(lesson.scheduled_start), scheduled_end=iso(lesson.scheduled_end))
            with transaction.atomic():
                obj = Lesson.objects.select_for_update().get(pk=lesson.pk)
                info = dict(obj.ha_attendance or {})
                info.update(error="Keine eindeutige Unterrichtszone gefunden", checked_at=iso(now))
                if now >= window(lesson)[1]:
                    info["final_attempted_at"] = iso(now)
                    if not obj.ha_manual_override and not obj.ha_finalized_at and obj.status in ("scheduled", "in_progress"):
                        info["tracking_review_required"] = True
                obj.ha_attendance = info
                obj.ha_watch_active = False
                obj.save(update_fields=["ha_attendance","ha_watch_active","updated_at"])
    selected = [lesson for lesson in selected if zone_for(lesson, zones)]
    if not selected:
        event("live_poll_finished", studio=str(studio.pk), reason="no_matching_zones")
        return
    # Include the final polling tick after the tolerance expires (scheduler jitter).
    start = min(window(l)[0] for l in selected)
    end = now
    related = list(base.filter(scheduled_start__lt=end+TOLERANCE,
                   scheduled_end__gt=start-TOLERANCE).exclude(status="cancelled"))
    rows = []
    if end > start and any(not l.ha_finalized_at and not l.ha_manual_override for l in selected):
        try:
            rows = ha.history(start, end)
            event("history_received", studio=str(studio.pk), history_start=iso(start),
                  history_end=iso(end), interval_count=len(rows))
        except Exception as exc:
            event("history_failed", studio=str(studio.pk), history_start=iso(start),
                  history_end=iso(end), error_type=type(exc).__name__, http_status=getattr(exc, "code", None))
            LOG.warning("HA history unavailable for studio %s", studio.pk)
    assigned = allocate(rows, related, zones)
    for lesson in selected:
        zone = zone_for(lesson, zones)
        # Overlapping bookings for the same tracker cannot be reliably attributed.
        conflict = any(other.pk != lesson.pk
                       and other.scheduled_start < lesson.scheduled_end
                       and other.scheduled_end > lesson.scheduled_start
                       for other in related)
        if conflict:
            event("calendar_overlap", studio=str(studio.pk), lesson=str(lesson.pk))
        update_live(lesson, zone, ha.tracker, current, [] if conflict else rows, assigned, now)
    watch_count = base.filter(ha_watch_active=True).exclude(status="cancelled").count()
    check_count = base.filter(scheduled_start__lte=now+TOLERANCE,
                              scheduled_end__gte=now-TOLERANCE-timedelta(minutes=4),
                              status__in=["scheduled","in_progress"], ha_finalized_at__isnull=True,
                              ha_manual_override=False).count()
    event("live_poll_finished", studio=str(studio.pk), remaining_watch_count=watch_count,
          remaining_check_count=check_count,
          reason="idle_after_poll" if not watch_count and not check_count else "monitoring_continues")


def run_live(activated_at):
    activation = stamp(activated_at)
    now = timezone.now()
    with locked(1) as acquired:
        if not acquired:
            return
        for studio in Studio.objects.select_related("owner"):
            try:
                live_studio(studio, activation, now)
            except Exception as exc:
                event("live_poll_failed", studio=str(studio.pk), error_type=type(exc).__name__,
                      http_status=getattr(exc, "code", None))
                LOG.warning("HA live check failed for studio %s", studio.pk)


def run_nightly(activated_at):
    now = timezone.now()
    local = now.astimezone(LOCAL)
    # Called on both possible UTC equivalents of 03:00 (DST); only one queries HA.
    if local.hour != 3:
        return
    activation = stamp(activated_at)
    day = local.date() - timedelta(days=1)
    start = max(activation, datetime.combine(day, time.min, LOCAL))
    end = datetime.combine(local.date(), time.min, LOCAL)
    if start >= end:
        return
    event("nightly_started", statistics_day=day.isoformat())
    with locked(2) as acquired:
        if not acquired:
            return
        for studio in Studio.objects.select_related("owner"):
            try:
                base = lessons_for(studio, activation).exclude(status="cancelled")
                lessons = list(base.filter(Q(scheduled_start__gte=start, scheduled_start__lt=end)
                    | Q(scheduled_start__gte=start-timedelta(days=7), scheduled_start__lt=start,
                        ha_attendance__statistics_pending=True)))
                lessons = [l for l in lessons if (l.ha_attendance or {}).get("statistics_pending")
                    or (l.ha_attendance or {}).get("statistics_day") != l.scheduled_start.astimezone(LOCAL).date().isoformat()]
                if not lessons:
                    continue
                event("nightly_poll_started", studio=str(studio.pk), candidate_count=len(lessons),
                      statistics_day=day.isoformat())
                ha = HA(studio.owner)
                zones, _ = ha.states()
                # Include post-midnight departure up to the nightly run.
                history_start = min(start, min(window(l)[0] for l in lessons))
                related = list(base.filter(scheduled_start__lt=now+TOLERANCE,
                    scheduled_end__gt=history_start-TOLERANCE))
                rows = ha.history(history_start, now)
                assigned = allocate(rows, related, zones, full=True)
                if any(state in INVALID for _,_,state in rows):
                    event("nightly_deferred", studio=str(studio.pk), reason="invalid_history",
                          statistics_day=day.isoformat())
                    continue
                for lesson in lessons:
                    if not zone_for(lesson, zones):
                        continue
                    parts = assigned.get(lesson.pk, [])
                    with transaction.atomic():
                        obj = Lesson.objects.select_for_update().get(pk=lesson.pk)
                        info = dict(obj.ha_attendance or {})
                        info.update(statistics_day=lesson.scheduled_start.astimezone(LOCAL).date().isoformat(),
                                    statistics_pending=bool(parts and parts[-1][1] == now),
                                    total_seconds=seconds(parts),
                                    total_arrival=iso(parts[0][0]) if parts else None,
                                    total_departure=iso(parts[-1][1]) if parts and parts[-1][1] < now else None)
                        obj.ha_attendance = info
                        obj.save(update_fields=["ha_attendance","updated_at"])
                    event("nightly_result", studio=str(studio.pk), lesson=str(lesson.pk),
                          zone=zone_for(lesson, zones)[1], statistics_day=info["statistics_day"],
                          total_seconds=info["total_seconds"], total_arrival=info["total_arrival"],
                          total_departure=info["total_departure"], statistics_pending=info["statistics_pending"])
            except Exception as exc:
                event("nightly_failed", studio=str(studio.pk), error_type=type(exc).__name__,
                      http_status=getattr(exc, "code", None))
                LOG.warning("HA nightly statistics failed for studio %s", studio.pk)
    event("nightly_finished", statistics_day=day.isoformat())
