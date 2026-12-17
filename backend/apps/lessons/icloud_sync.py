"""Bidirectional iCloud CalDAV synchronization for MUSart teaching lessons.

One iCloud VEVENT UID maps to a series and one RECURRENCE-ID maps to one
lesson. Initial imports never send email; only committed changes to an
existing scheduled occurrence can generate optional shift mail.
"""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone as utc_timezone
from hashlib import sha256
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import json
import re
import uuid

from dateutil.rrule import rrulestr
from django.db import connection, transaction
from django.db.models import Q
from django.utils import timezone
from icalendar import Calendar, Event

from apps.core.models import Student, Teacher, User, Family, TeachingGroup
from apps.core.views.icloud_calendar import (
    ICloudSetupError, _allowed_calendar_url, _connect, _credentials, _discover,
    _settings,
)
from apps.lessons.icloud_notes import (
    common_instrument, format_notes, group_source, normal, parse_group_notes, single_notes, source_titles,
)
from apps.lessons.group_titles import group_title, lesson_group_title
from apps.lessons.models import (
    ICloudCalendarOccurrence, ICloudCalendarSeries, Lesson, LessonParticipant,
)

WINDOW_BEFORE = 35
WINDOW_AFTER = 370
LOCAL_TZ = ZoneInfo("Europe/Berlin")
COMPLETED_STATUSES = {"completed", "in_progress", "no_show"}


def _dt(value):
    """Return an aware datetime; all-day calendar items are not lessons."""
    if not isinstance(value, datetime):
        return None
    if timezone.is_naive(value):
        return timezone.make_aware(value, LOCAL_TZ)
    return value


def _key(value):
    return _dt(value).astimezone(utc_timezone.utc).replace(microsecond=0).isoformat()


def _raw(value):
    return value.decode("utf-8") if isinstance(value, bytes) else str(value)


def _hash(value):
    return sha256(value.encode("utf-8")).hexdigest()


def _lesson_signature(lesson, *, legacy=False, include_online=True, times=None):
    start, end = times if times is not None else (lesson.scheduled_start, lesson.scheduled_end)
    values = [
        start.astimezone(utc_timezone.utc).isoformat(),
        end.astimezone(utc_timezone.utc).isoformat(),
        lesson.status, lesson.location or "", lesson.summary or "",
        str(lesson.student_id or ""), str(lesson.teacher_id),
    ]
    # Preserve existing signatures for regular students so introducing guest
    # fields does not make every old appointment look locally modified.
    if lesson.guest_name or lesson.guest_address:
        values.extend([lesson.guest_name or "", lesson.guest_address or ""])
    if lesson.teaching_family_id or lesson.teaching_group_id:
        values.extend([str(lesson.teaching_family_id or ""), str(lesson.teaching_group_id or ""),
                       lesson.group_ha_zone, lesson.group_name_snapshot])
        if not legacy:
            values.append(sorted((str(p.student_id), p.instrument_snapshot, p.first_name_snapshot)
                                 for p in lesson.participants.all()))
    if include_online:
        values.append(bool(lesson.is_online))
    return _hash(json.dumps(values, ensure_ascii=False))


def _signature_matches(link, *, times=None):
    lesson = link.lesson
    return bool(lesson and link.synced_signature and (
        link.synced_signature == _lesson_signature(lesson, times=times) or
        link.synced_signature == _lesson_signature(lesson, legacy=True, times=times) or
        link.synced_signature == _lesson_signature(lesson, include_online=False, times=times) or
        link.synced_signature == _lesson_signature(lesson, legacy=True, include_online=False, times=times)))


def group_snapshot(lesson):
    if not (lesson.teaching_family_id or lesson.teaching_group_id):
        return {}
    return {"family":str(lesson.teaching_family_id or ""), "group":str(lesson.teaching_group_id or ""),
            "name":lesson.group_name_snapshot, "zone":lesson.group_ha_zone, "is_online":lesson.is_online, "online_meeting_url":lesson.online_meeting_url,
            "members":[{"id":str(p.student_id),"name":p.name_snapshot,"first_name":p.first_name_snapshot,"instrument":p.instrument_snapshot} for p in lesson.participants.all()]}


def group_fields(series, booking=None):
    booking = series.group_booking if booking is None else booking
    if not booking:
        return {}
    family = Family.objects.filter(pk=booking["family"],studio=series.studio).first() if booking["family"] else None
    group = TeachingGroup.objects.filter(pk=booking["group"],studio=series.studio).first() if booking["group"] else None
    if bool(family) == bool(group):
        raise ICloudSetupError("Ungültige Gruppen-Zuordnung.")
    ids = [m["id"] for m in booking["members"]]
    if len(ids)<2 or Student.objects.filter(studio=series.studio,pk__in=ids).count()!=len(ids):
        raise ICloudSetupError("Ungültige Gruppen-Teilnehmerliste.")
    return {"teaching_family":family,"teaching_group":group,"group_name_snapshot":booking["name"],
            "group_ha_zone":booking["zone"],"lesson_type":"group","is_online":booking.get("is_online",False),"online_meeting_url":booking.get("online_meeting_url","")}


def _description_for_lesson(lesson):
    if lesson.teaching_family_id or lesson.teaching_group_id:
        members = group_snapshot(lesson)["members"]
        instrument = common_instrument(members)
        if instrument:
            return format_notes(instrument, lesson.summary, members), True
    elif lesson.student_id and lesson.student.instrument:
        return format_notes(lesson.student.instrument, lesson.summary), True
    return lesson.summary or "", False


def _replace_group_members(lesson, booking):
    # Preserve individual attendance decisions on pupils who remain booked.
    existing = {str(p.student_id):p for p in lesson.participants.all()}
    members = booking["members"]
    ids = {m["id"] for m in members}
    if any(p.status != "inherit" for key,p in existing.items() if key not in ids):
        raise ICloudSetupError("Gruppentermin: Eine bereits individuell erfasste Teilnahme darf nicht entfernt werden.")
    lesson.participants.exclude(student_id__in=ids).delete()
    for member in members:
        p = existing.get(member["id"])
        attrs = {"name_snapshot": member["name"], "first_name_snapshot": member.get("first_name", ""),
                 "instrument_snapshot": member.get("instrument", "")}
        if p is None:
            LessonParticipant.objects.create(lesson=lesson, student_id=member["id"], **attrs)
        else:
            LessonParticipant.objects.filter(pk=p.pk).update(**attrs)


def _master_and_overrides(content):
    data = Calendar.from_ical(content.encode("utf-8") if isinstance(content, str) else content)
    events = [part for part in data.walk() if part.name == "VEVENT"]
    masters = [part for part in events if not part.get("RECURRENCE-ID")]
    if len(masters) != 1:
        raise ICloudSetupError("Kalendereintrag enthält keine eindeutige Terminserie.")
    master = masters[0]
    if not master.get("UID") or not master.get("DTSTART"):
        raise ICloudSetupError("Kalendereintrag enthält keine UID oder Startzeit.")
    return data, master, {
        _key(part["RECURRENCE-ID"].dt): part
        for part in events if part.get("RECURRENCE-ID") and _dt(part["RECURRENCE-ID"].dt)
    }


