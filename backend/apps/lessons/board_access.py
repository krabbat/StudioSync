from django.db.models import Q

from apps.core.models import Student
from apps.core.tenancy import studios_for_request
from apps.resources.access import (
    FolderAccess,
    resources_outside_personal,
    resources_visible_to_student,
)
from apps.resources.models import Resource

from .models import Lesson, LessonBoardCategory, StudentGoal

BOARD_STAFF = ("admin", "teacher")
STUDENT_CATEGORIES = {"wishes", "questions", "feedback"}
DEFAULT_CATEGORIES = (
    ("currentPieces", "music", "blue"),
    ("plannedPieces", "list", "violet"),
    ("theory", "book", "violet"),
    ("exercises", "list", "green"),
    ("shortGoals", "target", "blue"),
    ("longGoals", "target", "teal"),
    ("privateNotes", "lock", "amber"),
    ("materials", "folder", "teal"),
    ("history", "clock", "blue"),
    ("wishes", "music", "rose"),
    ("questions", "message", "violet"),
    ("feedback", "message", "teal"),
    ("archive", "archive", "gray"),
)


def board_students(request, *, include_legacy=False):
    user = request.user
    studios = studios_for_request(request)
    if user.role == "admin":
        return Student.objects.filter(studio__in=studios.filter(owner=user), is_active=True)
    if user.role == "student":
        return Student.objects.filter(studio__in=studios, user=user, is_active=True)
    if user.role == "teacher":
        teacher = getattr(user, "teacher_profile", None)
        if teacher:
            lessons = Lesson.objects.filter(studio_id=teacher.studio_id, teacher=teacher)
            assigned = (
                Q(primary_teacher=teacher)
                | Q(pk__in=lessons.values("student_id"))
                | Q(pk__in=lessons.values("participants__student_id"))
                | Q(bands__in=lessons.values("band_id"))
            )
            if include_legacy:
                goals = StudentGoal.objects.filter(teacher=teacher, legacy=True, is_private=False)
                assigned |= Q(pk__in=goals.values("student_id"))
            return (
                Student.objects.filter(studio__in=studios, studio_id=teacher.studio_id, is_active=True)
                .filter(assigned)
                .distinct()
            )
    return Student.objects.none()


def board_entries(request):
    user = request.user
    entries = StudentGoal.objects.filter(student__in=board_students(request, include_legacy=True))
    if user.role == "student":
        return entries.filter(is_private=False).filter(
            Q(category__isnull=True) | Q(category__is_private=False)
        )
    if user.role == "teacher":
        return entries.filter(
            Q(legacy=False, student__in=board_students(request))
            | Q(legacy=True, is_private=False, teacher=getattr(user, "teacher_profile", None))
        )
    return entries


def board_materials(request, student):
    resources = Resource.objects.filter(studio_id=student.studio_id)
    if request.user.role == "student":
        return resources_visible_to_student(resources, student)
    if request.user.role == "teacher":
        return resources_outside_personal(resources, FolderAccess(student.studio_id))
    return resources if request.user.role == "admin" else resources.none()


def ensure_categories(student):
    existing = set(student.board_categories.exclude(key="").values_list("key", flat=True))
    LessonBoardCategory.objects.bulk_create(
        [
            LessonBoardCategory(
                student=student,
                key=key,
                icon=icon,
                color=color,
                position=position,
                is_private=key == "privateNotes",
            )
            for position, (key, icon, color) in enumerate(DEFAULT_CATEGORIES)
            if key not in existing
        ],
        ignore_conflicts=True,
    )
