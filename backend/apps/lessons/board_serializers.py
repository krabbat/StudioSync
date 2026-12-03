from django.utils import timezone

from rest_framework import serializers

from .board_access import BOARD_STAFF, STUDENT_CATEGORIES, board_materials
from .models import LessonBoardCategory, LessonBoardComment, StudentGoal
from .repertoire import PIECE_CATEGORIES, RepertoireInput, save_work, work_data

BOARD_ICONS = ["folder", "music", "book", "list", "target", "lock", "clock", "message", "archive"]
BOARD_COLORS = ["blue", "violet", "green", "teal", "amber", "rose", "gray"]
LAYOUT_FIELDS = ("icon", "color", "position", "width", "height", "hidden", "collapsed")


class BoardCategorySerializer(serializers.ModelSerializer):
    icon = serializers.ChoiceField(choices=BOARD_ICONS, required=False)
    color = serializers.ChoiceField(choices=BOARD_COLORS, required=False)
    width = serializers.IntegerField(min_value=1, max_value=3, required=False)
    height = serializers.IntegerField(min_value=1, max_value=3, required=False)
    position = serializers.IntegerField(min_value=0, max_value=1000000, required=False)
    name = serializers.CharField(max_length=100, required=False)

    class Meta:
        model = LessonBoardCategory
        fields = ["id", "key", "name", "is_private", *LAYOUT_FIELDS]
        read_only_fields = ["key"]

    def validate(self, attrs):
        if self.instance is None and not attrs.get("name"):
            raise serializers.ValidationError({"name": "required"})
        if (
            self.instance
            and attrs.get("is_private", self.instance.is_private) != self.instance.is_private
        ):
            raise serializers.ValidationError({"is_private": "fixed_audience"})
        return attrs


class BoardCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.ReadOnlyField(source="author.get_full_name")
    editable = serializers.SerializerMethodField()

    class Meta:
        model = LessonBoardComment
        fields = ["id", "text", "author_name", "created_at", "updated_at", "editable"]
        read_only_fields = ["created_at", "updated_at"]

    def get_editable(self, obj):
        return obj.author_id == self.context["request"].user.pk