def _expand(content, now=None, *, low=None, high=None, historical_wall_clock=False):
    _, master, overrides = _master_and_overrides(content)
    start = _dt(master["DTSTART"].dt)
    if start is None:
        return []
    end = _dt(master["DTEND"].dt) if master.get("DTEND") else None
    duration = (end - start) if end else timedelta(minutes=45)
    if duration <= timedelta(0):
        return []
    now = now or timezone.now()
    low = low if low is not None else now - timedelta(days=WINDOW_BEFORE)
    high = high if high is not None else now + timedelta(days=WINDOW_AFTER)
    original_starts = []
    rule = master.get("RRULE")
    if rule:
        recurrence_start = start
        if historical_wall_clock:
            # icalendar 5 decodes TZID into a localized pytz datetime.
            # dateutil repeats its fixed initial UTC offset across DST changes.
            # Use the named IANA zone instead so recurring local times and
            # recurrence IDs/EXDATEs agree with Apple's actual occurrences.
            # Keep this opt-in until existing live-sync recurrence IDs have
            # been audited: changing their keys can orphan linked lessons.
            zone_name = getattr(start.tzinfo, "zone", None)
            if not zone_name:
                zone_name = master["DTSTART"].params.get("TZID")
            if zone_name:
                try:
                    recurrence_start = start.astimezone(ZoneInfo(str(zone_name)))
                except (ZoneInfoNotFoundError, ValueError):
                    # Custom VTIMEZONE definitions may not exist in IANA.
                    pass
        recurrence = rrulestr(_raw(rule.to_ical()), dtstart=recurrence_start)
        original_starts = list(recurrence.between(low, high, inc=True))
    elif low <= start <= high:
        original_starts = [start]

    for rdate in master.get("RDATE", []) if isinstance(master.get("RDATE"), list) else ([master.get("RDATE")] if master.get("RDATE") else []):
        original_starts += [_dt(v.dt) for v in rdate.dts if _dt(v.dt) and low <= _dt(v.dt) <= high]

    excluded = set()
    ex = master.get("EXDATE", [])
    for item in ex if isinstance(ex, list) else ([ex] if ex else []):
        excluded.update(_key(v.dt) for v in item.dts if _dt(v.dt))

    result = {}
    for original in original_starts:
        rid = _key(original)
        override = overrides.get(rid)
        candidate = override or master
        # The master's DTSTART/DTEND define only the FIRST occurrence.
        # Every following instance uses the RRULE-generated start plus
        # the master duration, unless that instance has an override.
        changed_start = (
            _dt(override["DTSTART"].dt)
            if override is not None and override.get("DTSTART")
            else original
        )
        changed_end = (
            _dt(override["DTEND"].dt)
            if override is not None and override.get("DTEND")
            else changed_start + duration
        )
        cancelled = rid in excluded or _raw(candidate.get("STATUS", "")).upper() == "CANCELLED"
        result[rid] = {
            "rid": rid, "start": changed_start, "end": changed_end,
            "cancelled": cancelled,
            "title": _raw(candidate.get("SUMMARY", master.get("SUMMARY", ""))),
            "location": _raw(candidate.get("LOCATION", master.get("LOCATION", ""))),
            "description": _raw(candidate.get("DESCRIPTION", master.get("DESCRIPTION", ""))),
            "structured_notes": bool(candidate.get("X-STUDIOSYNC-NOTES-FORMAT", master.get("X-STUDIOSYNC-NOTES-FORMAT"))),
            "online_marker": candidate.get("X-STUDIOSYNC-ONLINE", master.get("X-STUDIOSYNC-ONLINE")),
        }

    # An exception can move a remote occurrence into this window even if its
    # original timestamp is outside the master expansion window.
    for rid, override in overrides.items():
        if rid in result:
            continue
        altered = _dt(override["DTSTART"].dt) if override.get("DTSTART") else None
        if altered and low <= altered <= high:
            altered_end = _dt(override["DTEND"].dt) if override.get("DTEND") else altered + duration
            result[rid] = {
                "rid": rid, "start": altered, "end": altered_end,
                "cancelled": rid in excluded or _raw(override.get("STATUS", "")).upper() == "CANCELLED",
                "title": _raw(override.get("SUMMARY", master.get("SUMMARY", ""))),
                "location": _raw(override.get("LOCATION", master.get("LOCATION", ""))),
                "description": _raw(override.get("DESCRIPTION", master.get("DESCRIPTION", ""))),
                "structured_notes": bool(override.get("X-STUDIOSYNC-NOTES-FORMAT", master.get("X-STUDIOSYNC-NOTES-FORMAT"))),
                "online_marker": override.get("X-STUDIOSYNC-ONLINE", master.get("X-STUDIOSYNC-ONLINE")),
            }
    return [result[key] for key in sorted(result)]


def _student_from_title(studio, title):
    """Link only unambiguous full names, never fuzzy surname-only matches."""
    folded = title.casefold()
    matches = []
    for student in Student.objects.filter(studio=studio, is_active=True).select_related("user"):
        name = student.user.get_full_name().strip()
        if name and re.search(r"(?<!\w)" + re.escape(name.casefold()) + r"(?!\w)", folded):
            matches.append(student)
    return matches[0] if len(matches) == 1 else None


def _default_teacher(studio):
    qs = Teacher.objects.filter(studio=studio).select_related("user")
    return (qs.filter(user__first_name__iexact="Peter", user__last_name__iexact="Sartori").first()
            or qs.first())


def _resolve_student(series, master):
    if series.student_id:
        return series.student
    student_id = _raw(master.get("X-STUDIOSYNC-STUDENT-ID", "")).strip()
    if student_id:
        return Student.objects.filter(pk=student_id, studio=series.studio).first()
    return _student_from_title(series.studio, series.title)


def _conflict(lesson, student, teacher, start, end, participant_ids=()):
    """Return the actual blocking lesson, not only a boolean.

    Any overlapping lesson with the same teacher OR student is a collision.
    Exclude the exact linked lesson being updated.
    """
    overlapping = Lesson.objects.filter(
        studio=teacher.studio, status__in=["scheduled", "in_progress"],
        scheduled_start__lt=end, scheduled_end__gt=start,
    ).filter(Q(teacher=teacher) | (Q(student=student)|Q(participants__student=student) if student else Q(pk__isnull=True)) | Q(student_id__in=participant_ids) | Q(participants__student_id__in=participant_ids)).distinct()
    if lesson is not None:
        overlapping = overlapping.exclude(pk=lesson.pk)
    return overlapping.select_related(
        "teacher__user", "student__user", "band"
    ).order_by("scheduled_start").first()


def _collision_detail(series, incoming, blocking):
    """Show both calendar times, the actual blocking student and lesson ID."""
    start = timezone.localtime(incoming["start"], LOCAL_TZ)
    end = timezone.localtime(incoming["end"], LOCAL_TZ)
    existing_start = timezone.localtime(blocking.scheduled_start, LOCAL_TZ)
    existing_end = timezone.localtime(blocking.scheduled_end, LOCAL_TZ)
    other_name = (
        blocking.student.user.get_full_name()
        if blocking.student_id else
        blocking.band.name if blocking.band_id else "Sonstiger Unterrichtstermin"
    )
    cause = (
        "Lehrkraft bereits belegt"
        if blocking.teacher_id == series.teacher_id
        else "Schüler bereits belegt"
    )
    return (
        f"Terminkollision: iCloud \"{incoming['title']}\" "
        f"{start:%d.%m.%Y} {start:%H:%M}–{end:%H:%M} Uhr; "
        f"StudioSync \"{other_name}\" "
        f"{existing_start:%d.%m.%Y} "
        f"{existing_start:%H:%M}–{existing_end:%H:%M} Uhr "
        f"({cause}, Termin-ID {blocking.pk})."
    )


