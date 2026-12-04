from unittest.mock import patch

from apps.core.email_policy import is_placeholder_address
from apps.core.tasks import send_email_async


def test_placeholder_domains():
    assert is_placeholder_address("Student <student@example.INVALID>")
    assert is_placeholder_address("student@example.invalid.")
    assert not is_placeholder_address("student@example.org")


def test_legacy_queued_lesson_emails_are_suppressed():
    with patch("apps.core.tasks.get_email_settings") as config:
        for template in ("lesson_scheduled", "lesson_reminder", "lesson_cancelled"):
            assert send_email_async("Subject", "real@example.org", f"emails/{template}.html", {}) is False
        assert send_email_async("Subject", "student@example.invalid", "emails/welcome_email.html", {}) is False
        config.assert_not_called()

from datetime import datetime, timezone as utc
from types import SimpleNamespace
from apps.lessons.shift_mail import queue_shift_mails, shift_content
from django.template.loader import render_to_string


def test_shift_has_old_and_new_times_in_both_languages():
    old = datetime(2026, 12, 4, 15, 0, tzinfo=utc.utc)
    old_end = old.replace(minute=45)
    new = old.replace(hour=17)
    lesson = SimpleNamespace(scheduled_start=new, scheduled_end=new.replace(minute=45))
    for language, label in (("de", "Bisheriger Termin"), ("en", "Previous appointment")):
        user = SimpleNamespace(first_name="Test", preferences={"language": language})
        subject, context = shift_content(lesson, user, old, old_end)
        assert "16:00" in context["plain_text"] and "18:00" in context["plain_text"]
        assert label in render_to_string("emails/lesson_shift.html", context)


def test_no_queue_for_unchanged_or_cancelled_lesson():
    start = datetime(2099, 12, 4, 15, 0, tzinfo=utc.utc)
    end = start.replace(minute=45)
    lesson = SimpleNamespace(scheduled_start=start, scheduled_end=end, status="scheduled")
    with patch("apps.lessons.shift_mail.enabled") as enabled:
        queue_shift_mails(lesson, (start, end, "scheduled"))
        queue_shift_mails(lesson, (start, end, "cancelled"))
        enabled.assert_not_called()