class BoardEntrySerializer(serializers.ModelSerializer):
    student_name = serializers.ReadOnlyField(source="student.user.get_full_name")
    category_key = serializers.SerializerMethodField()
    category_name = serializers.SerializerMethodField()
    author_name = serializers.SerializerMethodField()
    editable = serializers.SerializerMethodField()

    class Meta:
        model = StudentGoal
        fields = [
            "id",
            "student",
            "student_name",
            "category",
            "category_key",
            "category_name",
            "title",
            "is_private",
            "archived",
            "status",
            "author_name",
            "editable",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_author_name(self, obj):
        author = obj.author or (obj.teacher.user if obj.teacher_id and obj.legacy else None)
        return author.get_full_name() if author else ""

    def get_category_key(self, obj):
        return obj.category.key if obj.category_id else "shortGoals"

    def get_category_name(self, obj):
        return obj.category.name if obj.category_id else ""

    def get_editable(self, obj):
        user = self.context["request"].user
        return user.role in BOARD_STAFF or (not obj.legacy and obj.author_id == user.pk)


class BoardEntryDetailSerializer(BoardEntrySerializer):
    category = serializers.UUIDField(required=False, allow_null=True, source="category_id")
    materials = serializers.SerializerMethodField()
    repertoire = serializers.SerializerMethodField()
    repertoire_data = RepertoireInput(required=False, allow_null=True, write_only=True)
    comments = BoardCommentSerializer(source="board_comments", many=True, read_only=True)
    material_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, write_only=True, max_length=100
    )
    progress_percentage = serializers.IntegerField(
        min_value=0, max_value=100, allow_null=True, required=False
    )

    class Meta(BoardEntrySerializer.Meta):
        fields = [
            *BoardEntrySerializer.Meta.fields,
            "description",
            "priority",
            "target_date",
            "achieved_date",
            "progress_percentage",
            "materials",
            "material_ids",
            "repertoire",
            "repertoire_data",
            "comments",
        ]
        read_only_fields = ["student", "is_private", "achieved_date", "created_at", "updated_at"]

    def validate(self, attrs):
        request = self.context["request"]
        student = self.context["student"]
        instance = self.instance
        is_student = request.user.role == "student"
        if is_student:
            allowed = {"title", "description"} if instance else {"title", "description", "category"}
            if set(self.initial_data) - allowed:
                raise serializers.ValidationError("student_fields")
        self.validate_category_change(attrs, student, is_student)
        if "repertoire_data" in attrs and attrs["repertoire_data"] is not None:
            category_id = attrs.get("category_id", instance.category_id if instance else None)
            if not student.board_categories.filter(pk=category_id, key__in=PIECE_CATEGORIES, is_private=False).exists():
                raise serializers.ValidationError({"repertoire_data": "invalid_category"})
            if is_student:
                raise serializers.ValidationError("student_fields")
            data = attrs["repertoire_data"]
            name = data["group_name"] if data["kind"] == "group" else " ".join(x for x in (data["first_name"], data["last_name"]) if x)
            if len(name + " – " + data["title"]) > 200:
                raise serializers.ValidationError({"title": "max_length"})
            attrs["title"] = name + " – " + data["title"]
        if "material_ids" in attrs:
            attrs["materials"] = self.resolve_materials(
                request, student, set(attrs.pop("material_ids"))
            )
        if attrs.get("status") == "achieved" and (
            instance is None or instance.achieved_date is None
        ):
            attrs["achieved_date"] = timezone.localdate()
        elif (
            "status" in attrs
            and attrs["status"] != "achieved"
            and instance
            and instance.status == "achieved"
        ):
            attrs["achieved_date"] = None
        return attrs

    def validate_category_change(self, attrs, student, is_student):
        instance = self.instance
        if "category_id" in attrs or instance is None:
            category = student.board_categories.filter(
                pk=attrs.get("category_id"), retired=False
            ).first()
            if category is None or category.key == "archive":
                raise serializers.ValidationError({"category": "invalid_category"})
            if instance and instance.is_private != category.is_private:
                raise serializers.ValidationError({"category": "fixed_audience"})
            if is_student and (category.is_private or category.key not in STUDENT_CATEGORIES):
                raise serializers.ValidationError({"category": "invalid_category"})
            if instance is None:
                attrs["is_private"] = category.is_private
        elif (
            instance
            and instance.category_id
            and instance.category.retired
            and attrs.get("archived") is False
        ):
            raise serializers.ValidationError({"category": "invalid_category"})

    def resolve_materials(self, request, student, ids):
        visible = board_materials(request, student)
        resources = list(visible.filter(pk__in=ids))
        if len(resources) != len(ids):
            raise serializers.ValidationError({"material_ids": "invalid_material"})
        if self.instance:
            # Retain existing links the current editor cannot inspect.
            resources.extend(self.instance.materials.exclude(pk__in=visible.values("pk")))
        return resources

    def get_materials(self, obj):
        resources = board_materials(self.context["request"], obj.student).filter(board_entries=obj)
        return list(resources.order_by("title").values("id", "title", "resource_type", "folder_id"))

    def get_repertoire(self, obj):
        if not obj.repertoire_work_id or obj.repertoire_work.creator.studio_id != obj.student.studio_id:
            return None
        return work_data(obj.repertoire_work)

    def _apply_repertoire(self, data):
        if "repertoire_data" in data:
            value = data.pop("repertoire_data")
            data["repertoire_work"] = save_work(self.context["student"].studio_id, value) if value else None
        return data

    def create(self, validated_data):
        return super().create(self._apply_repertoire(validated_data))

    def update(self, instance, validated_data):
        self._apply_repertoire(validated_data)
        materials = validated_data.pop("materials", None)
        if materials is not None and set(instance.materials.values_list("pk", flat=True)) != {
            item.pk for item in materials
        }:
            validated_data["materials"] = materials
        if any(
            key == "materials" or getattr(instance, key) != value
            for key, value in validated_data.items()
        ):
            return super().update(instance, validated_data)
        return instance