def _set_error(series, message):
    series.last_error = message
    series.save(update_fields=["last_error", "updated_at"])


def _cancel_icloud_deleted_occurrence(link, stats):
    """Preserve a remotely deleted appointment in StudioSync as red/cancelled.

    Retain the Lesson and its stable iCloud link so a future poll cannot
    re-export the removed VEVENT. Never alter documented or paid attendance.
    """
    lesson = link.lesson
    if lesson is None:
        return False
    if lesson.is_paid or lesson.status in COMPLETED_STATUSES:
        return False
    if lesson.status != "cancelled":
        Lesson.objects.filter(pk=lesson.pk).update(
            status="cancelled", cancelled_at=timezone.now()
        )
        lesson.status = "cancelled"
        stats["cancelled"] = stats.get("cancelled", 0) + 1
    link.synced_signature = _lesson_signature(lesson)
    link.save(update_fields=["synced_signature", "updated_at"])
    return True


def _previous_remote_occurrences(previous_data, master, *, now):
    """Previous effective Apple occurrences and recurrence-rule agreement."""
    if not previous_data:
        return {}, False
    try:
        _, previous_master, _ = _master_and_overrides(previous_data)
        assignment_keys = ("X-STUDIOSYNC-STUDENT-ID", "X-STUDIOSYNC-TEACHER-ID",
                           "X-STUDIOSYNC-GROUP-BOOKING", "X-STUDIOSYNC-GUEST-NAME",
                           "X-STUDIOSYNC-GUEST-ADDRESS")
        if any(master.get(key) != previous_master.get(key) for key in assignment_keys):
            return {}, False
        same_rules = all(master.get(key) == previous_master.get(key)
                         for key in ("RRULE", "RDATE", "EXDATE"))
        return {event["rid"]: event for event in _expand(previous_data, now=now)}, same_rules
    except (ICloudSetupError, ValueError, TypeError):
        return {}, False


def _same_remote_move(link, previous, incoming):
    """Both calendars independently moved this occurrence to the same slot.

    Compare the aware datetimes (not their timezone representation) and
    require every other effective Apple field to remain unchanged.
    """
    lesson = link.lesson
    if not previous or not incoming or not lesson or lesson.status != "scheduled":
        return False
    if previous["cancelled"] or incoming["cancelled"]:
        return False
    before = (previous["start"], previous["end"])
    after = (incoming["start"], incoming["end"])
    return (
        before != after
        and after == (lesson.scheduled_start, lesson.scheduled_end)
        and {k: v for k, v in previous.items() if k not in ("start", "end")}
        == {k: v for k, v in incoming.items() if k not in ("start", "end")}
    )


