from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone

from rest_framework import filters, mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.resources.models import ResourceFolder

from .board_access import (
    BOARD_STAFF,
    board_entries,
    board_materials,
    board_students,
    ensure_categories,
)
from .board_serializers import (
    LAYOUT_FIELDS,
    BoardCategorySerializer,
    BoardCommentSerializer,
    BoardEntryDetailSerializer,
    BoardEntrySerializer,
)
from .models import Lesson, LessonBoardCategory, StudentGoal
from .repertoire import suggestions, material_suggestions


def require_staff(request):
    if request.user.role not in BOARD_STAFF:
        raise PermissionDenied()


def get_student(request, raw_id=None, *, lock=False, include_legacy=False):
    queryset = board_students(request, include_legacy=include_legacy)
    if raw_id not in (None, "me"):
        student_id = serializers.UUIDField().run_validation(raw_id)
        queryset = queryset.filter(pk=student_id)
    elif request.user.role != "student":
        raise serializers.ValidationError({"student": "required"})
    student = get_object_or_404(queryset)
    if lock:
        # Lock only the concrete student row, including when teacher scope uses DISTINCT.
        return type(student).objects.select_for_update().get(pk=student.pk)
    return student


class BoardStudentViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]

    def list(self, request):
        require_staff(request)
        students = board_students(request, include_legacy=True).select_related("user")
        return Response([{"id": s.pk, "name": s.user.get_full_name()} for s in students])

    def retrieve(self, request, pk=None):
        student = get_student(request, pk, include_legacy=True)
        ensure_categories(student)
        categories = student.board_categories.filter(retired=False)
        lessons = Lesson.objects.filter(
            studio_id=student.studio_id, scheduled_start__gte=timezone.now(), status="scheduled"
        ).filter(
            Q(student=student) | Q(participants__student=student) | Q(band__in=student.bands.all())
        )
        folder_id = None
        can_manage = request.user.role in BOARD_STAFF
        if request.user.role == "student" or request.user.role == "admin":
            folder_id = (
                ResourceFolder.objects.filter(
                    studio_id=student.studio_id,
                    kind="personal",
                    student=student,
                )
                .values_list("pk", flat=True)
                .first()
            )
        if request.user.role == "student":
            categories = categories.filter(is_private=False)
        if request.user.role == "teacher":
            lessons = lessons.filter(teacher=request.user.teacher_profile)
            can_manage = board_students(request).filter(pk=student.pk).exists()
            if not can_manage:
                categories = categories.filter(key__in=["shortGoals", "archive"], is_private=False)
        return Response(
            {
                "id": student.pk,
                "name": student.user.get_full_name(),
                "instrument": student.instrument,
                "instruments": student.instruments,
                "next_lesson": lessons.order_by("scheduled_start")
                .values_list("scheduled_start", flat=True)
                .first(),
                "material_folder": folder_id,
                "can_manage": can_manage,
                "categories": BoardCategorySerializer(categories, many=True).data,
            }
        )

    @action(detail=True, methods=["get"])
    def materials(self, request, pk=None):
        require_staff(request)
        student = get_student(request, pk)
        resources = board_materials(request, student)
        ids = request.query_params.get("ids")
        search = request.query_params.get("search", "").strip()
        if ids:
            requested = serializers.ListField(
                child=serializers.UUIDField(), max_length=100
            ).run_validation(ids.split(","))
            resources = resources.filter(pk__in=requested)
        elif search:
            resources = resources.filter(Q(title__icontains=search) | Q(composer__icontains=search))
        return Response(
            list(resources.order_by("title", "id").values("id", "title", "resource_type")[:100])
        )

    @action(detail=True, methods=["get"])
    def repertoire(self, request, pk=None):
        require_staff(request)
        student = get_student(request, pk)
        creator_id = request.query_params.get("creator_id")
        if creator_id:
            creator_id = serializers.UUIDField().run_validation(creator_id)
        return Response(suggestions(student, request.query_params.get("creator", "")[:200],
                                    request.query_params.get("title", "")[:200], creator_id))

    @action(detail=True, methods=["get"], url_path="repertoire-materials")
    def repertoire_materials(self, request, pk=None):
        require_staff(request)
        student = get_student(request, pk)
        return Response(material_suggestions(request, student, request.query_params.get("creator", "")[:200],
                                             request.query_params.get("title", "")[:200], request.query_params.get("surname", "")[:100]))

    @action(detail=True, methods=["post"], url_path="apply-layout")
    @transaction.atomic
    def apply_layout(self, request, pk=None):
        require_staff(request)
        student = get_student(request, pk, lock=True)
        changes = serializers.ListField(
            child=serializers.DictField(), max_length=500
        ).run_validation(request.data.get("categories"))
        categories = {str(c.pk): c for c in student.board_categories.filter(retired=False)}
        updates = []
        seen = set()
        for change in changes:
            category_id = str(serializers.UUIDField().run_validation(change.get("id")))
            if category_id not in categories or category_id in seen:
                raise serializers.ValidationError({"categories": "invalid_category"})
            seen.add(category_id)
            category = categories[category_id]
            serializer = BoardCategorySerializer(
                category,
                data={key: change[key] for key in LAYOUT_FIELDS if key in change},
                partial=True,
            )
            serializer.is_valid(raise_exception=True)
            for key, value in serializer.validated_data.items():
                setattr(category, key, value)
            updates.append(category)
        LessonBoardCategory.objects.bulk_update(updates, LAYOUT_FIELDS)
        return Response(
            BoardCategorySerializer(student.board_categories.filter(retired=False), many=True).data
        )

    @action(detail=True, methods=["post"], url_path="apply-template")
    @transaction.atomic
    def apply_template(self, request, pk=None):
        require_staff(request)
        student = get_student(request, pk, lock=True)
        source = get_student(request, request.data.get("source"))
        if source.pk == student.pk or source.studio_id != student.studio_id:
            raise serializers.ValidationError({"source": "invalid_template"})
        ensure_categories(student)
        ensure_categories(source)
        existing = list(student.board_categories.filter(retired=False))
        reused = set()
        rows = list(source.board_categories.filter(retired=False))
        for position, row in enumerate(rows):
            target = next(
                (
                    c
                    for c in existing
                    if c.pk not in reused
                    and c.is_private == row.is_private
                    and (c.key == row.key if row.key else not c.key and c.name == row.name)
                ),
                None,
            )
            if target:
                reused.add(target.pk)
            else:
                target = LessonBoardCategory(
                    student=student, key=row.key, is_private=row.is_private
                )
            for field in LAYOUT_FIELDS:
                setattr(target, field, getattr(row, field))
            target.name = row.name
            target.position = position
            target.save()
        remainder = [c for c in existing if c.pk not in reused]
        for position, category in enumerate(remainder, start=len(rows)):
            category.position = position
        LessonBoardCategory.objects.bulk_update(remainder, ["position"])
        return Response(
            BoardCategorySerializer(student.board_categories.filter(retired=False), many=True).data
        )


