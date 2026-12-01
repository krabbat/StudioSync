"""Read access to materials through a pupil's studio and existing grants."""

from django.db.models import Q


def resources_visible_to_student(queryset, student):
    """Apply the same pupil grants to library entries and protected downloads."""
    return queryset.filter(studio_id=student.studio_id).filter(
        Q(is_public=True)
        | Q(shared_with_students=student)
        | Q(band__in=student.bands.filter(studio_id=student.studio_id))
    ).distinct()
