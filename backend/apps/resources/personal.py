"""Provision stable personal folders without repurposing existing folders."""

from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.core.models import Student, Studio, User

from .models import ResourceFolder


def _roster(studio_id):
    return ResourceFolder.objects.get_or_create(
        studio_id=studio_id, kind="students", defaults={"name": "Schüler", "audience": "admin"}
    )[0]


def _personal(student, roster):
    folder, created = ResourceFolder.objects.get_or_create(
        student=student,
        defaults={
            "studio_id": student.studio_id, "parent": roster, "kind": "personal",
            "audience": "admin", "name": student.user.get_full_name().strip(),
        },
    )
    return folder, created


@transaction.atomic
def provision_studio(studio):
    Studio.objects.select_for_update().get(pk=studio.pk)
    roster = _roster(studio.pk)
    return sum(
        _personal(student, roster)[1]
        for student in studio.students.select_related("user").iterator(chunk_size=200)
    )


@receiver(post_save, sender=Student)
def provision_new_student(sender, instance, created, raw=False, **kwargs):
    if created and not raw:
        with transaction.atomic():
            Studio.objects.select_for_update().get(pk=instance.studio_id)
            _personal(instance, _roster(instance.studio_id))


@receiver(post_save, sender=User)
def update_personal_folder_name(sender, instance, created, raw=False, update_fields=None, **kwargs):
    if raw or created or (update_fields and not {"first_name", "last_name"}.intersection(update_fields)):
        return
    name = instance.get_full_name().strip()
    ResourceFolder.objects.filter(student__user=instance, kind="personal").exclude(name=name).update(name=name)
