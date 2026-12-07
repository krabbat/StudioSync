"""Fill missing locations on already linked StudioSync calendar resources only."""
from collections import Counter
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from icalendar import Calendar

from apps.core.models import User
from apps.lessons.models import ICloudCalendarSeries, Lesson
from apps.lessons.icloud_sync import (
    WINDOW_AFTER, _allowed_calendar_url, _connect, _credentials, _discover,
    _settings, _icloud_lock, _master_and_overrides, _expand, _raw, _dt,
    _signature_matches, lesson_calendar_location,
)


def normalized(content):
    return Calendar.from_ical(content).to_ical()


def plan_locations(raw, links, now):
    """No new VEVENTs; fill only blank locations with unambiguous addresses."""
    cal, master, overrides = _master_and_overrides(raw)
    by_rid = {link.recurrence_id: link.lesson for link in links if link.lesson_id}
    future = [entry for entry in _expand(raw, now=now, low=now, high=now + timedelta(days=WINDOW_AFTER))
              if not entry["cancelled"] and entry["start"] >= now]
    if not future:
        return None, "no_future", 0, False
    if any(link.lesson_id and not _signature_matches(link) for link in links):
        return None, "local_changes", 0, False
    if any(entry["rid"] not in by_rid or
           by_rid[entry["rid"]].scheduled_start != entry["start"] or
           by_rid[entry["rid"]].scheduled_end != entry["end"] or
           by_rid[entry["rid"]].status != "scheduled" for entry in future):
        return None, "unconfirmed_occurrences", 0, False

    def address(entry):
        lesson = by_rid[entry["rid"]]
        candidate = overrides.get(entry["rid"], master)
        if str(candidate.get("X-STUDIOSYNC-ONLINE", master.get("X-STUDIOSYNC-ONLINE", ""))) == "1":
            return ""
        # A group zone name is not a postal address. Preserve it in normal
        # synchronization, but never invent an address for the repair.
        value = lesson_calendar_location(lesson)
        if lesson.group_ha_zone and value == lesson.group_ha_zone and not lesson.location:
            return ""
        return value

    master_changed = False
    changes = 0
    if not _raw(master.get("LOCATION", "")).strip():
        inherited = [e for e in future if e["rid"] not in overrides or "LOCATION" not in overrides[e["rid"]]]
        values = {address(e) for e in inherited}
        unsafe_override = any(
            "LOCATION" not in o and str(o.get("X-STUDIOSYNC-ONLINE", "")) == "1"
            for o in overrides.values()
        )
        if inherited and len(values) == 1 and "" not in values and not unsafe_override:
            # Do not put an address on historical online or differently located
            # linked occurrences via an inherited master value.
            value = next(iter(values))
            if all(link.lesson_id is None or link.recurrence_id in overrides or
                   link.lesson.status == "cancelled" or
                   lesson_calendar_location(link.lesson) == value for link in links):
                if "LOCATION" in master:
                    del master["LOCATION"]
                master.add("LOCATION", value)
                master_changed = True
                changes += 1
    for entry in future:
        override = overrides.get(entry["rid"])
        if override is None or "LOCATION" not in override or _raw(override["LOCATION"]).strip():
            continue
        value = address(entry)
        if value:
            del override["LOCATION"]
            override.add("LOCATION", value)
            changes += 1
    if not changes:
        return None, "no_safe_missing_location", 0, False
    ongoing = master_changed and _dt(master["DTSTART"].dt) < now
    return cal.to_ical(), "ready", changes, ongoing


