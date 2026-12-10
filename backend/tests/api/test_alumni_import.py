from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.core import signing
from icalendar import Calendar, Event
from rest_framework.test import APIClient

from apps.core.models import AlumniImport, Student, User, TeachingContract
from apps.core.views.alumni_import import SALT
from apps.lessons.management.commands.export_icloud_student_history import calendar_rows, name_candidate, review_candidate
from apps.students.lesson_history import history_response

URL = "/api/core/calendar/icloud/alumni-import/"


def test_name_filter_accepts_first_names_and_rejects_clear_non_person_events():
    assert name_candidate("Anna")
    assert name_candidate("Anna-Lena von der Heide")
    assert name_candidate("Müller")
    for title in ("Geburtstag Anna", "Zahnarzt", "Klavier", "Urlaub", "Familie Müller", "Anna 123", "Anna abgesagt"):
        assert not name_candidate(title)


def make_event(title, uid, start):
    cal = Calendar()
    cal.add("prodid", "-//Test//DE")
    cal.add("version", "2.0")
    event = Event()
    event.add("uid", uid)
    event.add("dtstamp", start)
    event.add("summary", title)
    event.add("dtstart", start)
    event.add("dtend", start + timedelta(minutes=45))
    event.add("location", "Musterweg 1, 15738 Zeuthen")
    cal.add_component(event)
    return SimpleNamespace(data=cal.to_ical())


def test_calendar_query_filters_and_exposes_occurrence_slots():
    start = datetime(2014, 1, 2, 15, tzinfo=timezone.utc)
    calendar = SimpleNamespace(events=lambda: [
        make_event("Anna", "a", start), make_event("Anna", "b", start),
        make_event("Zahnarzt", "c", start), make_event("Geburtstag Anna", "d", start),
    ])
    details = []
    _, stats = calendar_rows(calendar, [], now=start+timedelta(days=2),
                             from_date=date(2012, 1, 1), names_only=True, details=details)
    assert len(details) == 1
    assert details[0]["row"]["Vorname (korrigieren)"] == "Anna"
    assert details[0]["row"]["Nachname (korrigieren)"] == ""
    assert len(details[0]["slots"]) == 1
    assert stats["duplicates"] == 1
    assert stats["non_name"] == 2


def test_review_candidate_accepts_shared_names_and_address_suffixes():
    for title in (
        "Anna Beispiel, Ben Muster", "Anna Beispiel und Ben Muster",
        "Anna Beispiel & Ben Muster", "Familie Muster",
        "Anna Beispiel Ben Muster Goethestr. 33",
        "Anna Beispiel, Ben Muster, Alte Straße 12a",
    ):
        assert review_candidate(title), title
        assert not name_candidate(title), title
    for title in ("Zahnarzt", "Geburtstag Anna, Ben", "Urlaub", "Anna 123",
                  "Anna abgesagt", "Meeting, Ben", "Familie"):
        assert not review_candidate(title), title


def test_preview_keeps_shared_and_address_titles_with_original_slots():
    start = datetime(2014, 1, 2, 15, tzinfo=timezone.utc)
    titles = [
        ("Anna Beispiel, Ben Muster", 133),
        ("Ben Muster Anna Beispiel", 76),
        ("Ben Muster Anna Beispiel Goethestr. 33", 1),
    ]
    events = []
    for index, (title, count) in enumerate(titles):
        for day in range(count):
            events.append(make_event(title, f"{index}-{day}", start + timedelta(days=day)))
    events.append(make_event("Zahnarzt", "non-name", start))
    details = []
    _, stats = calendar_rows(SimpleNamespace(events=lambda: events), [],
                             now=start+timedelta(days=200), names_only=True, details=details)
    assert stats["past_occurrences"] == 210
    assert stats["non_name"] == 1
    by_title = {item["row"]["Kalendertitel"]: item for item in details}
    for title, count in titles:
        assert len(by_title[title]["slots"]) == count
        assert by_title[title]["row"]["Unterrichtseinheiten laut Kalender"] == count
    for title in (titles[0][0], titles[2][0]):
        row = by_title[title]["row"]
        assert row["Vorname (korrigieren)"] == ""
        assert row["Nachname (korrigieren)"] == ""


