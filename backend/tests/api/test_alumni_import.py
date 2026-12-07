from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.core import signing
from icalendar import Calendar, Event
from rest_framework.test import APIClient

from apps.core.models import AlumniImport, Student, User, TeachingContract
from apps.core.views.alumni_import import SALT
from apps.lessons.management.commands.export_icloud_student_history import calendar_rows, name_candidate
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
