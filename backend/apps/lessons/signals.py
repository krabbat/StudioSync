import logging
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Lesson

logger = logging.getLogger(__name__)


@receiver(post_save, sender=Lesson)
def notify_lesson_scheduled(sender, instance, created, **kwargs):
    """New lessons create internal notifications only."""
    if not created:
        return
    try:
        from apps.notifications.models import Notification
        Notification.notify_lesson_scheduled(instance)
    except Exception as exc:
        logger.error("Error creating lesson notifications: %s", type(exc).__name__)
