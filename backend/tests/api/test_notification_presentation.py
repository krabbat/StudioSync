from datetime import datetime, timedelta, timezone

import pytest

from apps.notifications.models import Notification
from apps.notifications.presentation import TITLES, notification_text, time_ago
from apps.notifications.serializers import NotificationSerializer


@pytest.mark.parametrize("language,expected", [
    ("de", "02.12.2026, 16:30 Uhr"),
    ("en", "02 Dec 2026, 16:30"),
])
def test_new_lesson_timezone(language, expected):
    title, body = notification_text("lesson_scheduled", "New Lesson Scheduled",
        "Lesson with Test Koßagk scheduled for 2026-12-02T15:30:00+00:00", language)
    assert expected in body
    assert "Test Koßagk" in body
    assert title == ("Neuer Unterrichtstermin" if language == "de" else "New Lesson Scheduled")


def test_summer_reminder_and_legacy_date():
    _, body = notification_text("lesson_reminder", "Upcoming Lesson Reminder",
        "Your Klavier lesson is coming up on 2026-07-02T15:30:00+00:00", "de")
    assert "02.07.2026, 17:30 Uhr" in body
    _, body = notification_text("lesson_scheduled", "New Lesson Scheduled",
        "Lesson with Test Koßagk scheduled for December 04 at 04:30 PM", "de")
    assert "4. Dezember, 16:30 Uhr" in body
    assert "Test Koßagk" in body


def test_message_bodies_and_unknown_templates_are_not_translated():
    assert notification_text("new_message", "New Message from Test Koßagk",
        "Hello, my lesson is tomorrow.", "de") == (
        "Neue Nachricht von Test Koßagk", "Hello, my lesson is tomorrow.")
    assert notification_text("system_update", "Custom title", "Custom message", "de") == (
        "Custom title", "Custom message")
    assert notification_text("document_pending", "Document Requires Signature",
        "Please review and sign: Test's Document", "de")[1] == "Bitte prüfen und unterschreiben: Test's Document"


def test_title_mapping_covers_every_model_type():
    assert set(TITLES) == {key for key, _ in Notification.NOTIFICATION_TYPES}
    for key, title in Notification.NOTIFICATION_TYPES:
        assert notification_text(key, title, "custom body", "de")[1] == "custom body"


def test_relative_times():
    now = datetime(2026, 12, 2, 15, tzinfo=timezone.utc)
    assert time_ago(now - timedelta(days=1), now, "de") == "Vor 1 Tag"
    assert time_ago(now - timedelta(days=2), now, "de") == "Vor 2 Tagen"
    assert time_ago(now - timedelta(minutes=5), now, "en") == "5 minutes ago"


def test_serialization_is_bilingual_without_writing_to_database():
    from apps.core.models import User
    user = User(email="test@example.com", first_name="Test", last_name="User", preferences={})
    obj = Notification(user=user, title="New Lesson Scheduled",
        notification_type="lesson_scheduled", message="Your Piano lesson is scheduled for December 04 at 04:30 PM",
        created_at=datetime(2026, 12, 2, 15, tzinfo=timezone.utc))
    data = NotificationSerializer(obj).data
    assert data["title"] == "Neuer Unterrichtstermin"
    assert data["localized"]["en"]["title"] == "New Lesson Scheduled"
    assert obj.title == "New Lesson Scheduled"