def _import_series(user, studio, calendar_url, remote_event, stats):
    raw = _raw(remote_event.data)
    _, master, _ = _master_and_overrides(raw)
    uid = str(master["UID"])
    remote_url = str(remote_event.url)
    _allowed_calendar_url(remote_url)

    series, made = ICloudCalendarSeries.objects.get_or_create(
        user=user, calendar_url=calendar_url, uid=uid,
        defaults={"studio": studio, "remote_url": remote_url}
    )
    # Lock existing linked lessons before deciding whether local or remote edits win.
    list(Lesson.objects.select_for_update().filter(icloud_occurrence__series=series).order_by("pk").values_list("pk", flat=True))
    previous_standalone = False
    if not made and series.ical_data:
        try:
            _, old_master, old_overrides = _master_and_overrides(series.ical_data)
            previous_standalone = not (old_master.get("RRULE") or old_master.get("RDATE") or old_overrides)
        except (ICloudSetupError, ValueError, TypeError):
            pass
    remote_hash = _hash(raw)
    remote_is_unchanged = not made and remote_hash == series.remote_hash and not series.last_error
    dirty = [
        entry for entry in series.occurrences.select_related("lesson")
        if entry.lesson and entry.synced_signature and
        entry.lesson.status not in COMPLETED_STATUSES and
        not _signature_matches(entry)
    ]
    # A change in one occurrence must not conflict with a pending local
    # edit of another occurrence of the same UID. Compare both against
    # the last observed Apple state, using the same expansion window.
    locally_changed = set()
    if dirty:
        if not made and remote_hash == series.remote_hash:
            locally_changed = {entry.lesson_id for entry in dirty}
        else:
            now = timezone.now()
            incoming = {event["rid"]: event for event in _expand(raw, now=now)}
            previous, same_rules = _previous_remote_occurrences(
                series.ical_data, master, now=now
            ) if not made else ({}, False)
            unchanged = {
                rid for rid, event in previous.items()
                if same_rules and rid in incoming and event == incoming[rid]
            }
            conflicts = []
            for link in dirty:
                event = incoming.get(link.recurrence_id)
                if event and event["cancelled"]:
                    _cancel_icloud_deleted_occurrence(link, stats)
                elif link.recurrence_id in unchanged:
                    locally_changed.add(link.lesson_id)
                elif _same_remote_move(link, previous.get(link.recurrence_id), event):
                    old = previous[link.recurrence_id]
                    if not _signature_matches(link, times=(old["start"], old["end"])):
                        # Any additional local-only edits still need exporting;
                        # Apple changed only timing, and that timing now agrees.
                        locally_changed.add(link.lesson_id)
                    # Otherwise normal import acknowledges the already matching
                    # move, updates the signature and clears the old conflict.
                else:
                    conflicts.append(link)
            if conflicts:
                _set_error(series, "Konflikt: Termin wurde gleichzeitig in Apple und StudioSync geändert.")
                stats["conflicts"] += 1
                return series

    series.remote_url = remote_url
    series.ical_data = raw
    series.remote_hash = remote_hash
    series.title = _raw(master.get("SUMMARY", ""))[:500]
    series.location = _raw(master.get("LOCATION", ""))[:500]
    series.last_synced_at = timezone.now()
    series.last_error = ""
    if not series.teacher_id:
        teacher_id = _raw(master.get("X-STUDIOSYNC-TEACHER-ID", "")).strip()
        teacher = None
        if teacher_id:
            try:
                teacher = Teacher.objects.filter(pk=uuid.UUID(teacher_id), studio=studio).first()
            except ValueError:
                pass
        series.teacher = teacher or _default_teacher(studio)
    guest_marker = _raw(master.get("X-STUDIOSYNC-GUEST-NAME", "")).strip()
    guest_name = (
        _raw(master.get("SUMMARY", guest_marker)).strip()[:200]
        if guest_marker else ""
    )
    guest_address = (
        _raw(master.get("LOCATION", "")).strip()
        or _raw(master.get("X-STUDIOSYNC-GUEST-ADDRESS", "")).strip()
    )[:500]
    grouped = bool(series.group_booking)
    # A brand-new Apple event can identify a family or roster by its exact
    # title and the two human-readable note lines, without proprietary IDs.
    try:
        if not grouped and not guest_name and not series.student_id and not master.get("X-STUDIOSYNC-STUDENT-ID"):
            source = group_source(studio, series.title)
            if source:
                booking, _ = parse_group_notes(source, _raw(master.get("DESCRIPTION", "")), series.location)
                series.group_booking = booking
                grouped = True
        if not grouped and master.get("X-STUDIOSYNC-GROUP-BOOKING"):
            raise ICloudSetupError("Gruppentermin ohne eindeutige lokale Zuordnung.")
        fields = group_fields(series) if grouped else {}
        source = (fields.get("teaching_family") or fields.get("teaching_group")) if grouped else None
        structured_master = grouped and (series.group_booking.get("notes_format") or master.get("X-STUDIOSYNC-NOTES-FORMAT"))
        if grouped and not structured_master:
            # Legacy linked group events may receive the new notes directly
            # in Apple. Adopt only a complete, unambiguously valid format.
            try:
                if normal(series.title) in source_titles(source, series.group_booking["name"]):
                    booking, _ = parse_group_notes(source, _raw(master.get("DESCRIPTION", "")), series.location, series.group_booking)
                    series.group_booking = booking
                    structured_master = True
            except ICloudSetupError:
                pass
        if structured_master:
            if normal(series.title) not in source_titles(source, series.group_booking["name"]):
                raise ICloudSetupError("Gruppenwechsel eines bestehenden Termins bitte in StudioSync prüfen.")
            booking, _ = parse_group_notes(source, _raw(master.get("DESCRIPTION", "")), series.location, series.group_booking)
            series.group_booking = booking
    except ICloudSetupError as exc:
        series.save()
        _set_error(series, str(exc))
        stats["unassigned"] += 1
        return series
    participant_ids = [m["id"] for m in series.group_booking.get("members", [])]
    if grouped or guest_name:
        series.student = None
    elif not series.student_id:
        series.student = _resolve_student(series, master)
    series.save()
    if (not series.student_id and not guest_name and not grouped) or not series.teacher_id:
        _set_error(series, "Schüler zuordnen" if not series.student_id and not guest_name else "Keine Lehrkraft vorhanden")
        stats["unassigned"] += 1
        return series

    expected = _expand(raw)
    # A standalone VEVENT retains its UID when DTSTART changes.
    if previous_standalone and not master.get("RRULE") and not master.get("RDATE") and len(expected) == 1:
        target = expected[0]
        if not target["cancelled"]:
            links = list(series.occurrences.select_for_update().all())
            if len(links) == 1 and links[0].lesson_id and links[0].recurrence_id != target["rid"]:
                original = links[0]
                old_lesson = Lesson.objects.select_for_update().get(pk=original.lesson_id)
                if old_lesson.status == "scheduled" and not old_lesson.is_paid and not locally_changed:
                    original.recurrence_id = target["rid"]
                    original.save(update_fields=["recurrence_id", "updated_at"])
    present = set()
    collisions = []
    for entry in expected:
        rid, start, end = entry["rid"], entry["start"], entry["end"]
        present.add(rid)
        if not start or not end or start >= end:
            continue
        link, created = ICloudCalendarOccurrence.objects.get_or_create(
            series=series, recurrence_id=rid
        )
        lesson = link.lesson
        if entry["cancelled"]:
            # EXDATE / cancelled VEVENT: remove it from Apple, but retain the
            # StudioSync lesson, unchanged identity, and red cancelled status.
            _cancel_icloud_deleted_occurrence(link, stats)
            continue
        if (
            remote_is_unchanged
            and lesson is not None
            and link.synced_signature
            and _signature_matches(link)
        ):
            # Both copies already agree: don't rewrite an unrelated lesson's
            # status, cancellation details or timestamps on every full sync.
            current = _lesson_signature(lesson)
            if link.synced_signature != current:
                link.synced_signature = current
                link.save(update_fields=["synced_signature", "updated_at"])
            continue
        if not lesson and link.synced_signature:
            # A previously linked StudioSync lesson was deleted locally.
            # Do not recreate it on the next pull; export a cancelled exception.
            continue
        if lesson and lesson.status in COMPLETED_STATUSES:
            link.synced_signature = _lesson_signature(lesson)
            link.save(update_fields=["synced_signature", "updated_at"])
            continue
        if lesson and lesson.pk in locally_changed:
            continue
        entry_booking = series.group_booking
        entry_fields = fields
        entry_ids = participant_ids
        summary = entry["description"]
        if grouped and (structured_master or entry.get("structured_notes")):
            try:
                if normal(entry["title"]) not in source_titles(source, series.group_booking["name"]) | {normal(series.title)}:
                    raise ICloudSetupError("Gruppentermin: Abweichender Titel einer Serieninstanz.")
                previous = group_snapshot(lesson) if lesson else series.group_booking
                entry_booking, summary = parse_group_notes(source, summary, entry["location"], previous)
                entry_fields = group_fields(series, entry_booking)
                entry_ids = [m["id"] for m in entry_booking["members"]]
            except ICloudSetupError as exc:
                collisions.append(str(exc))
                stats["unassigned"] += 1
                continue
        elif not grouped and series.student_id:
            summary = single_notes(series.student, summary)
        if not lesson and not entry["cancelled"]:
            # Attach an existing local lesson before creating a new one.
            matching = None if grouped else Lesson.objects.filter(
                studio=studio, student=series.student, teacher=series.teacher,
                teaching_family__isnull=True, teaching_group__isnull=True,
                guest_name=guest_name, scheduled_start=start, scheduled_end=end,
            ).exclude(icloud_occurrence__isnull=False).first()
            if matching:
                lesson = matching
            else:
                blocking = _conflict(None, series.student, series.teacher, start, end, entry_ids)
                if blocking:
                    collisions.append(_collision_detail(series, entry, blocking))
                    stats["conflicts"] += 1
                    continue
                lesson = Lesson(
                    studio=studio, student=series.student, teacher=series.teacher,
                    guest_name=guest_name, guest_address=guest_address,
                    scheduled_start=start, scheduled_end=end, status="scheduled",
                    location=entry["location"][:200], summary=summary[:5000],
                    **(entry_fields if grouped else {"lesson_type":"private", "is_online": str(entry.get("online_marker")) == "1"}),
                )
                # Never call save(): that would send one email per imported lesson.
                with transaction.atomic():
                    Lesson.objects.bulk_create([lesson])
                    if grouped:
                        pupils = {str(p.pk):p for p in Student.objects.filter(studio=studio,pk__in=entry_ids).select_related("user")}
                        LessonParticipant.objects.bulk_create([LessonParticipant(lesson=lesson,student_id=m["id"],name_snapshot=m["name"],
                            first_name_snapshot=m.get("first_name",pupils[m["id"]].user.first_name),
                            instrument_snapshot=m.get("instrument",pupils[m["id"]].instrument)) for m in entry_booking["members"]])
                    link.lesson=lesson
                    link.save()
                stats["imported"] += 1
            link.lesson = lesson
        if lesson:
            if lesson.pk in locally_changed and lesson.status not in COMPLETED_STATUSES:
                # Remote event is unchanged. Do not undo a local move:
                # _push_changes will emit the matching RECURRENCE-ID override.
                continue
            if lesson.status in COMPLETED_STATUSES:
                # Accounting history is authoritative, not the calendar.
                link.synced_signature = _lesson_signature(lesson)
            else:
                blocking = (
                    _conflict(lesson, series.student, series.teacher, start, end, entry_ids if grouped else ())
                    if not entry["cancelled"] else None
                )
                if blocking:
                    collisions.append(_collision_detail(series, entry, blocking))
                    stats["conflicts"] += 1
                    continue
                changes = {
                    "scheduled_start": start, "scheduled_end": end,
                    "location": entry["location"][:200],
                    "summary": summary[:5000],
                    "guest_name": guest_name,
                    "guest_address": guest_address,
                    "status": "scheduled",
                }
                if not grouped and entry.get("online_marker") is not None:
                    changes["is_online"] = str(entry["online_marker"]) == "1"
                if grouped and (structured_master or entry.get("structured_notes")):
                    try:
                        _replace_group_members(lesson, entry_booking)
                    except ICloudSetupError as exc:
                        collisions.append(str(exc))
                        stats["unassigned"] += 1
                        continue
                    changes["group_ha_zone"] = entry_fields["group_ha_zone"]
                old_times = (lesson.scheduled_start, lesson.scheduled_end, lesson.status)
                Lesson.objects.filter(pk=lesson.pk).update(**changes)
                for key, value in changes.items():
                    setattr(lesson, key, value)
                link.synced_signature = _lesson_signature(lesson)
                from apps.lessons.shift_mail import queue_shift_mails
                queue_shift_mails(lesson, old_times)
        link.save()

    for link in series.occurrences.select_related("lesson"):
        if link.recurrence_id in present or not link.lesson:
            continue
        lesson = link.lesson
        if (timezone.now() - timedelta(days=WINDOW_BEFORE) <= lesson.scheduled_start
                <= timezone.now() + timedelta(days=WINDOW_AFTER)):
            # RRULE truncated in Apple: keep the occurrence as a red cancellation
            # in StudioSync, including its student and notes.
            _cancel_icloud_deleted_occurrence(link, stats)
    if collisions:
        shown = collisions[:5]
        if len(collisions) > 5:
            shown.append(f"... sowie {len(collisions) - 5} weitere Überschneidungen.")
        _set_error(series, "\n".join(shown))
    return series


