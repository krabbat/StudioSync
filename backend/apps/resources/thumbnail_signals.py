"""Schedule previews only after a material file has been committed."""
import logging

from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver

from .models import Resource
from .thumbnails import discard_resource_thumbnails, supported

logger = logging.getLogger(__name__)


@receiver(pre_save, sender=Resource)
def detect_new_material_file(sender, instance, raw=False, update_fields=None, using=None, **kwargs):
    instance._thumbnail_changed = False
    if raw or (update_fields is not None and "file" not in update_fields):
        return
    if not supported(instance):
        return
    if instance._state.adding or not instance.file._committed:
        instance._thumbnail_changed = True
        return
    previous = sender.objects.using(using).filter(pk=instance.pk).values_list("file", flat=True).first()
    instance._thumbnail_changed = previous != instance.file.name


def enqueue(resource_id):
    try:
        from django_q.tasks import async_task
        async_task("apps.resources.thumbnails.warm_resource_thumbnail", str(resource_id), task_name="Material thumbnail")
    except Exception:
        # An unavailable queue must never invalidate a successful material upload.
        logger.warning("Could not enqueue thumbnail for resource %s", resource_id, exc_info=True)


@receiver(post_save, sender=Resource)
def schedule_new_material_thumbnail(sender, instance, raw=False, using=None, **kwargs):
    if not raw and getattr(instance, "_thumbnail_changed", False):
        transaction.on_commit(lambda pk=instance.pk: enqueue(pk), using=using)


@receiver(post_delete, sender=Resource)
def discard_deleted_material_thumbnail(sender, instance, using=None, **kwargs):
    transaction.on_commit(lambda pk=instance.pk: discard_resource_thumbnails(pk), using=using)
