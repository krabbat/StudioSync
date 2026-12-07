"""Location export and repair tests without database writes or Apple requests."""
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace as NS
from unittest.mock import MagicMock

import pytest
from icalendar import Calendar, Event

from apps.lessons import icloud_sync as sync
from apps.lessons.management.commands.patch_icloud_locations import plan_locations, normalized

NOW = datetime(2026, 12, 7, 10, tzinfo=timezone.utc)
START = NOW + timedelta(days=2)
CALENDAR_URL = "https://p12-caldav.icloud.com/test/calendars/unterricht/"
ADDRESS = "Teststraße 3, 15738 Zeuthen"
STUDENT = NS(address_line1="Teststraße 3", postal_code="15738", city="Zeuthen",
             id="student", studio_id="studio", instrument="",
             user=NS(get_full_name=lambda: "Test Student"))


def lesson(start=START, **changes):
    attrs = dict(id="lesson", scheduled_start=start, scheduled_end=start + timedelta(minutes=45),
                 student=STUDENT, student_id="student", teacher_id="teacher",
                 status="scheduled", location="", summary="", guest_name="", guest_address="",
                 teaching_family_id=None, teaching_group_id=None, group_ha_zone="", is_online=False)
    return NS(**{**attrs, **changes})


def linked(item):
    return NS(lesson=item, lesson_id=item.id, recurrence_id=sync._key(item.scheduled_start),
              synced_signature=sync._lesson_signature(item))


def calendar(start=START, count=2, location=None, override_location=None):
    cal = Calendar()
    cal.add("prodid", "-//Test//DE")
    cal.add("version", "2.0")
    event = Event()
    event.add("uid", "studiosync-test@musart.de")
    event.add("dtstamp", NOW)
    event.add("dtstart", start)
    event.add("dtend", start + timedelta(minutes=45))
    event.add("summary", "Test Student")
    event.add("rrule", {"freq": "weekly", "count": count})
    if location is not None:
        event.add("location", location)
    cal.add_component(event)
    if override_location is not None:
        override = Event()
        override.add("uid", "studiosync-test@musart.de")
        override.add("summary", "Test Student")
        override.add("dtstamp", NOW)
        override.add("recurrence-id", start + timedelta(days=7))
        override.add("dtstart", start + timedelta(days=7))
        override.add("dtend", start + timedelta(days=7, minutes=45))
        override.add("location", override_location)
        cal.add_component(override)
    return cal.to_ical()


def test_teaching_location_priorities_and_online_privacy():
    family = NS(address_line1="Familienweg 1", postal_code="15745", city="Wildau")
    assert sync.teaching_location(student=STUDENT) == ADDRESS
    assert sync.teaching_location(student=STUDENT, location="Musikraum") == "Musikraum"
    assert sync.teaching_location(student=STUDENT, family=family) == "Familienweg 1, 15745 Wildau"
    assert sync.teaching_location(guest_address="Sonderadresse") == "Sonderadresse"
    assert sync.teaching_location(zone="Musikraum") == "Musikraum"
    assert sync.teaching_location(student=STUDENT, is_online=True) == ""


def test_single_export_and_old_signature_compatibility():
    item = lesson()
    master = Calendar.from_ical(sync._ical_for_lesson(item)).walk("VEVENT")[0]
    assert str(master["LOCATION"]) == ADDRESS
    link = linked(item)
    item.is_online = True
    assert not sync._signature_matches(link)
    master = Calendar.from_ical(sync._ical_for_lesson(item)).walk("VEVENT")[0]
    assert not str(master.get("LOCATION", ""))
    assert str(master["X-STUDIOSYNC-ONLINE"]) == "1"
    link.synced_signature = sync._lesson_signature(item, include_online=False)
    assert sync._signature_matches(link)


@pytest.mark.parametrize("online", [False, True])
def test_series_creation_exports_address_and_online_marker(monkeypatch, online):
    client = MagicMock()
    client.calendar.return_value.save_event.return_value = MagicMock()
    monkeypatch.setattr(sync, "_settings", lambda user: {"icloud_calendar_url": CALENDAR_URL})
    monkeypatch.setattr(sync, "_credentials", lambda user: ("test", "test"))
    monkeypatch.setattr(sync, "_discover", lambda client: [{"url": CALENDAR_URL}])
    monkeypatch.setattr(sync, "_connect", lambda *args: nullcontext(client))
    monkeypatch.setattr(sync.transaction, "atomic", nullcontext)
    monkeypatch.setattr(sync, "_import_series", MagicMock())
    user = NS(id="owner")
    teacher = NS(id="teacher", studio=NS(owner_id="owner", pk="studio"))
    sync.create_icloud_series(user, student=STUDENT, teacher=teacher, start=START,
                             end=START+timedelta(minutes=45), frequency="weekly", is_online=online)
    content = client.calendar.return_value.save_event.call_args.args[0]
    master = Calendar.from_ical(content).walk("VEVENT")[0]
    assert str(master.get("LOCATION", "")) == ("" if online else ADDRESS)
    assert str(master["X-STUDIOSYNC-ONLINE"]) == ("1" if online else "0")
    assert master.get("RRULE")


def test_repair_fills_master_without_touching_existing_exception():
    raw = calendar(override_location="Anderer Ort")
    links = [linked(lesson()), linked(lesson(START + timedelta(days=7), location="Anderer Ort"))]
    result, reason, changes, ongoing = plan_locations(raw, links, NOW)
    assert reason == "ready" and changes == 1 and not ongoing
    cal, master, overrides = sync._master_and_overrides(result)
    assert str(master["LOCATION"]) == ADDRESS
    assert str(next(iter(overrides.values()))["LOCATION"]) == "Anderer Ort"
    del master["LOCATION"]
    assert normalized(cal.to_ical()) == normalized(raw)
    assert plan_locations(result, links, NOW)[0] is None


def test_repair_preserves_existing_master_and_skips_online_or_dirty():
    links = [linked(lesson()), linked(lesson(START + timedelta(days=7)))]
    assert plan_locations(calendar(location="Vorhandener Ort"), links, NOW)[0] is None
    online = [linked(lesson(is_online=True)), linked(lesson(START+timedelta(days=7), is_online=True))]
    assert plan_locations(calendar(), online, NOW)[0] is None
    links[0].synced_signature = "stale"
    assert plan_locations(calendar(), links, NOW)[1] == "local_changes"


def test_repair_reports_inherited_location_on_ongoing_series():
    start = NOW - timedelta(days=2)
    raw = calendar(start=start)
    links = [linked(lesson(start)), linked(lesson(start+timedelta(days=7)))]
    result, reason, changes, ongoing = plan_locations(raw, links, NOW)
    assert result and reason == "ready" and changes == 1 and ongoing

def test_repair_fills_explicit_empty_override_without_replacing_master():
    raw = calendar(location="Vorhandener Ort", override_location="")
    links = [linked(lesson(location="Vorhandener Ort")), linked(lesson(START+timedelta(days=7)))]
    result, reason, changes, ongoing = plan_locations(raw, links, NOW)
    assert reason == "ready" and changes == 1 and not ongoing
    cal, master, overrides = sync._master_and_overrides(result)
    assert str(master["LOCATION"]) == "Vorhandener Ort"
    override = next(iter(overrides.values()))
    assert str(override["LOCATION"]) == ADDRESS
    del override["LOCATION"]
    override.add("LOCATION", "")
    assert normalized(cal.to_ical()) == normalized(raw)