def _postal_address(person):
    if person is None:
        return ""
    return ", ".join(part for part in (
        (person.address_line1 or "").strip(),
        " ".join(v.strip() for v in (person.postal_code, person.city) if v and v.strip()),
    ) if part)


def teaching_location(*, student=None, family=None, guest_address="", location="", zone="", is_online=False):
    """Use a real teaching address, retaining explicit alternate locations."""
    if is_online:
        return ""
    return (guest_address or location or _postal_address(family or student) or zone or "").strip()


def lesson_calendar_location(lesson):
    return teaching_location(student=lesson.student if lesson.student_id else None,
        family=lesson.teaching_family if lesson.teaching_family_id else None,
        guest_address=lesson.guest_address, location=lesson.location,
        zone=lesson.group_ha_zone, is_online=lesson.is_online)


def _ical_for_lesson(lesson):
    ical = Calendar()
    ical.add("prodid", "-//MUSart StudioSync//iCloud//DE")
    ical.add("version", "2.0")
    event = Event()
    event.add("uid", f"studiosync-{lesson.id}@musart.de")
    event.add("dtstamp", timezone.now())
    event.add("dtstart", lesson.scheduled_start.astimezone(LOCAL_TZ))
    event.add("dtend", lesson.scheduled_end.astimezone(LOCAL_TZ))
    event.add("summary", lesson.student.user.get_full_name() if lesson.student_id else (lesson_group_title(lesson) or lesson.guest_name or "MUSart Unterricht"))
    event.add("location", lesson_calendar_location(lesson))
    event.add("X-STUDIOSYNC-ONLINE", "1" if lesson.is_online else "0")
    if lesson.guest_name and not lesson.student_id:
        event.add("X-STUDIOSYNC-GUEST-NAME", lesson.guest_name)
        if lesson.guest_address:
            event.add("X-STUDIOSYNC-GUEST-ADDRESS", lesson.guest_address)
    if lesson.teaching_family_id or lesson.teaching_group_id:
        event.add("X-STUDIOSYNC-GROUP-BOOKING", "1")
    description, structured = _description_for_lesson(lesson)
    if description:
        event.add("description", description)
    if structured:
        event.add("X-STUDIOSYNC-NOTES-FORMAT", "1")
    if lesson.student_id:
        event.add("X-STUDIOSYNC-STUDENT-ID", str(lesson.student_id))
    event.add("X-STUDIOSYNC-TEACHER-ID", str(lesson.teacher_id))
    if lesson.status == "cancelled":
        event.add("status", "CANCELLED")
    ical.add_component(event)
    return ical.to_ical().decode("utf-8")


def _set_property(event, key, value):
    if key in event:
        del event[key]
    event.add(key.lower(), value)


