"""Optional emails for committed, actual lesson time changes."""
import logging
from zoneinfo import ZoneInfo
from django.db import transaction
from django.utils import timezone
from django_q.tasks import async_task
from apps.core.mail_outbound import _recipient_address, _valid_email
from apps.core.models import Studio
from .models import LessonShiftMail
from .group_titles import lesson_group_title

logger = logging.getLogger(__name__)


def enabled(studio_id):
    values = Studio.objects.filter(pk=studio_id).values_list("settings", flat=True).first() or {}
    return values.get("lesson_shift_email_enabled") is True


def wants_shift_mail(user):
    prefs = user.preferences or {}
    return (user.is_active and user.wants_notification("lesson_scheduled", "email")
            and (prefs.get("communication") or {}).get("email_lessons", True) is not False)


def recipients(lesson):
    """One address per actual recipient, using established student contact routing."""
    result = {}
    teacher = lesson.teacher.user
    if wants_shift_mail(teacher):
        address = _valid_email(teacher.email)
        if address:
            result[address.casefold()] = (teacher, address)
    students = [lesson.student] if lesson.student_id else [
        p.student for p in lesson.participants.select_related("student__user", "student__family__primary_parent")
        if p.status == "inherit"
    ]
    for student in students:
        if not student.is_active or not wants_shift_mail(student.user):
            continue
        address, _ = _recipient_address(student)
        address = address or _valid_email(student.user.email)
        if not address:
            continue
        recipient = student.user
        parent = student.family.primary_parent if student.family_id else None
        if parent and (parent.email or "").casefold() == address.casefold():
            if not wants_shift_mail(parent):
                continue
            recipient = parent
        result.setdefault(address.casefold(), (recipient, address))
    return list(result.values())


def shift_content(lesson, recipient, old_start, old_end):
    german = (recipient.preferences or {}).get("language", "de") != "en"
    tz = ZoneInfo("Europe/Berlin")
    def span(start, end):
        fmt = "%d.%m.%Y, %H:%M" if german else "%d %b %Y, %H:%M"
        return f"{timezone.localtime(start, tz).strftime(fmt)} – {timezone.localtime(end, tz).strftime(fmt)}" + (" Uhr" if german else "")
    old = span(old_start, old_end)
    new = span(lesson.scheduled_start, lesson.scheduled_end)
    subject = "Unterrichtstermin verschoben" if german else "Lesson rescheduled"
    if lesson.student_id:
        name = lesson.student.user.get_full_name()
    else:
        name = lesson_group_title(lesson) or (lesson.band.name if lesson.band_id else lesson.guest_name)
    lesson_label = "Unterricht" if german else "Lesson"
    greeting = ("Hallo" if german else "Hello") + " " + recipient.first_name + ","
    intro = "Dein Unterrichtstermin wurde verschoben." if german else "Your lesson has been rescheduled."
    old_label, new_label = ("Bisheriger Termin", "Neuer Termin") if german else ("Previous appointment", "New appointment")
    return subject, {
        "lesson_language": "de" if german else "en",
        "recipient_name": recipient.first_name,
        "intro": intro, "old_label": old_label, "new_label": new_label,
        "old_time": old, "new_time": new, "lesson_name": name, "lesson_label": lesson_label,
        "plain_text": f"{greeting}\n\n{intro}\n\n{lesson_label}: {name}\n{old_label}: {old}\n{new_label}: {new}",
    }


def _enqueue(mail_id):
    try:
        async_task("apps.lessons.shift_mail.deliver_shift_mail", str(mail_id))
    except Exception:
        logger.exception("Could not queue lesson shift mail %s", mail_id)


def queue_shift_mails(lesson, old_times):
    """Caller holds a row lock and transaction; creation and no-op never qualify."""
    old_start, old_end, old_status = old_times
    if old_status != "scheduled" or lesson.status != "scheduled":
        return
    if (old_start, old_end) == (lesson.scheduled_start, lesson.scheduled_end):
        return
    if lesson.scheduled_start <= timezone.now() or not enabled(lesson.studio_id):
        return
    for user, address in recipients(lesson):
        subject, context = shift_content(lesson, user, old_start, old_end)
        mail = LessonShiftMail.objects.create(lesson=lesson, recipient=user, address=address,
                                              subject=subject, context=context)
        transaction.on_commit(lambda mid=mail.pk: _enqueue(mid))


def deliver_shift_mail(mail_id):
    """Claim once before SMTP. Never retry an ambiguous/failed SMTP attempt."""
    from apps.core.tasks import send_email_async
    with transaction.atomic():
        mail = LessonShiftMail.objects.select_for_update().filter(pk=mail_id, state="pending").first()
        if not mail:
            return False
        lesson = mail.lesson
        if not enabled(lesson.studio_id) or lesson.status != "scheduled" or lesson.scheduled_start <= timezone.now() or not any(
            user.pk == mail.recipient_id and address.casefold() == mail.address.casefold()
            for user, address in recipients(lesson)
        ):
            mail.state = "skipped"
            mail.save(update_fields=["state"])
            return False
        mail.state = "attempted"
        mail.save(update_fields=["state"])
    sent = send_email_async(mail.subject, mail.address, "emails/lesson_shift.html", dict(mail.context))
    LessonShiftMail.objects.filter(pk=mail_id).update(state="sent" if sent else "failed")
    return sent



def requeue_pending_shift_mails():
    """Recover a committed row if broker submission failed; claims prevent repeats."""
    for mail_id in LessonShiftMail.objects.filter(state="pending").order_by("created_at").values_list("pk", flat=True)[:100]:
        _enqueue(mail_id)
