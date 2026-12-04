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
    lesson = SimpleNamespace(scheduled_start=new, scheduled_end=new.replace(minute=45),
                             student_id=1, student=SimpleNamespace(user=SimpleNamespace(get_full_name=lambda: "Test Student")))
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


import pytest
from datetime import timedelta
from django.utils import timezone
from rest_framework.test import APIClient
from apps.lessons.models import Lesson, LessonShiftMail
from apps.lessons.serializers import LessonCreateSerializer
from apps.lessons.shift_mail import deliver_shift_mail


@pytest.mark.django_db
def test_studio_switch_default_off_and_persistent_admin_only(admin_user, studio, student):
    client = APIClient()
    client.force_authenticate(admin_user)
    result = client.patch("/api/core/studios/current/", {"settings": {"lesson_shift_email_enabled": True}}, format="json")
    assert result.status_code == 200, result.data
    studio.refresh_from_db()
    assert studio.settings["lesson_shift_email_enabled"] is True
    assert client.patch("/api/core/studios/current/", {"settings": {"lesson_shift_email_enabled": "false"}}, format="json").status_code == 400
    client.force_authenticate(student.user)
    assert client.patch(f"/api/core/studios/{studio.pk}/", {"settings": {"lesson_shift_email_enabled": False}}, format="json").status_code == 403
    studio.refresh_from_db()
    assert studio.settings["lesson_shift_email_enabled"] is True


@pytest.mark.django_db
def test_actual_shift_queues_once_and_worker_claim_is_idempotent(studio, student, teacher):
    start = timezone.now() + timedelta(days=3)
    lesson = Lesson.objects.create(studio=studio, student=student, teacher=teacher,
                                   scheduled_start=start, scheduled_end=start + timedelta(minutes=45))
    # Default disabled: no mail even when times change.
    serializer = LessonCreateSerializer()
    lesson = serializer.update(lesson, {"scheduled_start": start + timedelta(hours=1),
                                       "scheduled_end": start + timedelta(hours=1, minutes=45)})
    assert not LessonShiftMail.objects.exists()
    studio.settings = {**(studio.settings or {}), "lesson_shift_email_enabled": True}
    studio.save(update_fields=["settings"])
    with patch("apps.lessons.shift_mail.recipients", return_value=[(student.user, "valid@example.org")]):
        lesson = serializer.update(lesson, {"scheduled_start": start + timedelta(hours=2),
                                           "scheduled_end": start + timedelta(hours=2, minutes=45)})
        serializer.update(lesson, {"scheduled_start": lesson.scheduled_start, "scheduled_end": lesson.scheduled_end})
        assert LessonShiftMail.objects.count() == 1
        mail = LessonShiftMail.objects.get()
        with patch("apps.core.tasks.send_email_async", return_value=True) as send:
            assert deliver_shift_mail(mail.pk) is True
            assert deliver_shift_mail(mail.pk) is False
            send.assert_called_once()
        mail.refresh_from_db()
        assert mail.state == "sent"
        serializer.update(lesson, {"status": "cancelled"})
        assert LessonShiftMail.objects.count() == 1


@pytest.mark.django_db
def test_pending_shift_respects_switch_at_delivery(studio, student, teacher):
    start = timezone.now() + timedelta(days=3)
    lesson = Lesson.objects.create(studio=studio, student=student, teacher=teacher,
                                   scheduled_start=start, scheduled_end=start + timedelta(minutes=45))
    mail = LessonShiftMail.objects.create(lesson=lesson, recipient=student.user, address="valid@example.org",
                                          subject="Test", context={})
    with patch("apps.core.tasks.send_email_async") as send:
        assert deliver_shift_mail(mail.pk) is False
        send.assert_not_called()
    mail.refresh_from_db()
    assert mail.state == "skipped"