def _push_changes(series, remote, stats):
    # Recheck the remote revision immediately before writing local edits.
    remote.load()
    raw = _raw(remote.data)
    if _hash(raw) != series.remote_hash:
        _set_error(series, "Konflikt: iCloud wurde nach dem letzten Abgleich verändert.")
        stats["conflicts"] += 1
        return

    cal, master, overrides = _master_and_overrides(raw)
    recurring = bool(master.get("RRULE") or master.get("RDATE"))

    # A locally deleted stand-alone lesson stays as "cancelled" in StudioSync,
    # but its matching resource must disappear from Apple entirely.
    if not recurring:
        links = list(series.occurrences.select_related("lesson"))
        if links and any(
            link.lesson is not None and link.lesson.status == "cancelled"
            and (
                link.synced_signature == "pending-delete"
                or not _signature_matches(link)
            )
            for link in links
        ):
            remote.delete()
            series.last_error = (
                "Terminserie in iCloud gelöscht; Unterrichtstermin in StudioSync als abgesagt erhalten."
            )
            series.last_synced_at = timezone.now()
            series.save(update_fields=["last_error", "last_synced_at", "updated_at"])
            for link in links:
                if link.lesson_id:
                    link.synced_signature = _lesson_signature(link.lesson)
                    link.save(update_fields=["synced_signature", "updated_at"])
            stats["exported"] += 1
            return

    modified_links = []
    for entry in series.occurrences.select_related("lesson"):
        lesson = entry.lesson
        removed = (
            lesson is not None and lesson.status == "cancelled"
            and (
                entry.synced_signature == "pending-delete"
                or not _signature_matches(entry)
            )
        )
        if lesson is None:
            # Old tombstones from previous deployments must not be re-uploaded.
            continue
        if lesson is not None and _signature_matches(entry):
            continue
        if lesson is not None and lesson.status in COMPLETED_STATUSES:
            # Calendar never controls the teaching/accounting classification.
            entry.synced_signature = _lesson_signature(lesson)
            entry.save(update_fields=["synced_signature", "updated_at"])
            continue
        if removed and recurring:
            recurrence_day = datetime.fromisoformat(entry.recurrence_id).astimezone(LOCAL_TZ)
            master.add("exdate", recurrence_day)
            existing = overrides.get(entry.recurrence_id)
            if existing is not None:
                cal.subcomponents[:] = [
                    component for component in cal.subcomponents
                    if component is not existing
                ]
            modified_links.append(entry)
            continue
        if recurring:
            override = overrides.get(entry.recurrence_id)
            if override is None:
                override = Event()
                override.add("uid", series.uid)
                override.add("summary", series.title or "MUSart Unterricht")
                override.add("recurrence-id", datetime.fromisoformat(entry.recurrence_id).astimezone(LOCAL_TZ))
                cal.add_component(override)
            target = override
        else:
            target = master
        if removed:
            # Never write a cancellation event: this particular iCloud
            # occurrence is removed from the recurring series via EXDATE.
            continue
        else:
            if lesson.student_id != series.student_id:
                _set_error(series, "Schülerwechsel bitte über die Serienzuordnung vornehmen.")
                stats["conflicts"] += 1
                return
            _set_property(target, "DTSTART", lesson.scheduled_start.astimezone(LOCAL_TZ))
            _set_property(target, "DTEND", lesson.scheduled_end.astimezone(LOCAL_TZ))
            _set_property(target, "LOCATION", lesson_calendar_location(lesson))
            if lesson.is_online or target.get("X-STUDIOSYNC-ONLINE") or master.get("X-STUDIOSYNC-ONLINE"):
                _set_property(target, "X-STUDIOSYNC-ONLINE", "1" if lesson.is_online else "0")
            if lesson.teaching_family_id or lesson.teaching_group_id:
                _set_property(target, "SUMMARY", lesson_group_title(lesson))
            description, structured = _description_for_lesson(lesson)
            _set_property(target, "DESCRIPTION", description)
            if structured:
                _set_property(target, "X-STUDIOSYNC-NOTES-FORMAT", "1")
            if lesson.guest_name and not lesson.student_id:
                _set_property(target, "SUMMARY", lesson.guest_name)
                _set_property(target, "X-STUDIOSYNC-GUEST-NAME", lesson.guest_name)
                _set_property(target, "X-STUDIOSYNC-GUEST-ADDRESS", lesson.guest_address or "")
            _set_property(target, "STATUS", "CANCELLED" if lesson.status == "cancelled" else "CONFIRMED")
        _set_property(target, "DTSTAMP", timezone.now())
        modified_links.append(entry)

    if not modified_links:
        return
    remote.data = cal.to_ical().decode("utf-8")
    remote.save()
    remote.load()
    series.ical_data = _raw(remote.data)
    series.remote_hash = _hash(series.ical_data)
    series.last_synced_at = timezone.now()
    series.last_error = ""
    series.save(update_fields=["ical_data", "remote_hash", "last_synced_at", "last_error", "updated_at"])
    for link in modified_links:
        link.synced_signature = _lesson_signature(link.lesson) if link.lesson else "deleted"
        link.save(update_fields=["synced_signature", "updated_at"])
        stats["exported"] += 1


class ICloudSyncBusy(ICloudSetupError):
    """The account is locked by another sync or series operation."""


@contextmanager
def _icloud_lock(user):
    """One lock shared by sync jobs and series edits."""
    if connection.vendor != "postgresql":
        yield
        return
    lock_id = int.from_bytes(
        sha256(("musart-icloud:" + str(user.pk)).encode()).digest()[:8],
        byteorder="big", signed=True,
    )
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_try_advisory_lock(%s)", [lock_id])
        acquired = cursor.fetchone()[0]
    if not acquired:
        raise ICloudSyncBusy("Der iCloud-Abgleich läuft bereits. Bitte erneut versuchen.")
    try:
        yield
    finally:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_unlock(%s)", [lock_id])


def sync_icloud_user(user):
    """Serialize manual and scheduled jobs for the same Apple account."""
    with _icloud_lock(user):
        return _sync_icloud_user_impl(user)


def _sync_icloud_user_impl(user):
    """Run one pull-then-push idempotent round trip."""
    cfg = _settings(user)
    calendar_url = _allowed_calendar_url(cfg.get("icloud_calendar_url") or "")
    username, password = _credentials(user)
    studio = user.owned_studios.order_by("id").first()
    if not studio:
        raise ICloudSetupError("Kein eigenes Studio gefunden.")
    stats = {"imported": 0, "exported": 0, "cancelled": 0, "unassigned": 0, "conflicts": 0}
    with _connect(username, password) as client:
        available = {item["url"] for item in _discover(client)}
        if calendar_url not in available:
            raise ICloudSetupError("iCloud-Kalender wurde nicht gefunden.")
        remote_calendar = client.calendar(url=calendar_url)
        remote_items = {}
        for item in remote_calendar.events():
            try:
                item.load()
                _, master, _ = _master_and_overrides(_raw(item.data))
                if str(master["UID"]).startswith("studiosync-absence-"):
                    continue  # Never import our display-only markers as lessons.
                remote_items[str(master["UID"])] = item
            except (ICloudSetupError, ValueError, TypeError):
                # All-day, malformed and unrelated entries are not lessons.
                continue

        # The optional second calendar is a write-only projection.
        from apps.lessons.icloud_absences import AbsenceCalendar, is_absence
        absences = AbsenceCalendar.open(client, cfg, available, studio, user, calendar_url, remote_calendar, remote_items)
        if absences:
            absences.restore()
        for uid, item in remote_items.items():
            try:
                with transaction.atomic():
                    _import_series(user, studio, calendar_url, item, stats)
            except Exception as exc:
                stats["conflicts"] += 1
                # Continue with the other unrelated series; never retry blindly.
                ICloudCalendarSeries.objects.filter(
                    user=user, calendar_url=calendar_url, uid=uid
                ).update(last_error="Importfehler: " + str(exc)[:200])

        if absences:
            stats["exported"] += absences.project()
        all_series = ICloudCalendarSeries.objects.filter(user=user, calendar_url=calendar_url)
        for series in all_series:
            remote = remote_items.get(series.uid)
            if remote is None:
                # Require two successful polls for an entirely missing resource.
                # Never delete its StudioSync lesson records.
                if series.last_error.startswith("Terminserie in iCloud gelöscht;"):
                    continue
                if series.last_error != "Terminserie in iCloud fehlt; Löschung wird geprüft.":
                    _set_error(series, "Terminserie in iCloud fehlt; Löschung wird geprüft.")
                    continue
                with transaction.atomic():
                    for link in series.occurrences.select_related("lesson"):
                        _cancel_icloud_deleted_occurrence(link, stats)
                    _set_error(
                        series,
                        "Terminserie in iCloud gelöscht; Unterrichtstermine in StudioSync als abgesagt erhalten."
                    )
                continue
            if series.last_error:
                continue
            try:
                _push_changes(series, remote, stats)
            except Exception as exc:
                _set_error(series, "Exportfehler: " + str(exc)[:200])
                stats["conflicts"] += 1

        # Export stand-alone StudioSync lessons without iCloud identity.
        low = timezone.now() - timedelta(days=WINDOW_BEFORE)
        high = timezone.now() + timedelta(days=WINDOW_AFTER)
        local_lessons = Lesson.objects.filter(
            studio=studio, scheduled_start__gte=low, scheduled_start__lte=high,
        ).filter(
            Q(student__isnull=False) | ~Q(guest_name="") | Q(teaching_family__isnull=False) | Q(teaching_group__isnull=False)
        ).exclude(icloud_occurrence__isnull=False).select_related("student__user", "teacher")
        for lesson in local_lessons:
            if lesson.status == "cancelled" or (absences and is_absence(lesson)):
                continue
            if any(
                item["start"] == lesson.scheduled_start and item["end"] == lesson.scheduled_end
                for series in all_series if series.uid in remote_items
                for item in _expand(_raw(remote_items[series.uid].data))
            ):
                # An unresolved iCloud event already occupies this slot.
                continue
            try:
                content = _ical_for_lesson(lesson)
                created = remote_calendar.save_event(content)
                created.load()
                _, master, _ = _master_and_overrides(_raw(created.data))
                record, _ = ICloudCalendarSeries.objects.get_or_create(
                    user=user, calendar_url=calendar_url, uid=str(master["UID"]),
                    defaults={
                        "studio": studio, "student": lesson.student,
                        "teacher": lesson.teacher, "title": str(master.get("SUMMARY", "")),
                        "group_booking":group_snapshot(lesson),
                    },
                )
                record.remote_url = str(created.url)
                record.ical_data = _raw(created.data)
                record.remote_hash = _hash(record.ical_data)
                record.last_synced_at = timezone.now()
                record.save()
                ICloudCalendarOccurrence.objects.update_or_create(
                    series=record, recurrence_id=_key(lesson.scheduled_start),
                    defaults={"lesson": lesson, "synced_signature": _lesson_signature(lesson)},
                )
                stats["exported"] += 1
            except Exception as exc:
                stats["conflicts"] += 1
                # Avoid leaking secrets or mail contents in user-facing errors.
                stats["last_error"] = "Export eines StudioSync-Termins fehlgeschlagen."
        if absences:
            stats["exported"] += absences.project()
            stats["exported"] += absences.cleanup()
    return stats


