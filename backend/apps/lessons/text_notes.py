"""Student-scoped Markdown resources in the existing personal Notizen folder."""
from hashlib import sha256
import re
import unicodedata
from pathlib import PurePosixPath
from uuid import uuid4
from zoneinfo import ZoneInfo
from django.core.files.base import ContentFile
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from apps.core.models import Studio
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


def heading_slug(markdown):
    """First ATX heading outside fenced code, with safe Unicode filename."""
    fence = None
    heading = ""
    for line in markdown.splitlines():
        marker = re.match(r"^ {0,3}(`{3,}|~{3,})", line)
        if marker:
            token = marker.group(1)
            if fence is None:
                fence = token
            elif token[0] == fence[0] and len(token) >= len(fence):
                fence = None
            continue
        if fence is None:
            match = re.match(r"^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$", line)
            if match:
                heading = match.group(1)
                break
    heading = re.sub(r"</?u>", "", heading)
    heading = unicodedata.normalize("NFC", heading)
    # Keep letters, digits and internal hyphens; remove separators, controls
    # and markup. Limit UTF-8 bytes for FileField/storage name length.
    slug = re.sub(r"[^\w-]+", "_", heading, flags=re.UNICODE).strip("_-")
    return slug[:48].encode("utf-8")[:48].decode("utf-8", "ignore").rstrip("_-") or "Notiz"


def note_title(row, markdown, created_at):
    stamp = timezone.localtime(created_at, ZoneInfo("Europe/Berlin")).strftime("%Y-%m-%d_%H-%M")
    stem = stamp + "-" + heading_slug(markdown)
    title = stem + ".md"
    siblings = Resource.objects.filter(studio_id=row.studio_id, folder_id=row.folder_id).exclude(pk=row.pk)
    index = 2
    while siblings.filter(title__iexact=title).exists():
        title = f"{stem}_{index}.md"
        index += 1
    return title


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
        row = Resource(id=data["id"], studio_id=student.studio_id, folder=folder,
            uploaded_by=actor, category=CATEGORY, resource_type="other",
            title="", mime_type="text/markdown",
            is_public=False, inherits_folder_access=False)
    # On a deliberate edit, update the title to reflect the current heading.
    # Old untouched resources are never renamed in bulk.
    row.title = note_title(row, content, row.created_at if existing else timezone.now())
    replace_markdown(row, content)
    return Response(metadata(row, content), status=200 if existing else 201)


def replace_markdown(row, content):
    """Replace bytes atomically from the resource's perspective; retain its ID,
    sharing grants and folder. Storage objects are versioned for rollback safety.
    """
    raw = content.encode("utf-8")
    old_name = row.file.name if row.file else None
    storage = row.file.storage
    # Keep a readable filename for notes. A short version directory makes the
    # object unique without changing the displayed name; general files keep
    # their existing filename (storage may shorten it to fit FileField).
    basename = row.title if row.category == CATEGORY else PurePosixPath(old_name or row.title).name
    if not basename.lower().endswith(".md"):
        basename += ".md"
    # Storage names may be Unicode. The random directory also prevents an
    # overwrite of the previous file even on backends with overwrite enabled.
    row.file.save(f"{uuid4().hex[:12]}/{basename}", ContentFile(raw), save=False)
    row.file_size = len(raw)
    row.mime_type = "text/markdown"
    row.save()
    new_name = row.file.name
    if old_name and old_name != new_name:
        def cleanup():
            if not Resource.objects.filter(file=old_name).exists():
                try:
                    storage.delete(old_name)
                except OSError:
                    pass
        transaction.on_commit(cleanup)
    return row


@transaction.atomic
def delete_note(student, note_id, version):
    # Same lock order as note creation, material editing and deletion.
    Studio.objects.select_for_update().get(pk=student.studio_id)
    row = get_object_or_404(
        resources(student, folder_for(student)).select_for_update(), pk=note_id
    )
    if version_for(row, read_markdown(row)) != version:
        return Response({"code": "note_conflict"}, status=409)
    if row.checkout_count:
        return Response({"code": "has_checkouts"}, status=409)
    name = row.file.name
    storage = row.file.storage
    row.delete()

    def cleanup():
        if name and not Resource.objects.filter(file=name).exists():
            try:
                storage.delete(name)
            except OSError:
                pass

    transaction.on_commit(cleanup)
    return Response(status=204)
