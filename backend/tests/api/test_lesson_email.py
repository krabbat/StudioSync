from datetime import datetime, timezone as utc
from types import SimpleNamespace

from django.template.loader import render_to_string

from apps.lessons.lesson_email import lesson_email_content, lesson_location


def sample_lesson():
    pupil_user = SimpleNamespace(get_full_name=lambda: "Test Koßagk")
    return SimpleNamespace(
        student_id=1,
        student=SimpleNamespace(user=pupil_user, instrument="Klavier",
                                address_line1="Teststraße 1", postal_code="15738", city="Zeuthen"),
        teacher=SimpleNamespace(user=SimpleNamespace(get_full_name=lambda: "Lehrkraft Test")),
        teaching_family_id=None, teaching_group_id=None, room_id=None,
        guest_address="", is_online=False, location="Main Studio",
        scheduled_start=datetime(2026, 12, 2, 15, 30, tzinfo=utc.utc),
        duration_minutes=45,
    )


def test_default_german_scheduled_email():
    lesson = sample_lesson()
    recipient = SimpleNamespace(first_name="Test", preferences={})
    subject, context = lesson_email_content(lesson, recipient)
    assert subject == "Neuer Unterrichtstermin"
    assert context["lesson_start_time"] == "02.12.2026, 16:30 Uhr"
    assert context["location"] == "Teststraße 1, 15738 Zeuthen"
    assert context["student_name"] == "Test Koßagk"
    assert "Ort: Teststraße 1" in context["plain_text"]
    html = render_to_string("emails/lesson_scheduled.html", context)
    assert 'lang="de"' in html
    assert "Alle Rechte vorbehalten." in html
    assert "Main Studio" not in html
    assert "New lesson scheduled" not in html


def test_english_reminder_and_summer_time():
    lesson = sample_lesson()
    lesson.scheduled_start = datetime(2026, 7, 2, 15, 30, tzinfo=utc.utc)
    recipient = SimpleNamespace(first_name="Test", preferences={"language": "en"})
    subject, context = lesson_email_content(lesson, recipient, reminder=True)
    assert subject == "Lesson reminder"
    assert context["lesson_start_time"].endswith("17:30")
    assert "Location:" in context["plain_text"]
    html = render_to_string("emails/lesson_reminder.html", context)
    assert 'lang="en"' in html
    assert "All rights reserved." in html
    assert "Lesson reminder" in html


def test_explicit_and_online_location_and_missing_address():
    lesson = sample_lesson()
    lesson.location = "Raum 2"
    assert lesson_location(lesson, True) == "Raum 2"
    lesson.is_online = True
    assert lesson_location(lesson, True) == "Online"
    lesson.is_online = False
    lesson.location = ""
    lesson.student.address_line1 = lesson.student.postal_code = lesson.student.city = ""
    assert lesson_location(lesson, True) == "Nicht angegeben"
    assert lesson_location(lesson, False) == "Not specified"
