import logging
from django.db.models.signals import post_save
from django.dispatch import receiver
from django_q.tasks import async_task

from apps.core.tasks import send_email_async
from .lesson_email import lesson_email_content
from .models import Lesson

logger = logging.getLogger(__name__)


@receiver(post_save, sender=Lesson)
def notify_lesson_scheduled(sender, instance, created, **kwargs):
    """Preserve existing recipient scope and notification preferences."""
    if not created:
        return
    try:
        from apps.notifications.models import Notification
        Notification.notify_lesson_scheduled(instance)
        recipients = []
        if instance.teacher and instance.teacher.user:
            recipients.append(instance.teacher.user)
        if instance.student and instance.student.user:
            recipients.append(instance.student.user)
        for recipient in recipients:
            if recipient.wants_notification("lesson_scheduled", "email"):
                subject, context = lesson_email_content(instance, recipient)
                async_task(send_email_async, subject, recipient.email,
                           "emails/lesson_scheduled.html", context)
                logger.info("Triggered lesson creation email for recipient %s", recipient.pk)
    except Exception as exc:
        logger.error("Error sending lesson creation notifications: %s", type(exc).__name__)
