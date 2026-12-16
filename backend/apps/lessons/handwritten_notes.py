"""Editable handwritten notes as normal PNG materials in a pupil's own folder."""
import io
import json
import uuid
from zoneinfo import ZoneInfo

from django.core.files.base import ContentFile
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from PIL import Image, ImageDraw, ImageColor, ImageChops, ImageOps, PngImagePlugin
from rest_framework import serializers
from rest_framework.response import Response

from apps.core.models import Studio
from apps.resources.models import Resource, ResourceFolder
from apps.resources.personal import _personal, _roster
from apps.resources.thumbnails import source_info, ThumbnailUnsupported
from .teaching_concept_serializers import DrawingSerializer, ident

CATEGORY = "studiosync_handwritten_note"
META_KEY = "StudioSyncDrawing"
MAX_SOURCE = 900_000


class NoteInput(serializers.Serializer):
    topic = ident()
    title = serializers.CharField(max_length=150)
    drawing = DrawingSerializer()
    id = serializers.UUIDField()
    version = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError("invalid_note")
        encode_drawing(data.get("drawing"))
        return super().to_internal_value(data)

    def validate(self, data):
        # Do not accept an oversized new document; existing notes can be erased.
        if not data["drawing"]["strokes"] and not data["version"]:
            raise serializers.ValidationError("empty_note")
        encode_drawing(data["drawing"])
        if sum(len(s["points"]) for s in data["drawing"]["strokes"]) > 16000:
            raise serializers.ValidationError("note_too_large")
        return data


