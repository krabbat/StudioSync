"""Write-only per-lesson absence projection into a separate Apple calendar.

The regular calendar remains the only source of lesson imports. Write the
replacement first, then exclude the original; on restoration reverse this
order. No lesson or billing fields are modified here. Uses existing sync lock.
"""
from datetime import datetime, timedelta
from uuid import UUID

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from icalendar import Calendar, Event

from apps.core.views.icloud_calendar import ICloudSetupError, _absence_calendar_url
from apps.lessons.models import Lesson
from apps.lessons.icloud_sync import (
    LOCAL_TZ, WINDOW_BEFORE, WINDOW_AFTER, _dt, _key, _raw, _hash,
    _expand, _master_and_overrides, _ical_for_lesson, _lesson_signature,
    _set_property,
)


def is_absence(lesson):
    resolution = (lesson.ha_attendance or {}).get("absence_resolution") or {}
    return lesson.status == "cancelled" or (
        lesson.status == "no_show" and resolution.get("reason") != "tracking_error"
    )


def exdates(master):
    values = master.get("EXDATE", [])
    return [v.dt for item in (values if isinstance(values, list) else [values])
            for v in item.dts]


def remove_exdate(master, rid):
    dates = exdates(master)
    retained = [value for value in dates if _dt(value) is None or _key(value) != rid]
    if len(retained) != len(dates):
        del master["EXDATE"]
        if retained:
            master.add("exdate", retained)


def occurrence(raw, link, lesson):
    rid = datetime.fromisoformat(link.recurrence_id)
    start = lesson.scheduled_start
    return next((entry for entry in _expand(
        _raw(raw), low=min(rid, start)-timedelta(days=1),
        high=max(rid, start)+timedelta(days=1)
    ) if entry["rid"] == link.recurrence_id), None)


def marker_uid(studio_id, lesson_id):
    return f"studiosync-absence-{studio_id}-{lesson_id}@musart.de"


def original_marker_title(event, fallback=""):
    return _raw(event.get("X-STUDIOSYNC-ORIGINAL-SUMMARY", event.get("SUMMARY", fallback)))


def marker_content(studio_id, lesson, title=None):
    cal, event, _ = _master_and_overrides(_ical_for_lesson(lesson))
    _set_property(event, "UID", marker_uid(studio_id, lesson.pk))
    _set_property(event, "X-STUDIOSYNC-ABSENCE-ID", str(lesson.pk))
    # CONFIRMED so Apple actually displays this colored marker.
    _set_property(event, "STATUS", "CONFIRMED")
    if title:
        _set_property(event, "SUMMARY", title)
    if lesson.is_non_teaching_day:
        original = _raw(event.get("SUMMARY", ""))
        _set_property(event, "X-STUDIOSYNC-ORIGINAL-SUMMARY", original)
        _set_property(event, "X-STUDIOSYNC-ABSENCE-KIND", "non_teaching_day")
        _set_property(event, "SUMMARY", "Feiertag · " + original)
    return cal.to_ical().decode("utf-8")


def marker_fields(event):
    return tuple(
        _key(event[key].dt) if key in ("DTSTART", "DTEND") and event.get(key) else
        _raw(event.get(key, "CONFIRMED" if key == "STATUS" else ""))
        for key in ("UID", "X-STUDIOSYNC-ABSENCE-ID", "DTSTART", "DTEND",
                    "SUMMARY", "LOCATION", "DESCRIPTION", "STATUS",
                    "X-STUDIOSYNC-ABSENCE-KIND", "X-STUDIOSYNC-ORIGINAL-SUMMARY")
    )