class Command(BaseCommand):
    help = "Preview or fill blank Apple calendar locations for existing StudioSync appointments."

    def add_arguments(self, parser):
        parser.add_argument("--owner", help="Studio administrator UUID if more than one account is configured")
        parser.add_argument("--apply", action="store_true")
        parser.add_argument("--expected-count", type=int)
        parser.add_argument("--details", action="store_true", help="Show affected titles and locations locally for review")
        parser.add_argument("--include-ongoing-series", action="store_true",
                            help="Allow filling a missing series master location inherited by older instances")

    def handle(self, *args, **options):
        users = User.objects.filter(role="admin", owned_studios__isnull=False).distinct()
        if options["owner"]:
            users = users.filter(pk=options["owner"])
        users = [u for u in users if _settings(u).get("icloud_calendar_url") and _settings(u).get("icloud_app_password")]
        if len(users) != 1:
            raise CommandError("Expected one configured iCloud owner; use --owner if needed.")
        if options["apply"] and options["expected_count"] is None:
            raise CommandError("Run preview first and supply --expected-count.")
        user = users[0]
        studio = user.owned_studios.order_by("id").first()
        calendar_url = _allowed_calendar_url(_settings(user)["icloud_calendar_url"])
        username, password = _credentials(user)
        now = timezone.now()
        counts = Counter()
        planned = []
        with _icloud_lock(user), _connect(username, password) as client:
            if calendar_url not in {item["url"] for item in _discover(client)}:
                raise CommandError("Configured calendar is not available.")
            series_list = ICloudCalendarSeries.objects.filter(
                user=user, studio=studio, calendar_url=calendar_url,
                uid__startswith="studiosync-", uid__endswith="@musart.de",
                occurrences__lesson__scheduled_start__gte=now,
                occurrences__lesson__status="scheduled",
            ).distinct().order_by("pk")
            for series in series_list:
                if series.last_error or not series.ical_data or not series.remote_url:
                    counts["conflicts"] += 1
                    continue
                try:
                    url = _allowed_calendar_url(series.remote_url)
                    response = client.request(url, "GET")
                    etag = response.headers.get("ETag", "")
                    if response.status != 200 or not etag.startswith('"') or not etag.endswith('"'):
                        counts["unverified_remote"] += 1
                        continue
                    raw = response.raw
                    if normalized(raw) != normalized(series.ical_data):
                        counts["remote_changes"] += 1
                        continue
                    _, master, _ = _master_and_overrides(raw)
                    if str(master["UID"]) != series.uid:
                        counts["unverified_remote"] += 1
                        continue
                    links = list(series.occurrences.select_related("lesson"))
                    updated, reason, fields, ongoing = plan_locations(raw, links, now)
                    if not updated:
                        counts[reason] += 1
                        continue
                    planned.append((series.pk, url, etag, raw, updated, ongoing))
                    counts["location_fields"] += fields
                    counts["ongoing_series"] += int(ongoing)
                    if options["details"]:
                        _, updated_master, updated_overrides = _master_and_overrides(updated)
                        _, old_master, old_overrides = _master_and_overrides(raw)
                        for old, new in [(old_master, updated_master)] + [(old_overrides[k], v) for k, v in updated_overrides.items()]:
                            if _raw(old.get("LOCATION", "")) != _raw(new.get("LOCATION", "")):
                                self.stdout.write(f"{series.title}: {new.get('DTSTART').dt.isoformat()} -> {new.get('LOCATION')}")
                except Exception:
                    counts["unverified_remote"] += 1
            self.stdout.write(f"Ready: {len(planned)} calendar resources; {counts['location_fields']} LOCATION fields; "
                              f"{counts['ongoing_series']} ongoing series.")
            self.stdout.write("Details: " + ", ".join(f"{key}={value}" for key, value in sorted(counts.items())))
            if not options["apply"]:
                self.stdout.write("Preview only; nothing written.")
                return
            if len(planned) != options["expected_count"]:
                raise CommandError("Resource count changed since preview; nothing written.")
            if counts["ongoing_series"] and not options["include_ongoing_series"]:
                raise CommandError("Ongoing series inherit the master location also on older dates. "
                                   "Review preview, then explicitly allow with --include-ongoing-series.")
            applied = 0
            for pk, url, etag, raw, updated, ongoing in planned:
                try:
                    with transaction.atomic():
                        series = ICloudCalendarSeries.objects.get(pk=pk)
                        list(Lesson.objects.select_for_update().filter(icloud_occurrence__series=series).order_by("pk").values_list("pk", flat=True))
                        if series.last_error or normalized(raw) != normalized(series.ical_data):
                            raise CommandError("Local sync state changed.")
                        links = list(series.occurrences.select_related("lesson"))
                        revised, _, _, _ = plan_locations(raw, links, now)
                        if revised != updated:
                            raise CommandError("Local appointment data changed.")
                        # Strong ETag from the same GET; a concurrent Apple edit
                        # is rejected by the server, not silently overwritten.
                        response = client.put(url, updated, headers={"If-Match": etag, "Content-Type": "text/calendar; charset=utf-8"})
                        if response.status not in (200, 204):
                            raise CommandError("Apple rejected conditional location update.")
                    applied += 1
                except Exception:
                    raise CommandError(f"Stopped after {applied} successful resources; rerun preview before continuing. "
                                       "No appointments were created or deleted.")
            # Keep the existing sync snapshot: the normal next pull sees the
            # remote change and imports the location with existing conflict rules.
            self.stdout.write(self.style.SUCCESS(f"Applied: {applied} existing calendar resources. No new appointments."))