def encode_drawing(drawing):
    try:
        raw = json.dumps(drawing, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    except (ValueError, TypeError, RecursionError):
        raise serializers.ValidationError("invalid_note") from None
    if len(raw.encode("utf-8")) > MAX_SOURCE:
        raise serializers.ValidationError("note_too_large")
    return raw


def music_system_starts(paper, height=450, music_header=False, piano_layout=None):
    if paper == "piano" and piano_layout == 2:
        return range(100, height - 108 - 3, 184)
    piano = paper == "piano"
    first = (28 if piano else 30) + (48 if music_header else 0)
    last = 138 if piano else 50 if paper == "tab" else 48
    step = 210 if piano else 108
    if not music_header:
        return [first + i*step for i in range(max(1, (height - (166 if piano else 82))//step + 1))]
    return range(first, height - last - 3, step)


def paper_lines(paper, height=450, music_header=False, piano_layout=None):
    if paper == "grid":
        for x in range(0, 1001, 20):
            yield (x, 0, x, height, "#dce1e5")
    if paper in ("grid", "lined"):
        for y in range(0, height + 1, 20):
            yield (0, y, 1000, y, "#dce1e5")
    if paper in ("staff", "tab"):
        for start in music_system_starts(paper, height, music_header):
            for j in range(5 if paper == "staff" else 6):
                y = start + j * (12 if paper == "staff" else 10)
                yield (20 if paper == "staff" else 40, y, 980, y, "#555555")
    if paper == "piano":
        compact = piano_layout == 2
        gap, lower = (9, 72) if compact else (12, 90)
        total = lower + 4 * gap
        for top in music_system_starts(paper, height, music_header, piano_layout):
            for y0 in (top, top + lower):
                for j in range(5):
                    y = y0 + j * gap
                    yield (32, y, 980, y, "#555555")
            yield (32, top, 32, top + total, "#555555")
            # Same versioned geometry as the interactive SVG.
            brace = (
                [(28,0),(24,3),(22,9),(22,31),(18,44),(12,54),(18,64),(22,77),(22,99),(24,105),(28,108)]
                if compact else
                [(28,0),(24,4),(22,12),(22,40),(18,56),(12,69),(18,82),(22,98),(22,126),(24,134),(28,138)]
            )
            for (x1,y1),(x2,y2) in zip(brace, brace[1:]):
                yield (x1, top+y1, x2, top+y2, "#555555")


def render_note(drawing, *, transparent=False):
    source = encode_drawing(drawing)
    scale = 2
    height = drawing.get("height", 450)
    image = Image.new("RGB", (2000, height*scale), "#fffdf8")
    draw = ImageDraw.Draw(image)
    for x1, y1, x2, y2, color in paper_lines(drawing["paper"], height, drawing.get("musicHeader", False), drawing.get("pianoLayout")):
        draw.line((x1*scale, y1*scale, x2*scale, y2*scale), fill=color, width=scale)
    if drawing["paper"] == "tab":
        for start in music_system_starts("tab", height, drawing.get("musicHeader", False)):
            for j, char in enumerate("TAB"):
                draw.text((10*scale, (start+2+j*18)*scale), char, fill="#555555", font_size=20)
    # Erase only ink, not the paper template. Keep operations in drawing order.
    ink = Image.new('RGBA', image.size) if transparent or any(s.get('tool') == 'eraser' for s in drawing['strokes']) else None
    rasterized_area = 0
    for stroke in drawing["strokes"]:
        points = [(round(p["x"]*scale), round(p["y"]*scale)) for p in stroke["points"]]
        width = max(1, round(stroke["width"]*scale))
        color = ImageColor.getrgb(stroke["color"])
        # Rasterize onto a small bounding rectangle instead of allocating a
        # whole page for each stroke; marker alpha applies to the whole stroke.
        left = max(0, min(p[0] for p in points) - width)
        top = max(0, min(p[1] for p in points) - width)
        right = min(image.width, max(p[0] for p in points) + width + 1)
        bottom = min(image.height, max(p[1] for p in points) + width + 1)
        if right <= left or bottom <= top:
            continue
        rasterized_area += (right-left)*(bottom-top)
        if rasterized_area > 240_000_000:
            raise serializers.ValidationError("note_too_large")
        mask = Image.new("L", (right-left, bottom-top))
        pen = ImageDraw.Draw(mask)
        local = [(x-left, y-top) for x,y in points]
        alpha = round(255*stroke.get("opacity", .35 if stroke["marker"] else 1))
        pressures = [p.get("pressure") for p in stroke["points"]]
        widths = [max(1, round(width*(.35+.65*p))) if p is not None else width for p in pressures]
        if len(local) > 1:
            for a, b, wa, wb in zip(local, local[1:], widths, widths[1:]):
                pen.line((*a, *b), fill=alpha, width=max(1, round((wa+wb)/2)))
        for (x,y), w in zip(local, widths):
            radius = w/2
            pen.ellipse((x-radius,y-radius,x+radius,y+radius),fill=alpha)
        if ink is None:
            # Keep previous rendering byte-for-byte for notes without erasures.
            image.paste(color, (left, top, right, bottom), mask)
        elif stroke.get('tool') == 'eraser':
            region = ink.crop((left, top, right, bottom))
            region.putalpha(ImageChops.multiply(region.getchannel('A'), ImageOps.invert(mask)))
            ink.paste(region, (left, top))
        else:
            layer = Image.new('RGBA', mask.size, color)
            layer.putalpha(mask)
            ink.alpha_composite(layer, dest=(left, top))
    if transparent:
        image = ink
    elif ink is not None:
        image.paste(ink, (0, 0), ink.getchannel('A'))
    metadata = PngImagePlugin.PngInfo()
    metadata.add_itxt(META_KEY, source, zip=True)
    stream = io.BytesIO()
    image.save(stream, format="PNG", pnginfo=metadata)
    if stream.tell() > 8_000_000:
        raise serializers.ValidationError("note_too_large")
    return stream.getvalue()


def preview_note(resource, contribution=None):
    """Small composite preview; the original resource is never modified."""
    base = read_note(resource)
    if contribution:
        base["height"] = max(base.get("height", 450), contribution.get("height", 450))
    with Image.open(io.BytesIO(render_note(base))) as source:
        image = source.convert("RGB")
    if contribution:
        with Image.open(io.BytesIO(render_note(contribution, transparent=True))) as overlay:
            image.paste(overlay, (0, 0), overlay)
    image.thumbnail((440, 300), Image.Resampling.LANCZOS)
    output = io.BytesIO()
    image.save(output, format="PNG")
    output.seek(0)
    return output


def read_note(resource):
    try:
        if not resource.file or not 0 < resource.file.size <= 8_000_000:
            raise ValueError("invalid_size")
        with resource.file.open("rb") as f, Image.open(f, formats=["PNG"]) as image:
            if image.width != 2000 or not 900 <= image.height <= 6000:
                raise ValueError("invalid_size")
            height = image.height
            raw = image.text[META_KEY]
            if len(raw.encode("utf-8")) > MAX_SOURCE:
                raise ValueError("invalid_size")
            data = json.loads(raw)
        validator = DrawingSerializer(data=data)
        validator.is_valid(raise_exception=True)
        if height != 2 * validator.validated_data.get("height", 450):
            raise ValueError("invalid_height")
        return dict(validator.validated_data)
    except (OSError, ValueError, KeyError, TypeError, SyntaxError, Image.DecompressionBombError):
        raise serializers.ValidationError("invalid_note_file") from None


def folder_for(student, *, create=False, actor=None):
    if create:
        Studio.objects.select_for_update().get(pk=student.studio_id)
    personal = ResourceFolder.objects.filter(studio_id=student.studio_id,
        kind="personal", student=student, parent__kind="students",
        parent__studio_id=student.studio_id, parent__parent__isnull=True).first()
    if personal is None and create:
        existing = ResourceFolder.objects.filter(student=student).exists()
        if existing:
            raise serializers.ValidationError("invalid_personal_folder")
        personal, _ = _personal(student, _roster(student.studio_id))
    if personal is None:
        return None
    lookup = {"studio_id": student.studio_id, "parent": personal, "kind": "normal", "name": "Notizen"}
    if create:
        return ResourceFolder.objects.get_or_create(
            **lookup, defaults={"audience": "inherit", "created_by": actor}
        )[0]
    return ResourceFolder.objects.filter(**lookup).first()


def archive_resources(student, folder):
    if folder is None:
        return Resource.objects.none()
    return Resource.objects.filter(studio_id=student.studio_id, folder=folder,
        resource_type="image", category=CATEGORY, band__isnull=True)


def topic_resources(student, folder, topic):
    # JSON containment is not portable to the SQLite test environment.
    return [resource for resource in archive_resources(student, folder).order_by("-created_at", "-pk")
            if resource.tags == [topic]]


def note_data(resource):
    try:
        _, thumbnail_version = source_info(resource)
    except ThumbnailUnsupported:
        thumbnail_version = None
    return {"id": str(resource.pk), "title": resource.title, "resource_type": "image",
            "file_url": resource.file.url if resource.file else None,
            "thumbnail_version": thumbnail_version, "external_url": "", "folder": str(resource.folder_id),
            "can_edit": True, "topic": resource.tags[0], "created_at": resource.created_at.isoformat(),
            "updated_at": resource.updated_at.isoformat(), "version": resource.updated_at.isoformat()}


def list_notes(student, topic=None):
    folder = folder_for(student)
    resources = (archive_resources(student, folder).order_by("-created_at", "-pk")
                 if topic is None else topic_resources(student, folder, topic))
    return [note_data(resource) for resource in resources
            if isinstance(resource.tags, list) and len(resource.tags) == 1
            and isinstance(resource.tags[0], str)]


def get_note(student, topic, note_id):
    resource = get_object_or_404(archive_resources(student, folder_for(student)), pk=note_id)
    if resource.tags != [topic]:
        from django.http import Http404
        raise Http404
    return {**note_data(resource), "drawing": read_note(resource)}


@transaction.atomic
def save_note(student, actor, data):
    folder = folder_for(student, create=True, actor=actor)
    resource = archive_resources(student, folder).select_for_update().filter(pk=data["id"]).first()
    existing = resource is not None
    if existing:
        if resource.tags != [data["topic"]]:
            from django.http import Http404
            raise Http404
        previous = read_note(resource)
        # Once the pupil has written on a sheet, keep its template aligned.
        from .models import TeachingNoteContribution
        if TeachingNoteContribution.objects.filter(resource=resource).exists():
            for key, default in (("paper", "blank"), ("musicHeader", False), ("pianoLayout", None)):
                if previous.get(key, default) != data["drawing"].get(key, default):
                    raise serializers.ValidationError("protected_paper")
        if resource.updated_at.isoformat() != data["version"]:
            if previous == data["drawing"]:
                return Response(note_data(resource))
            return Response({"code": "note_conflict"}, status=409)
    else:
        if data["version"] or Resource.objects.filter(pk=data["id"]).exists():
            return Response({"code": "note_conflict"}, status=409)
        resource = Resource(id=data["id"], studio_id=student.studio_id, folder=folder, uploaded_by=actor,
            category=CATEGORY, tags=[data["topic"]], resource_type="image", mime_type="image/png",
            title=f"{data['title']} – {timezone.localtime(timezone=ZoneInfo('Europe/Berlin')):%d.%m.%Y %H:%M}",
            is_public=False, inherits_folder_access=False)
    content = render_note(data["drawing"])
    resource.file.save(f"notiz-{uuid.uuid4()}.png", ContentFile(content), save=False)
    resource.file_size = len(content)
    resource.mime_type = "image/png"
    resource.save()
    return Response(note_data(resource), status=200 if existing else 201)


@transaction.atomic
def delete_note(student, topic, note_id, version):
    Studio.objects.select_for_update().get(pk=student.studio_id)
    resource = get_object_or_404(archive_resources(student, folder_for(student)).select_for_update(), pk=note_id)
    if resource.tags != [topic]:
        from django.http import Http404
        raise Http404
    if resource.updated_at.isoformat() != version:
        return Response({"code": "note_conflict"}, status=409)
    resource.delete()
    return Response(status=204)
