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
