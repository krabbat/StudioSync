from rest_framework import serializers
from rest_framework.fields import empty

from apps.core.models import Student

from .models import Resource, ResourceCheckout, ResourceFolder
from .musicxml import check_musicxml
from .uploads import validate_upload
from .practice import material_file_version
from .thumbnails import source_info, ThumbnailUnsupported


def scope_studio_relations(fields, context, *names):
    view = context.get("view")
    request = context.get("request")
    if hasattr(view, "lock_studio") and request.method not in ("GET", "HEAD", "OPTIONS"):
        for name in names:
            field = fields[name]
            relation = getattr(field, "child_relation", field)
            relation.queryset = relation.queryset.filter(studio=view.studio) if view.studio else relation.queryset.none()


def can_edit(context, obj, owner_id):
    view = context.get("view")
    actor = getattr(context.get("request"), "user", None)
    if not actor or getattr(view, "family_mode", False):
        return False
    if isinstance(obj, ResourceFolder) and obj.kind != "normal":
        return False
    if actor.role in ("admin", "teacher"):
        return True
    folder_id = obj.pk if isinstance(obj, ResourceFolder) else obj.folder_id
    return bool(getattr(view, "student", None) and view.access.personal(folder_id) and actor.pk == owner_id)


class ResourceFolderSerializer(serializers.ModelSerializer):
    """Serializer for virtual resource folders."""

    children_count = serializers.SerializerMethodField()
    resources_count = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()
    first_name = serializers.SerializerMethodField()
    shared_students = serializers.PrimaryKeyRelatedField(
        many=True, required=False, queryset=Student.objects.all(),
    )

    class Meta:
        model = ResourceFolder
        fields = [
            "id",
            "name",
            "parent",
            "kind",
            "audience",
            "shared_students",
            "first_name",
            "can_edit",
            "can_delete",
            "updated_at",
            "children_count",
            "resources_count",
            "created_by",
            "created_at",
        ]
        read_only_fields = ["created_by", "kind", "updated_at"]

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get("request")
        scope_studio_relations(fields, self.context, "parent", "shared_students")
        actor = getattr(request, "user", None)
        if actor and actor.role not in ("admin", "teacher"):
            fields.pop("children_count", None)
            fields.pop("resources_count", None)
            fields.pop("created_by", None)
        return fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        actor = getattr(self.context.get("request"), "user", None)
        if actor and actor.role != "admin":
            data.pop("shared_students", None)
            data.pop("audience", None)
        visible = self.context.get("visible_folder_ids")
        if visible is not None and instance.parent_id not in visible:
            data["parent"] = None
        return data

    def get_first_name(self, obj):
        actor = getattr(self.context.get("request"), "user", None)
        if obj.kind == "personal" and actor and actor.role == "student":
            return actor.first_name
        return None

    def get_can_edit(self, obj):
        return can_edit(self.context, obj, obj.created_by_id)

    def get_can_delete(self, obj):
        view = self.context.get("view")
        if getattr(view, "student", None):
            return obj.pk in view.deletable_folder_ids
        return self.get_can_edit(obj)

    def get_children_count(self, obj):
        actor = getattr(self.context.get("request"), "user", None)
        if actor and actor.role == "teacher":
            return obj.children.filter(kind="normal", studio_id=obj.studio_id).exclude(audience="admin").count()
        return obj.children.count()

    def get_resources_count(self, obj):
        return obj.resources.count()


class ResourceSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.SerializerMethodField()
    file_url = serializers.FileField(source="file", read_only=True)
    file_version = serializers.SerializerMethodField()
    thumbnail_version = serializers.SerializerMethodField()
    is_musicxml = serializers.SerializerMethodField()
    folder_name = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()

    class Meta:
        model = Resource
        fields = [
            "id",
            "title",
            "description",
            "resource_type",
            "file",
            "file_url",
            "file_version",
            "thumbnail_version",
            "is_musicxml",
            "file_size",
            "can_edit",
            "can_delete",
            "updated_at",
            "external_url",
            "tags",
            "category",
            "folder",
            "folder_name",
            "uploaded_by",
            "uploaded_by_name",
            "created_at",
            "is_public",
            "is_lendable",
            "quantity_available",
            "band",
            "instrument",
            "composer",
            "key_signature",
            "tempo",
            "bpm",
            "capo",
            "chord_content",
        ]
        read_only_fields = ["uploaded_by", "file_size"]

    def get_is_musicxml(self, obj):
        return bool(obj.file and check_musicxml(obj.file.storage, obj.file.name))

    def get_file_version(self, obj):
        return material_file_version(obj)

    def get_thumbnail_version(self, obj):
        try:
            return source_info(obj)[1]
        except ThumbnailUnsupported:
            return None

    def get_fields(self):
        fields = super().get_fields()
        scope_studio_relations(fields, self.context, "folder", "band")
        if getattr(self.context.get("view"), "student", None):
            fields["resource_type"].required = False
        return fields

    def get_can_edit(self, obj):
        return can_edit(self.context, obj, obj.uploaded_by_id)

    def get_can_delete(self, obj):
        view = self.context.get("view")
        return self.get_can_edit(obj) and (
            not getattr(view, "student", None) or not obj.checkouts.exists()
        )

    def validate_file(self, file):
        if file:
            validate_upload(file)
        return file

    def update(self, instance, validated_data):
        file = validated_data.get("file", empty)
        if file is not empty:
            validated_data["file_size"] = file.size if file else None
            validated_data["mime_type"] = getattr(file, "content_type", "")
        return super().update(instance, validated_data)

    def get_uploaded_by_name(self, obj):
        if obj.uploaded_by:
            return obj.uploaded_by.get_full_name()
        return "Unknown"

    def get_folder_name(self, obj):
        return obj.folder.name if obj.folder else None

    def create(self, validated_data):
        # Handle tags from FormData (may come as JSON string)
        if "tags" in validated_data and isinstance(validated_data["tags"], str):
            import json

            try:
                validated_data["tags"] = json.loads(validated_data["tags"])
            except (json.JSONDecodeError, TypeError):
                validated_data["tags"] = []

        # Set file size if file is present
        if "file" in validated_data and validated_data["file"]:
            validated_data["file_size"] = validated_data["file"].size
            validated_data["mime_type"] = getattr(validated_data["file"], "content_type", "")

        return super().create(validated_data)

    def validate(self, data):
        """Validate that music resources have required fields"""
        resource_type = data.get("resource_type")
        music_types = ["sheet_music", "chord_chart", "tablature", "lyrics"]

        if resource_type in music_types:
            if not data.get("instrument"):
                raise serializers.ValidationError(
                    {"instrument": "Instrument is required for music resources"}
                )

        return data


class ResourceCheckoutSerializer(serializers.ModelSerializer):
    """Serializer for resource checkouts"""

    resource_title = serializers.ReadOnlyField(source="resource.title")
    student_name = serializers.ReadOnlyField(source="student.user.get_full_name")
    is_overdue = serializers.ReadOnlyField()

    class Meta:
        model = ResourceCheckout
        fields = [
            "id",
            "resource",
            "resource_title",
            "student",
            "student_name",
            "status",
            "checked_out_at",
            "due_date",
            "returned_at",
            "checkout_notes",
            "return_notes",
            "is_overdue",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["checked_out_at", "created_at", "updated_at"]