class BoardCategoryViewSet(viewsets.GenericViewSet):
    serializer_class = BoardCategorySerializer
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def create(self, request):
        require_staff(request)
        student = get_student(request, request.data.get("student"), lock=True)
        ensure_categories(student)
        last = student.board_categories.filter(retired=False).order_by("-position").first()
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(student=student, position=last.position + 1 if last else 0)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def get_queryset(self):
        return LessonBoardCategory.objects.filter(
            student__in=board_students(self.request), retired=False
        )

    @transaction.atomic
    def partial_update(self, request, pk=None):
        require_staff(request)
        category = self.get_object()
        get_student(request, category.student_id, lock=True)
        category = self.get_object()
        serializer = self.get_serializer(category, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    @transaction.atomic
    def destroy(self, request, pk=None):
        require_staff(request)
        category = self.get_object()
        get_student(request, category.student_id, lock=True)
        category = self.get_object()
        if category.key:
            raise serializers.ValidationError({"category": "standard_category"})
        entries = category.entries.all()
        if entries.exists() and request.data.get("confirm") is not True:
            return Response({"code": "category_has_entries"}, status=status.HTTP_409_CONFLICT)
        entries.filter(archived=False).update(archived=True, updated_at=timezone.now())
        category.retired = True
        category.save(update_fields=["retired"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class BoardEntryViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = BoardEntryDetailSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [filters.SearchFilter]
    search_fields = [
        "title",
        "description",
        "student__user__first_name",
        "student__user__last_name",
    ]

    def get_serializer_class(self):
        return BoardEntrySerializer if self.action == "list" else BoardEntryDetailSerializer

    def get_queryset(self):
        entries = board_entries(self.request).select_related(
            "category", "student__user", "author", "teacher__user", "repertoire_work__creator"
        )
        if self.action == "list":
            student = self.request.query_params.get("student")
            if student:
                entries = entries.filter(
                    student=get_student(self.request, student, include_legacy=True)
                )
            selected = self.request.query_params.get("status")
            if selected:
                entries = entries.filter(status=selected)
        return entries.order_by("-updated_at", "-id")

    def filter_queryset(self, queryset):
        return super().filter_queryset(queryset) if self.action == "list" else queryset

    @transaction.atomic
    def create(self, request):
        student = get_student(request, request.data.get("student"), lock=True)
        serializer = self.get_serializer(
            data=request.data, context={**self.get_serializer_context(), "student": student}
        )
        serializer.is_valid(raise_exception=True)
        serializer.validated_data.setdefault("status", "")
        serializer.validated_data.setdefault("progress_percentage", None)
        serializer.save(student=student, author=request.user, legacy=False)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def locked_entry(self):
        entry = self.get_object()
        get_student(self.request, entry.student_id, lock=True, include_legacy=entry.legacy)
        return self.get_object()

    @transaction.atomic
    def partial_update(self, request, pk=None):
        entry = self.locked_entry()
        if request.user.role == "student" and (entry.legacy or entry.author_id != request.user.pk):
            raise PermissionDenied()
        if {"category", "material_ids", "repertoire_data"} & set(request.data) and request.user.role == "teacher":
            get_student(request, entry.student_id)
        serializer = self.get_serializer(
            entry,
            data=request.data,
            partial=True,
            context={**self.get_serializer_context(), "student": entry.student},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    @transaction.atomic
    def destroy(self, request, pk=None):
        require_staff(request)
        self.locked_entry().delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def comments(self, request, pk=None):
        entry = self.locked_entry()
        serializer = BoardCommentSerializer(
            data=request.data, context=self.get_serializer_context()
        )
        serializer.is_valid(raise_exception=True)
        serializer.save(entry=entry, author=request.user)
        StudentGoal.objects.filter(pk=entry.pk).update(updated_at=timezone.now())
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["patch"], url_path=r"comments/(?P<comment_id>[^/.]+)")
    @transaction.atomic
    def edit_comment(self, request, pk=None, comment_id=None):
        entry = self.locked_entry()
        comment_uuid = serializers.UUIDField().run_validation(comment_id)
        comment = get_object_or_404(
            entry.board_comments.filter(author=request.user), pk=comment_uuid
        )
        serializer = BoardCommentSerializer(
            comment, data=request.data, context=self.get_serializer_context()
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        StudentGoal.objects.filter(pk=entry.pk).update(updated_at=timezone.now())
        return Response(serializer.data)
