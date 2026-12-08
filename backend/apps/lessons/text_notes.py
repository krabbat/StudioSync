"""Student-scoped Markdown resources in the existing personal Notizen folder."""
from hashlib import sha256
from uuid import uuid4
from zoneinfo import ZoneInfo
from django.core.files.base import ContentFile
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from apps.resources.models import Resource
from .handwritten_notes import folder_for

CATEGORY = "studiosync_text_note"
MAX_BYTES = 256_000


class TextNoteInput(serializers.Serializer):
    id = serializers.UUIDField()
    version = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    markdown = serializers.CharField(max_length=MAX_BYTES, allow_blank=True, trim_whitespace=False)

    def validate_markdown(self, value):
        if "\x00" in value or len(value.encode("utf-8")) > MAX_BYTES:
            raise serializers.ValidationError("invalid_note")
        return value


def resources(student, folder):
    if folder is None:
        return Resource.objects.none()
    return Resource.objects.filter(studio_id=student.studio_id, folder=folder,
        resource_type="other", category=CATEGORY, band__isnull=True)


def version_for(resource, markdown):
    return sha256((resource.updated_at.isoformat() + "\n" + markdown).encode("utf-8")).hexdigest()


def metadata(resource, markdown=None):
    value = {"id": str(resource.pk), "title": resource.title,
             "created_at": resource.created_at.isoformat(),
             "updated_at": resource.updated_at.isoformat()}
    if markdown is not None:
        value["version"] = version_for(resource, markdown)
    return value


def read_markdown(resource):
    try:
        if not resource.file or resource.file.size > MAX_BYTES:
            raise ValueError()
        with resource.file.open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError()
        return raw.decode("utf-8")
    except (OSError, UnicodeError, ValueError):
        raise serializers.ValidationError("invalid_note_file") from None


def list_notes(student):
    return [metadata(row) for row in resources(student, folder_for(student)).order_by("-created_at", "-pk")]


def get_note(student, note_id):
    row = get_object_or_404(resources(student, folder_for(student)), pk=note_id)
    markdown = read_markdown(row)
    return {**metadata(row, markdown), "markdown": markdown}


@transaction.atomic
def save_note(student, actor, data):
    folder = folder_for(student, create=True, actor=actor)
    row = resources(student, folder).select_for_update().filter(pk=data["id"]).first()
    content = data["markdown"]
    existing = row is not None
    if existing:
        previous = read_markdown(row)
        if previous == content:
            return Response(metadata(row, previous))
        if version_for(row, previous) != data["version"]:
            return Response({"code": "note_conflict"}, status=409)
    else:
        if data["version"] or Resource.objects.filter(pk=data["id"]).exists():
            return Response({"code": "note_conflict"}, status=409)
        if not content.strip():
            raise serializers.ValidationError("empty_note")
        stamp = timezone.localtime(timezone=ZoneInfo("Europe/Berlin")).strftime("%Y-%m-%d_%H-%M-%S")
        row = Resource(id=data["id"], studio_id=student.studio_id, folder=folder,
            uploaded_by=actor, category=CATEGORY, resource_type="other",
            title=stamp + "_" + str(data["id"])[:8] + ".md", mime_type="text/markdown",
            is_public=False, inherits_folder_access=False)
    raw = content.encode("utf-8")
    # Write a new storage object, preserving the database identity and the old
    # file until the database transaction has committed (same pattern as drawings).
    old_name = row.file.name if row.file else None
    storage = row.file.storage
    row.file.save(f"textnotiz-{row.id}-{uuid4()}.md", ContentFile(raw), save=False)
    row.file_size = len(raw)
    row.mime_type = "text/markdown"
    row.save()
    new_name = row.file.name
    if old_name and old_name != new_name:
        def cleanup():
            # Never remove an object still referenced by another resource.
            if not Resource.objects.filter(file=old_name).exists():
                try:
                    storage.delete(old_name)
                except OSError:
                    pass
        transaction.on_commit(cleanup)
    return Response(metadata(row, content), status=200 if existing else 201)