def payload(studio, title="Anna", day="2014-01-02", target=None):
    slots = [[day+"T15:00:00+00:00", day+"T15:45:00+00:00"]]
    return {
        "action": "import",
        "token": signing.dumps({"owner": str(studio.owner_id), "studio": str(studio.pk),
                                "source": "a"*64, "title": title, "slots": slots}, salt=SALT),
        "first_name": title.split()[0], "last_name": " ".join(title.split()[1:]),
        "first_date": day, "last_date": day, "lesson_count": 1,
        "address": "Musterweg 1, 15738 Zeuthen", "target": target,
    }


@pytest.mark.django_db
def test_new_alumni_are_inactive_no_login_and_retry_is_idempotent(authenticated_client, studio):
    data = payload(studio)
    response = authenticated_client.post(URL, data, format="json")
    assert response.status_code == 200, response.data
    pupil = Student.objects.get(pk=response.data["student_id"])
    assert not pupil.is_active and not pupil.user.is_active
    assert not pupil.user.is_approved and not pupil.user.has_usable_password()
    assert pupil.user.email.endswith(".invalid")
    assert pupil.enrollment_date == date(2014,1,2)
    assert pupil.last_lesson_date == date(2014,1,2)
    assert pupil.contract_end_date == date(2014,1,2)
    dates = authenticated_client.get(f"/api/students/{pupil.pk}/contract/").data
    assert dates["contract"] is None
    assert str(dates["contract_start_date"]) == "2014-01-02"
    assert str(dates["contract_end_date"]) == "2014-01-02"
    assert dates["has_alumni_history"]
    assert pupil.postal_code == "15738"
    assert pupil.city == "Zeuthen"
    assert not TeachingContract.objects.filter(student=pupil).exists()
    assert history_response(pupil)["alumni_history"]["lesson_count"] == 1
    assert history_response(pupil)["shared_lessons_total"] == 1
    retry = authenticated_client.post(URL, data, format="json")
    assert retry.status_code == 200 and retry.data["already"]
    assert AlumniImport.objects.filter(student=pupil).count() == 1
    # Inactive pupils are visible only when explicitly requested in lists.
    def ids(response):
        data = response.data
        return {str(row["id"]) for row in (data.get("results", []) if isinstance(data, dict) else data)}
    assert str(pupil.pk) not in ids(authenticated_client.get("/api/students/"))
    assert str(pupil.pk) in ids(authenticated_client.get("/api/students/?include_inactive=true"))


@pytest.mark.django_db
def test_merge_keeps_existing_name_activity_and_deduplicates_alias(authenticated_client, studio, student):
    student.is_active = True
    student.save(update_fields=["is_active"])
    before = student.user.get_full_name()
    data = payload(studio, title="Alter Name", target=str(student.pk))
    response = authenticated_client.post(URL, data, format="json")
    assert response.status_code == 200, response.data
    # The same time slot under another alias is marked reviewed but not counted again.
    duplicate = authenticated_client.post(URL, payload(studio, title="Andere Schreibweise", target=str(student.pk)), format="json")
    assert duplicate.status_code == 200, duplicate.data
    additional = authenticated_client.post(URL, payload(studio, title="Früherer Name", day="2014-02-01", target=str(student.pk)), format="json")
    assert additional.status_code == 200, additional.data
    student.refresh_from_db()
    assert student.is_active and student.user.get_full_name() == before
    assert student.contract_end_date is None
    assert history_response(student)["alumni_history"]["lesson_count"] == 2
    assert AlumniImport.objects.filter(student=student).count() == 3


