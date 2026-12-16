"""Separate, versioned pupil contributions to original Markdown and PNG notes."""
from copy import deepcopy
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.core.files.base import ContentFile
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from apps.resources.models import Resource
from apps.core.views.family_access import portal_grants, allowed_students
from .models import TeachingNoteContribution
from . import text_notes, handwritten_notes as notes


def queryset(student, kind, folder):
    return text_notes.resources(student, folder) if kind == "text" else notes.archive_resources(student, folder)


def contribution_data(row):
    if row is None:
        return None
    return {
        "author": row.author_name, "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(), "version": row.updated_at.isoformat(),
        **row.content,
    }


def decorate(student, kind, rows):
    ids = [row["id"] for row in rows]
    contributions = {str(c.resource_id): c for c in TeachingNoteContribution.objects.filter(resource_id__in=ids)}
    return [{**row, "has_contribution": str(row["id"]) in contributions,
             "preview_version": row.get("version", "") + ":" +
                 (contributions[str(row["id"])].updated_at.isoformat() if str(row["id"]) in contributions else "")}
            for row in rows]


def detail(student, kind, data):
    row = TeachingNoteContribution.objects.filter(resource_id=data["id"]).first()
    return {**data, "contribution": contribution_data(row)}


class LayerTextInput(text_notes.TextNoteInput):
    pass


class LayerDrawingInput(notes.NoteInput):
    def validate(self, data):
        # An existing contribution may be cleared, including its first empty
        # save. A new empty root is rejected below.
        notes.encode_drawing(data["drawing"])
        if sum(len(s["points"]) for s in data["drawing"]["strokes"]) > 16000:
            raise serializers.ValidationError("note_too_large")
        return data


def blank_drawing(drawing):
    return {**deepcopy(drawing), "strokes": []}


def ensure_geometry(base, drawing):
    # A layer cannot change the paper grid or shift the protected original.
    for key, default in (("paper", "blank"), ("musicHeader", False), ("pianoLayout", None)):
        if drawing.get(key, default) != base.get(key, default):
            raise serializers.ValidationError("protected_paper")
    if drawing.get("height", 450) < base.get("height", 450):
        raise serializers.ValidationError("protected_paper")


@transaction.atomic
def save(student, actor, kind, data):
    # The pupil and explicitly authorized family accounts share the working
    # layer; the teacher's original remains separate.
    own = actor.role == "student" and student.user_id == actor.pk
    family = actor.role in ("student", "parent") and any(
        allowed_students(grant).filter(pk=student.pk).exists()
        for grant in portal_grants(actor)
    )
    if actor.role != "admin" and not (own or family):
        raise PermissionDenied()
    # Lock the same studio as the existing note and material write paths.
    folder = notes.folder_for(student, create=True, actor=student.studio.owner)
    root = queryset(student, kind, folder).select_for_update().filter(pk=data["id"]).first()
    # Do not let a stale request for another author's layer initialize a
    # replacement note at an existing resource ID.
    field = "markdown" if kind == "text" else "drawing"
    content = {field: data[field]}
    existing = root is not None
    if not existing:
        if actor.role == "admin":
            raise PermissionDenied()
        if data["version"] or Resource.objects.filter(pk=data["id"]).exists():
            return Response({"code": "note_conflict"}, status=409)
        if kind == "text":
            if not data["markdown"].strip():
                raise serializers.ValidationError("empty_note")
            root = Resource(id=data["id"], studio_id=student.studio_id, folder=folder,
                uploaded_by=actor, category=text_notes.CATEGORY, resource_type="other",
                title="", mime_type="text/markdown", is_public=False, inherits_folder_access=False)
            root.title = text_notes.note_title(root, data["markdown"], timezone.now())
            text_notes.replace_markdown(root, "")
        else:
            if not data["drawing"]["strokes"]:
                raise serializers.ValidationError("empty_note")
            root = Resource(id=data["id"], studio_id=student.studio_id, folder=folder,
                uploaded_by=actor, category=notes.CATEGORY, tags=[data["topic"]], resource_type="image",
                mime_type="image/png", title=f"{data['title']} – {timezone.localtime():%d.%m.%Y %H:%M}",
                is_public=False, inherits_folder_access=False)
            base_bytes = notes.render_note(blank_drawing(data["drawing"]))
            root.file.save(f"notiz-{root.pk}.png", ContentFile(base_bytes), save=False)
            root.file_size = len(base_bytes)
            root.save()
    if kind == "drawing":
        if root.tags != [data["topic"]]:
            from django.http import Http404
            raise Http404
        ensure_geometry(notes.read_note(root), data["drawing"])
        # Validate rendering limits without altering the original PNG.
        notes.render_note(data["drawing"])
    row = TeachingNoteContribution.objects.select_for_update().filter(resource=root).first()
    if row is None:
        if actor.role == "admin":
            raise PermissionDenied()
        if data["version"]:
            return Response({"code": "note_conflict"}, status=409)
        row = TeachingNoteContribution(resource=root, author=actor,
            author_name=actor.get_full_name() or actor.email, content=content)
        row.save()
    else:
        # Keep the original author and record the actual last editor.
        if row.content.get(field) != content[field]:
            if row.updated_at.isoformat() != data["version"]:
                return Response({"code": "note_conflict"}, status=409)
            row.content = {**content, "last_editor": actor.get_full_name() or actor.email}
            row.save(update_fields=["content", "updated_at"])
    base = text_notes.metadata(root, text_notes.read_markdown(root)) if kind == "text" else notes.note_data(root)
    return Response({**base, "base_version": base["version"], "version": row.updated_at.isoformat(),
        "has_contribution": True, "contribution": contribution_data(row),
        "preview_version": base["version"] + ":" + row.updated_at.isoformat(),
        "can_edit": actor.role == "admin"}, status=200 if existing else 201)
