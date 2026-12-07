from datetime import datetime, timedelta, timezone
from types import SimpleNamespace as NS

from icalendar import Calendar, Event

from apps.lessons.management.commands.export_icloud_student_history import (
    HEADERS, calendar_rows, safe_cell,
)
from apps.lessons.icloud_sync import LOCAL_TZ


def event(uid, name, start, address="", **properties):
    e = Event()
    e.add("uid", uid)
    e.add("summary", name)
    e.add("dtstart", start)
    e.add("dtend", start + timedelta(minutes=45))
    e.add("dtstamp", datetime(2020, 1, 1, tzinfo=timezone.utc))
    if address:
        e.add("location", address)
    for k, v in properties.items():
        e.add(k.replace("_", "-"), v)
    return e


def resource(*events):
    cal = Calendar()
    cal.add("prodid", "-//Export tests//DE")
    cal.add("version", "2.0")
    for e in events:
        cal.add_component(e)
    return NS(data=cal.to_ical())


def test_history_export_expands_series_and_preserves_latest_known_address():
    start = datetime(2020, 3, 23, 16, tzinfo=LOCAL_TZ)
    second = start + timedelta(days=7)
    third = start + timedelta(days=14)
    fourth = start + timedelta(days=21)
    master = event("series", "Test Schüler", start, "Alte Straße 1",
                   rrule={"freq": "weekly", "count": 4}, exdate=second)
    moved = event("series", "Test Schüler", third + timedelta(days=1), "Neue Straße 2",
                  recurrence_id=third)
    duplicate = event("duplicate", "test schüler", start, "Alte Straße 1")
    future = event("future", "Test Schüler", start + timedelta(days=365))
    group = event("group", "Familie Beispiel", fourth)
    calendar = NS(events=lambda: [resource(master, moved), resource(duplicate), resource(future), resource(group)])
    pupil = NS(pk="existing", is_active=True, user=NS(first_name="Test", last_name="Schüler",
                                                     get_full_name=lambda: "Test Schüler"))
    rows, stats = calendar_rows(calendar, [pupil], now=start + timedelta(days=30))
    result = [dict(zip(HEADERS, row)) for row in rows]
    single = next(r for r in result if r["StudioSync-ID"] == "existing")
    assert single["Erster Termin"] == "2020-03-23"
    assert single["Letzter Termin"] == "2020-04-13"
    assert single["Unterrichtseinheiten laut Kalender"] == 3
    assert single["Unterrichtsminuten laut Kalender"] == 135
    assert single["Absagen"] == 1
    assert single["Letzte bekannte Anschrift"] == "Alte Straße 1"
    assert single["Weitere Anschriften"] == "Neue Straße 2"
    assert single["Schülerstatus"] == "Aktiv"
    assert single["Übernehmen (ja/nein)"] == "nein"
    assert stats["duplicates"] == 1
    family = next(r for r in result if r["Kalendertitel"] == "Familie Beispiel")
    assert family["Vorname (korrigieren)"] == ""
    assert "Teilnehmer manuell aufteilen" in family["Prüfhinweise"]


def test_history_export_excludes_cancelled_and_future_and_handles_duration():
    start = datetime(2020, 1, 6, 14, tzinfo=LOCAL_TZ)
    held = event("one", "Anna Beispiel", start, "Testweg 3")
    del held["DTEND"]
    held.add("duration", timedelta(minutes=30))
    cancelled = event("cancelled", "Anna Beispiel", start+timedelta(days=7), status="CANCELLED")
    noted = event("note", "Anna Beispiel", start+timedelta(days=14), description="abgesagt")
    rows, stats = calendar_rows(NS(events=lambda: [resource(held), resource(cancelled), resource(noted)]),
                                [], now=start+timedelta(days=20))
    row = dict(zip(HEADERS, rows[0]))
    assert row["Unterrichtseinheiten laut Kalender"] == 1
    assert row["Unterrichtsminuten laut Kalender"] == 30
    assert row["Absagen"] == 2
    assert row["Vorname (korrigieren)"] == "Anna"
    assert row["Übernehmen (ja/nein)"] == ""
    assert stats["past_occurrences"] == 1


def test_csv_cells_do_not_execute_calendar_formulas():
    assert safe_cell("=1+1") == "'=1+1"
    assert safe_cell("  @test") == "'  @test"
    assert safe_cell("Test Schüler") == "Test Schüler"
    assert safe_cell(44) == 44