@pytest.mark.django_db
def test_cross_studio_and_student_import_denied(authenticated_client, studio, student):
    data = payload(studio)
    data["token"] = signing.dumps({"owner": str(student.user_id), "studio": str(studio.pk),
                                  "source": "a"*64, "title": "Anna", "slots": []}, salt=SALT)
    assert authenticated_client.post(URL, data, format="json").status_code == 403
    client = APIClient()
    client.force_authenticate(user=student.user)
    assert client.post(URL, payload(studio), format="json").status_code == 403


def draft_payload(studio, title="Anna"):
    from hashlib import sha256
    from apps.core.views.alumni_import import source_key
    from apps.lessons.icloud_notes import normal
    calendar = "https://caldav.icloud.com/example/calendar/"
    source = source_key(calendar)
    data = payload(studio, title)
    claims = signing.loads(data.pop("token"), salt=SALT)
    claims["source"] = source
    data.pop("action")
    data.update(id=sha256((source+normal(title)).encode()).hexdigest(),
                title=title, token=signing.dumps(claims, salt=SALT),
                target="", other_addresses="", instrument="", hint="",
                selected=True, imported=False, partial=False, edited=True)
    return dict(action="save_draft", revision=0, calendar=calendar,
                from_date="2012-01-01", rows=[data], hidden=[], search="Ann",
                sort_key="address", sort_asc=False, show_hidden=False, scroll_top=450)


@pytest.mark.django_db
def test_draft_roundtrip_and_conflict(authenticated_client, studio):
    data = draft_payload(studio)
    data["rows"][0]["first_name"] = "Anne"
    data["rows"][0]["address"] = "Korrigierte Anschrift"
    saved = authenticated_client.post(URL, data, format="json")
    assert saved.status_code == 200, saved.data
    assert saved.data["revision"] == 1
    loaded = authenticated_client.get(URL, {"draft": "1"})
    assert loaded.status_code == 200, loaded.data
    state = loaded.data["draft"]["state"]
    assert state["rows"][0]["selected"]
    assert state["rows"][0]["first_name"] == "Anne"
    assert state["rows"][0]["address"] == "Korrigierte Anschrift"
    assert state["sort_key"] == "address" and not state["sort_asc"]
    assert state["scroll_top"] == 450
    assert authenticated_client.post(URL, data, format="json").status_code == 409
    data["revision"] = 1
    data["hidden"] = [data["rows"][0]["id"]]
    assert authenticated_client.post(URL, data, format="json").status_code == 200
    state = authenticated_client.get(URL, {"draft": "1"}).data["draft"]["state"]
    assert state["hidden"] == data["hidden"]
    assert not state["rows"][0]["selected"]


@pytest.mark.django_db
def test_draft_restore_reconciles_real_import(authenticated_client, studio):
    data = draft_payload(studio)
    assert authenticated_client.post(URL, data, format="json").status_code == 200
    row = authenticated_client.get(URL, {"draft": "1"}).data["draft"]["state"]["rows"][0]
    response = authenticated_client.post(URL, dict(row, action="import", target=None), format="json")
    assert response.status_code == 200, response.data
    restored = authenticated_client.get(URL, {"draft": "1"}).data["draft"]["state"]["rows"][0]
    assert restored["imported"] and not restored["selected"]
    assert restored["target"] == response.data["student_id"]


@pytest.mark.django_db
def test_draft_rejects_tampered_identity(authenticated_client, studio):
    data = draft_payload(studio)
    data["rows"][0]["id"] = "f"*64
    response = authenticated_client.post(URL, data, format="json")
    assert response.status_code == 403
    assert authenticated_client.get(URL, {"draft": "1"}).data["draft"] is None


