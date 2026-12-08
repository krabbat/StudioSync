"""Studio-wide delivered units, based on reviewed imports and actual lessons."""
from collections import defaultdict
from datetime import timezone as utc
from django.db.models import Q
from apps.core.models import AlumniImport, Student
from apps.lessons.models import Lesson, LessonParticipant


def slot_key(start, end):
    return tuple(value.astimezone(utc.utc).replace(microsecond=0).isoformat()
                 for value in (start, end))


def studio_lifetime_totals(studio, now):
    pupils = Student.objects.filter(studio=studio, user__role="student")
    # Count each actual teaching appointment only once, including group lessons
    # and explicitly completed participants. Recitals are not tuition units.
    lessons = Lesson.objects.filter(studio=studio, scheduled_start__lte=now,
        lesson_type__in=("private", "makeup", "group", "workshop")).filter(
            Q(status="completed") | Q(participants__status="completed")
        ).distinct()
    actual = list(lessons.values_list("pk", "student_id", "scheduled_start", "scheduled_end", "created_at"))
    lookup = defaultdict(list)
    by_id = {}
    for pk, pupil, start, end, created in actual:
        slot = slot_key(start, end)
        by_id[pk] = (slot, created)
        if pupil:
            lookup[(pupil, slot)].append((pk, created))
    for pupil, pk in LessonParticipant.objects.filter(lesson_id__in=by_id.keys(),
            student__studio=studio).filter(Q(status="completed") | Q(status="inherit",lesson__status="completed")).values_list("student_id","lesson_id"):
        slot, created = by_id[pk]
        lookup[(pupil, slot)].append((pk, created))
    historical = 0
    matched = set()
    for batch in AlumniImport.objects.filter(studio=studio, student__in=pupils).order_by("created_at","pk").iterator():
        # Imported counts are already net of overlapping existing lessons at
        # import time. Only subsequently created matching appointments need
        # deduplication here; preserve manually reviewed counts.
        count = batch.lesson_count
        later = {pk for slot in batch.slots
                 for pk, created in lookup.get((batch.student_id, tuple(slot)), [])
                 if created > batch.created_at and pk not in matched}
        overlap = min(count, len(later))
        matched.update(sorted(later, key=str)[:overlap])
        historical += count - overlap
    return {"students": pupils.count(), "lessons": len(actual) + historical}