def _find_series_resource(calendar, series):
    """Locate the exact CalDAV resource by URL or stable VEVENT UID."""
    by_uid = None
    for item in calendar.events():
        item.load()
        if str(item.url) == series.remote_url:
            return item
        try:
            _, master, _ = _master_and_overrides(_raw(item.data))
            if str(master["UID"]) == series.uid:
                by_uid = item
        except (ICloudSetupError, ValueError, TypeError):
            continue
    return by_uid


def _trim_rdates(master, cutoff_key):
    """Remove future explicit recurrence dates, retaining earlier RDATEs."""
    rdates = master.get("RDATE")
    if not rdates:
        return
    items = rdates if isinstance(rdates, list) else [rdates]
    retained = [
        value.dt for item in items for value in item.dts
        if _dt(value.dt) and _key(value.dt) < cutoff_key
    ]
    del master["RDATE"]
    if retained:
        master.add("rdate", retained)


def _remove_late_overrides(cal, cutoff_key):
    """A detached exception must not survive ending its parent series."""
    cal.subcomponents[:] = [
        part for part in cal.subcomponents
        if not (
            part.name == "VEVENT" and part.get("RECURRENCE-ID")
            and _dt(part["RECURRENCE-ID"].dt) is not None
            and _key(part["RECURRENCE-ID"].dt) >= cutoff_key
        )
    ]


def end_icloud_series_from_lesson(lesson):
    """Permanently remove THIS and all later series lessons, not cancellations.

    For a weekly RRULE, shorten Apple's recurrence. RDATE and already-ended
    master records are handled too. An iCloud failure never deletes local rows.
    Earlier appointments and completed/paid accounting history are protected.
    """
    link = getattr(lesson, "icloud_occurrence", None)
    if link is None:
        raise ICloudSetupError("Dieser Termin gehört zu keiner iCloud-Terminserie.")
    series = link.series
    cutoff_key = link.recurrence_id
    cutoff = datetime.fromisoformat(cutoff_key)
    future_links = list(
        series.occurrences.filter(recurrence_id__gte=cutoff_key).select_related("lesson")
    )
    if any(
        entry.lesson is not None and (
            entry.lesson.is_paid or entry.lesson.status in COMPLETED_STATUSES
        ) for entry in future_links
    ):
        raise ICloudSetupError(
            "Ein oder mehrere zukünftige Unterrichtstermine sind bereits erteilt "
            "oder bezahlt und können nicht endgültig gelöscht werden."
        )

    user = series.user
    username, password = _credentials(user)
    calendar_url = _allowed_calendar_url(series.calendar_url)
    remote_deleted = False
    remote_data = None

    with _icloud_lock(user):
        with _connect(username, password) as client:
            if calendar_url not in {item["url"] for item in _discover(client)}:
                raise ICloudSetupError("Der hinterlegte iCloud-Kalender ist nicht erreichbar.")
            calendar = client.calendar(url=calendar_url)
            remote = _find_series_resource(calendar, series)
            if remote is not None:
                remote.load()
                raw = _raw(remote.data)
                if _hash(raw) != series.remote_hash:
                    raise ICloudSetupError(
                        "Der iCloud-Kalender wurde verändert. Bitte zuerst synchronisieren."
                    )
                cal, master, _ = _master_and_overrides(raw)
                first_start = _dt(master["DTSTART"].dt)

                if cutoff <= first_start:
                    # The selected instance is the master: the whole resource
                    # lies at or after cutoff and may be removed completely.
                    remote.delete()
                    remote_deleted = True
                else:
                    rule = master.get("RRULE")
                    if rule:
                        if "COUNT" in rule:
                            del rule["COUNT"]
                        rule["UNTIL"] = (
                            cutoff.astimezone(utc_timezone.utc) - timedelta(seconds=1)
                        )
                    # A series with only RDATE (or one already truncated in
                    # Apple) must also allow a future-series deletion.
                    _trim_rdates(master, cutoff_key)
                    _remove_late_overrides(cal, cutoff_key)
                    changed = cal.to_ical().decode("utf-8")
                    if changed != raw:
                        remote.data = changed
                        remote.save()
                        remote.load()
                    remote_data = _raw(remote.data)
            else:
                # Apple already has no matching event. The user explicitly
                # requested permanent removal from StudioSync as well.
                remote_deleted = True

        with transaction.atomic():
            ids = [entry.lesson_id for entry in future_links if entry.lesson_id]
            if ids:
                Lesson.objects.filter(pk__in=ids).delete()
            # Remove the retired recurrence identities so the "future"
            # instances no longer appear in StudioSync.
            series.occurrences.filter(recurrence_id__gte=cutoff_key).delete()
            if remote_deleted:
                if not series.occurrences.exists():
                    series.delete()
                else:
                    series.last_error = (
                        "Terminserie in iCloud gelöscht; frühere Unterrichtsdaten bleiben erhalten."
                    )
                    series.last_synced_at = timezone.now()
                    series.save(update_fields=["last_error", "last_synced_at", "updated_at"])
            else:
                series.ical_data = remote_data
                series.remote_hash = _hash(remote_data)
                series.last_error = ""
                series.last_synced_at = timezone.now()
                series.save(update_fields=[
                    "ical_data", "remote_hash", "last_error", "last_synced_at", "updated_at",
                ])
    return len(ids)