@pytest.mark.django_db
def test_update_previously_imported_students_keeps_draft_and_active_contracts(authenticated_client, studio, student):
    from apps.core.models import AlumniImportDraft
    original = authenticated_client.post(URL, payload(studio), format="json")
    assert original.status_code == 200
    pupil = Student.objects.get(pk=original.data["student_id"])
    # Simulate the old version: only the batch and the student's enrollment were stored.
    pupil.contract_end_date = None
    pupil.save(update_fields=["contract_end_date"])
    student.is_active = True
    student.save(update_fields=["is_active"])
    assert authenticated_client.post(URL, payload(studio, title="Aktiv", target=str(student.pk)), format="json").status_code == 200
    draft = draft_payload(studio, "Noch offen")
    assert authenticated_client.post(URL, draft, format="json").status_code == 200
    before = AlumniImportDraft.objects.get(studio=studio, owner=studio.owner)
    state, revision = before.state, before.revision
    result = authenticated_client.post(URL, {"action": "repair_dates"}, format="json")
    assert result.status_code == 200, result.data
    assert result.data == {"updated": 1, "unchanged": 0, "protected": 1}
    pupil.refresh_from_db()
    student.refresh_from_db()
    assert pupil.contract_end_date == date(2014, 1, 2)
    assert student.is_active and student.contract_end_date is None
    assert AlumniImportDraft.objects.get(pk=before.pk).state == state
    assert AlumniImportDraft.objects.get(pk=before.pk).revision == revision
    assert authenticated_client.get(URL, {"draft": 1}).data["draft"]["state"]["rows"][0]["selected"]
    retry = authenticated_client.post(URL, {"action": "repair_dates"}, format="json")
    assert retry.data["updated"] == 0
    assert AlumniImport.objects.filter(student=pupil).count() == 1
    # Manually corrected dates are not overwritten.
    endpoint = f"/api/students/{pupil.pk}/contract/"
    updated = authenticated_client.patch(endpoint, {"contract_start_date": "2014-01-03", "contract_end_date": "2014-02-01"}, format="json")
    assert updated.status_code == 200, updated.data
    assert updated.data["contract"] is None
    assert not TeachingContract.objects.filter(student=pupil).exists()
    authenticated_client.post(URL, {"action": "repair_dates"}, format="json")
    pupil.refresh_from_db()
    assert pupil.enrollment_date == date(2014, 1, 3)
    assert pupil.contract_end_date == date(2014, 2, 1)
    assert history_response(pupil)["shared_lessons_total"] == 1
    assert str(history_response(pupil)["contract_start_date"]) == "2014-01-03"


@pytest.mark.django_db
def test_archival_merge_extends_imported_end(authenticated_client, studio):
    first = authenticated_client.post(URL, payload(studio), format="json")
    pupil = Student.objects.get(pk=first.data["student_id"])
    result = authenticated_client.post(URL, payload(studio, title="Neuer Name", day="2015-03-01", target=str(pupil.pk)), format="json")
    assert result.status_code == 200, result.data
    pupil.refresh_from_db()
    assert pupil.enrollment_date == date(2014, 1, 2)
    assert pupil.contract_end_date == date(2015, 3, 1)
    assert not pupil.is_active


@pytest.mark.django_db
def test_repair_keeps_existing_inactive_financial_contract(authenticated_client, studio, student):
    student.is_active = False
    student.save(update_fields=["is_active"])
    contract = TeachingContract.objects.create(student=student,
        contract_start_date=date(2016, 1, 1), contract_year_start=date(2016, 1, 1),
        lesson_minutes=45, monthly_amount=135)
    response = authenticated_client.post(URL, payload(studio, title="Archivvertrag", target=str(student.pk)), format="json")
    assert response.status_code == 200, response.data
    result = authenticated_client.post(URL, {"action": "repair_dates"}, format="json")
    assert result.data == {"updated": 0, "unchanged": 0, "protected": 1}
    student.refresh_from_db()
    contract.refresh_from_db()
    assert student.contract_end_date is None
    assert contract.contract_start_date == date(2016, 1, 1)
    assert contract.monthly_amount == 135