class AbsenceCalendar:
    @classmethod
    def open(cls, client, cfg, available, studio, user, regular_url, regular, remote_items):
        target = _absence_calendar_url(cfg, regular_url)
        if not target:
            return None
        if target not in available:
            raise ICloudSetupError("Ausfallkalender nicht gefunden. Bitte die Kalenderauswahl prüfen.")
        return cls(client.calendar(url=target), studio, user, regular_url, regular, remote_items)

    def __init__(self, calendar, studio, user, regular_url, regular, remote_items):
        self.calendar = calendar
        self.studio = studio
        self.user = user
        self.regular_url = regular_url
        self.regular = regular
        self.remote_items = remote_items
        self.markers = {}
        prefix = f"studiosync-absence-{studio.pk}-"
        for item in calendar.events():
            item.load()
            cal = Calendar.from_ical(item.data)
            owned = [event for event in cal.walk("VEVENT")
                     if _raw(event.get("UID", "")).startswith(prefix)]
            if not owned:
                continue
            if len(owned) != 1 or len(cal.walk("VEVENT")) != 1:
                raise ICloudSetupError("Mehrdeutige StudioSync-Markierung im Ausfallkalender.")
            event = owned[0]
            try:
                lesson_id = str(UUID(_raw(event.get("X-STUDIOSYNC-ABSENCE-ID", ""))))
            except ValueError:
                raise ICloudSetupError("Ungültige StudioSync-Markierung im Ausfallkalender.")
            if lesson_id in self.markers:
                raise ICloudSetupError("Doppelte StudioSync-Ausfallmarkierung.")
            self.verify_owner(event, lesson_id)
            self.markers[lesson_id] = item

    def verify_owner(self, event, lesson_id):
        if (_raw(event.get("UID")) != marker_uid(self.studio.pk, lesson_id)
                or _raw(event.get("X-STUDIOSYNC-ABSENCE-ID", "")) != lesson_id
                or event.get("RRULE") or event.get("RDATE") or event.get("RECURRENCE-ID")):
            raise ICloudSetupError("Ungültige StudioSync-Ausfallmarkierung.")

    def lessons(self):
        now = timezone.now()
        return Lesson.objects.filter(studio=self.studio).filter(
            Q(scheduled_start__gte=now-timedelta(days=WINDOW_BEFORE),
              scheduled_start__lte=now+timedelta(days=WINDOW_AFTER)) |
            Q(pk__in=list(self.markers))
        ).filter(
            Q(student__isnull=False) | ~Q(guest_name="") |
            Q(teaching_family__isnull=False) | Q(teaching_group__isnull=False)
        )

    def link(self, lesson):
        link = getattr(lesson, "icloud_occurrence", None)
        if link is not None and (link.series.user_id != self.user.pk or
                link.series.calendar_url != self.regular_url or link.series.studio_id != self.studio.pk):
            return None
        return link

    def ensure(self, lesson, title=None):
        key = str(lesson.pk)
        item = self.markers.get(key)
        if item is not None:
            item.load()
            _, current, _ = _master_and_overrides(item.data)
            self.verify_owner(current, key)
            if not title:
                title = original_marker_title(current)
        content = marker_content(self.studio.pk, lesson, title)
        _, expected, _ = _master_and_overrides(content)
        if item is not None:
            if marker_fields(current) == marker_fields(expected):
                return False
            item.data = content
            item.save()
        else:
            item = self.calendar.save_event(content)
        item.load()
        _, verified, _ = _master_and_overrides(item.data)
        self.verify_owner(verified, key)
        if marker_fields(verified) != marker_fields(expected):
            raise ICloudSetupError("Ausfalltermin konnte nicht zuverlässig in iCloud bestätigt werden.")
        self.markers[key] = item
        return True

    def checked_raw(self, series, remote):
        remote.load()
        raw = _raw(remote.data)
        if _hash(raw) != series.remote_hash:
            raise ICloudSetupError("Kalenderkonflikt beim Verschieben eines Ausfalltermins. Bitte zuerst abgleichen.")
        return raw

    def save_series(self, series, remote, cal):
        remote.data = cal.to_ical().decode("utf-8")
        remote.save()
        remote.load()
        series.ical_data = _raw(remote.data)
        series.remote_hash = _hash(series.ical_data)
        series.last_synced_at = timezone.now()
        series.last_error = ""
        series.save(update_fields=["ical_data", "remote_hash", "last_synced_at", "last_error", "updated_at"])

    def exclude(self, lesson, link, remote, raw):
        series = link.series
        cal, master, overrides = _master_and_overrides(raw)
        recurring = bool(master.get("RRULE") or master.get("RDATE") or overrides)
        changed = False
        if recurring:
            rid = link.recurrence_id
            if not occurrence(raw, link, lesson):
                return False
            excluded = rid in {_key(value) for value in exdates(master) if _dt(value)}
            if not excluded or rid in overrides:
                if not excluded:
                    master.add("exdate", datetime.fromisoformat(rid).astimezone(LOCAL_TZ))
                override = overrides.get(rid)
                if override is not None:
                    cal.subcomponents.remove(override)
                self.save_series(series, remote, cal)
                changed = True
                verified = occurrence(series.ical_data, link, lesson)
                if verified and not verified["cancelled"]:
                    raise ICloudSetupError("Ausnahme im Unterrichtskalender konnte nicht bestätigt werden.")
        else:
            remote.delete()
            changed = True
            self.remote_items.pop(series.uid, None)
            series.last_error = "Terminserie in iCloud gelöscht; Unterrichtstermin im Ausfallkalender erhalten."
            series.last_synced_at = timezone.now()
            series.save(update_fields=["last_error", "last_synced_at", "updated_at"])
        signature = _lesson_signature(lesson)
        if link.synced_signature != signature:
            link.synced_signature = signature
            link.save(update_fields=["synced_signature", "updated_at"])
        return changed

    def project(self):
        exported = 0
        ids = list(self.lessons().filter(status__in=("cancelled", "no_show")).values_list("pk", flat=True))
        for lesson_id in ids:
            with transaction.atomic():
                lesson = Lesson.objects.select_for_update().filter(pk=lesson_id, studio=self.studio).first()
                if not lesson or not is_absence(lesson):
                    continue
                link = self.link(lesson)
                if getattr(lesson, "icloud_occurrence", None) is not None and link is None:
                    continue
                remote = self.remote_items.get(link.series.uid) if link else None
                if remote is None:
                    exported += int(self.ensure(lesson, link.series.title if link and str(lesson.pk) not in self.markers else None))
                    continue
                if link.series.last_error:
                    continue
                raw = self.checked_raw(link.series, remote)
                entry = occurrence(raw, link, lesson)
                title = entry["title"] if entry and not entry["cancelled"] else (
                    link.series.title if str(lesson.pk) not in self.markers else None)
                marked = self.ensure(lesson, title)
                removed = self.exclude(lesson, link, remote, raw)
                exported += int(marked or removed)
        return exported

    def restore(self):
        ids = list(self.lessons().filter(pk__in=list(self.markers)).values_list("pk", flat=True))
        for lesson_id in ids:
            with transaction.atomic():
                lesson = Lesson.objects.select_for_update().filter(pk=lesson_id, studio=self.studio).first()
                if lesson and not is_absence(lesson):
                    self.restore_lesson(lesson)

    def restore_lesson(self, lesson):
        link = self.link(lesson)
        if not link:
            return
        series = link.series
        remote = self.remote_items.get(series.uid)
        if remote is not None:
            remote.load()
            raw = _raw(remote.data)
            entry = occurrence(raw, link, lesson)
            if entry and not entry["cancelled"]:
                return
            raw = self.checked_raw(series, remote)
            cal, master, overrides = _master_and_overrides(raw)
            if not (master.get("RRULE") or master.get("RDATE") or overrides):
                target = master
            else:
                remove_exdate(master, link.recurrence_id)
                if occurrence(cal.to_ical(), link, lesson) is None:
                    raise ICloudSetupError("Ausfalltermin liegt außerhalb der bestehenden Serie; bitte manuell prüfen.")
                target = overrides.get(link.recurrence_id)
                if target is None:
                    target = Event()
                    target.add("uid", series.uid)
                    target.add("recurrence-id", datetime.fromisoformat(link.recurrence_id).astimezone(LOCAL_TZ))
                    cal.add_component(target)
            self.restore_fields(target, lesson, self.markers[str(lesson.pk)])
            self.save_series(series, remote, cal)
            restored = occurrence(series.ical_data, link, lesson)
            if not restored or restored["cancelled"]:
                raise ICloudSetupError("Wiederherstellung des Serientermins nicht bestätigt.")
        else:
            if not series.ical_data:
                raise ICloudSetupError("Ursprünglicher Unterrichtstermin ist nicht mehr verfügbar.")
            cal, master, overrides = _master_and_overrides(series.ical_data)
            if master.get("RRULE") or master.get("RDATE") or overrides:
                raise ICloudSetupError("Ursprüngliche Unterrichtsserie fehlt; bitte manuell prüfen.")
            self.restore_fields(master, lesson, self.markers[str(lesson.pk)])
            remote = self.regular.save_event(cal.to_ical().decode("utf-8"))
            remote.load()
            _, verified, _ = _master_and_overrides(remote.data)
            if _raw(verified.get("UID")) != series.uid:
                raise ICloudSetupError("Wiederhergestellter Unterrichtstermin hat eine unerwartete UID.")
            series.remote_url = str(remote.url)
            series.ical_data = _raw(remote.data)
            series.remote_hash = _hash(series.ical_data)
            series.last_error = ""
            series.last_synced_at = timezone.now()
            series.save(update_fields=["remote_url", "ical_data", "remote_hash", "last_error",
                                       "last_synced_at", "updated_at"])
            self.remote_items[series.uid] = remote
            link.recurrence_id = _key(lesson.scheduled_start)
        link.synced_signature = _lesson_signature(lesson)
        link.save(update_fields=["recurrence_id", "synced_signature", "updated_at"])

    @staticmethod
    def restore_fields(target, lesson, marker):
        _, source, _ = _master_and_overrides(_ical_for_lesson(lesson))
        _, old, _ = _master_and_overrides(marker.data)
        if "DURATION" in target:
            del target["DURATION"]
        for key in ("DTSTART", "DTEND", "LOCATION", "DESCRIPTION", "X-STUDIOSYNC-ONLINE",
                    "X-STUDIOSYNC-NOTES-FORMAT", "X-STUDIOSYNC-GUEST-NAME",
                    "X-STUDIOSYNC-GUEST-ADDRESS", "X-STUDIOSYNC-GROUP-BOOKING"):
            if key in source:
                _set_property(target, key, source.decoded(key) if key in ("DTSTART", "DTEND") else _raw(source[key]))
            elif key in target:
                del target[key]
        _set_property(target, "SUMMARY", original_marker_title(old, source.get("SUMMARY", "")))
        _set_property(target, "STATUS", "CONFIRMED")
        _set_property(target, "DTSTAMP", timezone.now())

    def cleanup(self):
        exported = 0
        for key, marker in list(self.markers.items()):
            with transaction.atomic():
                lesson = Lesson.objects.select_for_update().filter(studio=self.studio, pk=key).first()
                if lesson is not None:
                    if is_absence(lesson):
                        continue
                    link = self.link(lesson)
                    remote = self.remote_items.get(link.series.uid) if link else None
                    if remote is None and link:
                        from apps.lessons.icloud_sync import _find_series_resource
                        remote = _find_series_resource(self.regular, link.series)
                    if remote is None:
                        raise ICloudSetupError("Ausfallmarkierung bleibt erhalten: Unterrichtstermin noch nicht wiederhergestellt.")
                    remote.load()
                    active = occurrence(_raw(remote.data), link, lesson)
                    if (not active or active["cancelled"] or
                            _key(active["start"]) != _key(lesson.scheduled_start) or
                            _key(active["end"]) != _key(lesson.scheduled_end)):
                        raise ICloudSetupError("Ausfallmarkierung bleibt erhalten: Unterrichtstermin noch nicht vollständig wiederhergestellt.")
                marker.load()
                _, event, overrides = _master_and_overrides(marker.data)
                self.verify_owner(event, key)
                if overrides:
                    raise ICloudSetupError("Ausfallmarkierung enthält unerwartete Serientermine.")
                marker.delete()
                del self.markers[key]
                exported += 1
        return exported