def permanently_delete_lesson(lesson):
    """Administrator-only, explicit hard deletion of one lesson and Apple event.

    The API verifies admin rights and protected accounting state first.
    The CalDAV operation succeeds before the local row is physically removed.
    """
    link = getattr(lesson, "icloud_occurrence", None)
    if link is None:
        Lesson.objects.filter(pk=lesson.pk).delete()
        return

    series = link.series
    user = series.user
    calendar_url = _allowed_calendar_url(series.calendar_url)
    username, password = _credentials(user)
    with _icloud_lock(user):
        remote_deleted = False
        remote_data = None
        with _connect(username, password) as client:
            if calendar_url not in {item["url"] for item in _discover(client)}:
                raise ICloudSetupError("Der hinterlegte iCloud-Kalender ist nicht erreichbar.")
            calendar = client.calendar(url=calendar_url)
            remote = _find_series_resource(calendar, series)
            if remote is not None:
                remote.load()
                raw = _raw(remote.data)
                if _hash(raw) != series.remote_hash:
                    raise ICloudSetupError(
                        "Der iCloud-Termin wurde verändert. Bitte zuerst synchronisieren."
                    )
                cal, master, overrides = _master_and_overrides(raw)
                recurring = bool(master.get("RRULE") or master.get("RDATE"))
                if not recurring:
                    # No actual repetition remains in this resource.
                    # A deleted/absent override has nothing left to remove.
                    if link.recurrence_id == _key(master["DTSTART"].dt):
                        remote.delete()
                        remote_deleted = True
                    elif link.recurrence_id in overrides:
                        cal.subcomponents[:] = [
                            part for part in cal.subcomponents
                            if part is not overrides[link.recurrence_id]
                        ]
                        remote.data = cal.to_ical().decode("utf-8")
                        remote.save()
                        remote.load()
                        remote_data = _raw(remote.data)
                else:
                    recurrence_dt = datetime.fromisoformat(link.recurrence_id)
                    # EXDATE removes only the requested recurrence instance.
                    master.add("exdate", recurrence_dt.astimezone(LOCAL_TZ))
                    existing = overrides.get(link.recurrence_id)
                    if existing is not None:
                        cal.subcomponents[:] = [
                            part for part in cal.subcomponents if part is not existing
                        ]
                    remote.data = cal.to_ical().decode("utf-8")
                    remote.save()
                    remote.load()
                    remote_data = _raw(remote.data)
        with transaction.atomic():
            Lesson.objects.filter(pk=lesson.pk).delete()
            if remote_deleted:
                if series.occurrences.count() <= 1:
                    series.delete()
                else:
                    series.last_error = (
                        "Terminserie in iCloud gelöscht; übrige Unterrichtsdaten bleiben erhalten."
                    )
                    series.save(update_fields=["last_error", "updated_at"])
            else:
                # Keep a hard-deleted UID/RECURRENCE-ID tombstone so a cached
                # Apple version cannot recreate the manually purged lesson.
                link.lesson = None
                link.synced_signature = "hard-deleted"
                link.save(update_fields=["lesson", "synced_signature", "updated_at"])
                if remote_data is not None:
                    series.ical_data = remote_data
                    series.remote_hash = _hash(remote_data)
                    series.last_error = ""
                    series.last_synced_at = timezone.now()
                    series.save(update_fields=[
                        "ical_data", "remote_hash", "last_error", "last_synced_at", "updated_at",
                    ])


def create_icloud_series(user, *, student, teacher, start, end, frequency, until=None, summary="", group_booking=None, is_online=False):
    """Create a real VEVENT recurrence in Apple and import its instances."""
    if frequency not in {"weekly", "biweekly", "monthly"}:
        raise ICloudSetupError("Ungültige Wiederholungsregel.")
    group_booking = group_booking or {}
    studio = teacher.studio
    if studio.owner_id != user.id or (student and student.studio_id != studio.pk) or (not student and not group_booking):
        raise ICloudSetupError("Schüler und Lehrkraft müssen zum eigenen Studio gehören.")
    if end <= start:
        raise ICloudSetupError("Das Terminende muss nach dem Beginn liegen.")
    calendar_url = _allowed_calendar_url(_settings(user).get("icloud_calendar_url") or "")
    username, password = _credentials(user)

    ical = Calendar()
    ical.add("prodid", "-//MUSart StudioSync//iCloud recurrence//DE")
    ical.add("version", "2.0")
    event = Event()
    event.add("uid", f"studiosync-{uuid.uuid4()}@musart.de")
    event.add("dtstamp", timezone.now())
    event.add("dtstart", start.astimezone(LOCAL_TZ))
    event.add("dtend", end.astimezone(LOCAL_TZ))
    event.add("summary", group_title(group_booking["name"], family=bool(group_booking.get("family"))) if group_booking else student.user.get_full_name())
    instrument = common_instrument(group_booking["members"]) if group_booking else student.instrument
    description = format_notes(instrument, str(summary)[:5000], group_booking["members"] if group_booking else None) if instrument else str(summary)[:5000]
    if description:
        event.add("description", description)
    if instrument:
        event.add("X-STUDIOSYNC-NOTES-FORMAT", "1")
    family = Family.objects.filter(pk=group_booking["family"], studio=studio).first() if group_booking.get("family") else None
    online = group_booking.get("is_online", False) if group_booking else is_online
    location = teaching_location(student=student, family=family, zone=group_booking.get("zone", ""), is_online=online)
    if location:
        event.add("location", location)
    event.add("X-STUDIOSYNC-ONLINE", "1" if online else "0")
    if group_booking:
        if instrument:
            group_booking = {**group_booking, "notes_format": 1}
        event.add("X-STUDIOSYNC-GROUP-BOOKING", "1")
    else:
        event.add("X-STUDIOSYNC-STUDENT-ID", str(student.id))
    event.add("X-STUDIOSYNC-TEACHER-ID", str(teacher.id))
    values = {"freq": "monthly" if frequency == "monthly" else "weekly"}
    if frequency == "biweekly":
        values["interval"] = 2
    if until:
        values["until"] = until
    event.add("rrule", values)
    ical.add_component(event)
    with _connect(username, password) as client:
        if calendar_url not in {item["url"] for item in _discover(client)}:
            raise ICloudSetupError("Der gewählte iCloud-Kalender ist nicht erreichbar.")
        cal = client.calendar(url=calendar_url)
        saved = cal.save_event(ical.to_ical().decode("utf-8"))
        saved.load()
        stats = {"imported": 0, "exported": 0, "cancelled": 0, "unassigned": 0, "conflicts": 0}
        if group_booking:
            _, master, _ = _master_and_overrides(_raw(saved.data))
            ICloudCalendarSeries.objects.get_or_create(user=user,calendar_url=calendar_url,uid=str(master["UID"]),
                defaults={"studio":studio,"teacher":teacher,"remote_url":str(saved.url),"group_booking":group_booking})
        with transaction.atomic():
            _import_series(user, studio, calendar_url, saved, stats)
    return stats


def sync_all_icloud_users():
    """Entry point for the existing Django-Q scheduler."""
    results = {}
    for user in User.objects.filter(role="admin", owned_studios__isnull=False).distinct():
        cfg = _settings(user)
        if not (cfg.get("icloud_calendar_url") and cfg.get("icloud_app_password")):
            continue
        try:
            results[str(user.pk)] = sync_icloud_user(user)
        except Exception:
            results[str(user.pk)] = {"error": "iCloud-Abgleich fehlgeschlagen"}
    return results
