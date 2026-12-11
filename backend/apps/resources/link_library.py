"""Private staff-only library and media configuration API."""
import stat
import time
import uuid
from urllib.parse import urlsplit

from django.core import signing
from django.http import FileResponse, HttpResponse
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Studio
from .access import material_studios
from .models import LinkMediaStorage, LinkLibraryCategory, LinkLibraryEntry
from .link_media import sftp_connection, scan_videos, playback_url, validate_gateway, relative_path, is_video, remove_video, video_identity
from .link_video_thumbnails import enqueue, get_cached
from .thumbnails import ThumbnailBusy, ThumbnailUnsupported

BUILTINS = set(["repertoire","repertoire:pieces","repertoire:review","repertoire:performance","reading","reading:clefTreble","reading:clefBass","reading:ledger","reading:accidentals","reading:sight","reading:rhythmNotation","rhythm","rhythm:pulse","rhythm:rhythmSense","rhythm:values","rhythm:metres","rhythm:dotted","rhythm:syncopation","rhythm:triplets","rhythm:rhythmIndependence","harmony","harmony:majorMinor","harmony:intervals","harmony:scales","harmony:fifths","harmony:triads","harmony:inversions","harmony:cadences","harmony:harmonicUse","technique","technique:posture","technique:coordination","technique:articulation","technique:sound","technique:fingering","technique:expression","ear","ear:rhythmicEar","ear:melodicEar","ear:intervalEar","ear:harmonicEar","ear:memory","ear:selective","improvisation","improvisation:free","improvisation:motifs","improvisation:rhythmicImpro","improvisation:melodicImpro","improvisation:harmonicImpro","composition","composition:ideas","composition:writeMelody","composition:form","composition:notation","composition:record","projects","projects:projectInterest","projects:projectDevelopIdea","projects:projectInitiative","projects:projectFindWish","projects:projectPossibilities","projects:projectSpecify","projects:projectDecide","projects:projectMotivation","technique:fingerIndependence","technique:handIndependence","technique:thumbUnder","technique:pedal","technique:fretting","technique:picking","technique:barre","technique:stringCrossing","technique:bellows","technique:bassButtons","technique:bellowsChanges","technique:breath","technique:tongue","technique:fingerHoles","technique:register","technique:embouchure","technique:bowing","technique:intonation","technique:shifting","technique:handAlternation","technique:strokeTechnique","technique:rhythmIndependenceTech","pedagogy","pedagogy:motivation","pedagogy:methods"])
SALT = "link-library-video-v1"


def fail(code):
    raise ValidationError({"code": code})


class StaffView(APIView):
    permission_classes = [IsAuthenticated]

    def studio(self, request, admin=False):
        if request.user.role not in (("admin",) if admin else ("admin", "teacher")):
            raise PermissionDenied()
        studio = material_studios(request).order_by("created_at").first()
        if not studio:
            raise PermissionDenied()
        return studio


def storage(studio):
    row = LinkMediaStorage.objects.filter(studio=studio).first()
    if not row or not row.password or not row.gateway_secret:
        fail("storage_required")
    return row


class StorageFields(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    host = serializers.RegexField(r"^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$")
    port = serializers.IntegerField(min_value=1, max_value=65535)
    username = serializers.CharField(max_length=200)
    password = serializers.CharField(max_length=1024, required=False, trim_whitespace=False, write_only=True)
    fingerprint = serializers.RegexField(r"^SHA256:[A-Za-z0-9+/]{43}$")
    root = serializers.CharField(max_length=500)
    gateway = serializers.URLField(max_length=500)
    gateway_secret = serializers.RegexField(r"^[0-9a-fA-F]{64}$", required=False, write_only=True)
    quota_gb = serializers.IntegerField(min_value=1, max_value=100000)

    def validate_root(self, value):
        if not value.startswith("/"):
            fail("invalid_root")
        if value == "/":
            return value  # Dedicated, restricted SFTP accounts may be chrooted.
        try:
            relative_path(value.strip("/"))
        except ValueError:
            fail("invalid_root")
        return value.rstrip("/")

    def validate_gateway(self, value):
        try:
            return validate_gateway(value)
        except ValueError:
            fail("invalid_gateway")


def storage_data(row):
    if not row:
        return {"configured": False}
    data = StorageFields(row).data
    data.update(password_set=bool(row.password), gateway_secret_set=bool(row.gateway_secret))
    return data


class StorageView(StaffView):
    def get(self, request):
        studio = self.studio(request, admin=True)
        return Response(storage_data(LinkMediaStorage.objects.filter(studio=studio).first()))

    @transaction.atomic
    def put(self, request):
        studio = self.studio(request, admin=True)
        Studio.objects.select_for_update().get(pk=studio.pk)
        row = LinkMediaStorage.objects.filter(studio=studio).first()
        form = StorageFields(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if row and LinkLibraryEntry.objects.filter(studio=studio, kind="video").exists():
            if any(getattr(row, field) != data[field] for field in ("host", "port", "username", "root", "gateway")):
                fail("storage_in_use")
        if not row and not all(data.get(k) for k in ("password", "gateway_secret")):
            fail("credentials_required")
        row, _ = LinkMediaStorage.objects.update_or_create(studio=studio, defaults={**data, "revision": uuid.uuid4()})
        return Response(storage_data(row))


class StorageTestView(StaffView):
    def post(self, request):
        row = storage(self.studio(request, admin=True))
        try:
            with sftp_connection(row) as client:
                if not stat.S_ISDIR(client.stat(row.root).st_mode or 0):
                    raise ValueError("Not a directory")
        except Exception:
            fail("sftp_failed")
        return Response({"connected": True})


def category(studio, value):
    if not value or value in BUILTINS:
        return value
    if value.startswith("custom:"):
        try:
            pk = uuid.UUID(value[7:])
        except ValueError:
            fail("invalid_category")
        if LinkLibraryCategory.objects.filter(studio=studio, pk=pk).exists():
            return value
    fail("invalid_category")


def category_data(row):
    return {"id": "custom:" + str(row.pk), "label": row.label, "parentId": row.parent_key or None}


class CategoryFields(serializers.Serializer):
    label = serializers.CharField(max_length=120)
    parentId = serializers.CharField(max_length=160, allow_blank=True, required=False)


def validate_category_tree(studio, row, parent):
    # Validate the resulting whole custom subtree, including descendants.
    parents = {"custom:" + str(pk): key for pk, key in
               LinkLibraryCategory.objects.filter(studio=studio).values_list("pk", "parent_key")}
    parents["custom:" + str(row.pk)] = parent
    for start in parents:
        seen = set()
        current = start
        while current.startswith("custom:"):
            if current in seen or current not in parents or len(seen) >= 8:
                fail("invalid_category")
            seen.add(current)
            current = parents[current]


class CategoryView(StaffView):
    @transaction.atomic
    def post(self, request):
        studio = self.studio(request)
        Studio.objects.select_for_update().get(pk=studio.pk)
        form = CategoryFields(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        parent = category(studio, data.get("parentId", ""))
        if parent.startswith("custom:"):
            # Bound custom depth; no circular parent can be created.
            current = parent
            for _ in range(8):
                if not current.startswith("custom:"):
                    break
                current = LinkLibraryCategory.objects.get(studio=studio, pk=current[7:]).parent_key
            else:
                fail("invalid_category")
        if LinkLibraryCategory.objects.filter(studio=studio).count() >= 500:
            fail("category_limit")
        row = LinkLibraryCategory.objects.create(studio=studio, label=data["label"], parent_key=parent)
        return Response(category_data(row), status=201)


class CategoryDetailView(StaffView):
    @transaction.atomic
    def patch(self, request, pk):
        studio = self.studio(request)
        Studio.objects.select_for_update().get(pk=studio.pk)
        row = get_object_or_404(LinkLibraryCategory, studio=studio, pk=pk)
        form = CategoryFields(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        parent = category(studio, data.get("parentId", row.parent_key))
        validate_category_tree(studio, row, parent)
        row.label = data["label"]
        row.parent_key = parent
        row.save(update_fields=["label", "parent_key"])
        return Response(category_data(row))

    @transaction.atomic
    def delete(self, request, pk):
        studio = self.studio(request)
        Studio.objects.select_for_update().get(pk=studio.pk)
        row = get_object_or_404(LinkLibraryCategory, studio=studio, pk=pk)
        key = "custom:" + str(row.pk)
        if (LinkLibraryCategory.objects.filter(studio=studio, parent_key=key).exists() or
                LinkLibraryEntry.objects.filter(studio=studio, category_key=key).exists()):
            fail("category_not_empty")
        row.delete()
        return Response(status=204)


class EntryFields(serializers.Serializer):
    title = serializers.CharField(max_length=300)
    categoryId = serializers.CharField(max_length=160, allow_blank=True, required=False)
    url = serializers.URLField(max_length=2048, allow_blank=True, required=False)
    tags = serializers.ListField(child=serializers.CharField(max_length=80), max_length=50, required=False)
    note = serializers.CharField(max_length=16000, allow_blank=True, required=False)
    token = serializers.CharField(max_length=5000, required=False)
    duration = serializers.FloatField(min_value=0, max_value=86400, required=False, allow_null=True)
    width = serializers.IntegerField(min_value=1, max_value=16384, required=False, allow_null=True)
    height = serializers.IntegerField(min_value=1, max_value=16384, required=False, allow_null=True)

    def validate_url(self, value):
        if value:
            parsed = urlsplit(value)
            if parsed.scheme not in ("http", "https") or parsed.username or parsed.password:
                fail("invalid_url")
        return value


def entry_data(row, config=None, issued_at=None):
    host = urlsplit(row.original_url).hostname or "" if row.original_url else ""
    platform = "web"
    for domain, key in (("youtube.com", "youtube"), ("youtu.be", "youtube"), ("instagram.com", "instagram"), ("tiktok.com", "tiktok")):
        if host == domain or host.endswith("." + domain):
            platform = key
    data = {"id": str(row.pk), "kind": row.kind, "title": row.title, "categoryId": row.category_key or None,
            "url": row.original_url, "domain": host, "tags": row.tags, "note": row.note,
            "platform": platform, "createdAt": row.created_at.isoformat(),
            "mediaPath": row.media_path, "size": row.size_bytes,
            "duration": row.duration, "width": row.width, "height": row.height}
    # Issue the same bounded playback ticket before the user's click, so
    # iPadOS can start sound directly inside the original gesture.
    if config is not None and row.kind == "video" and row.studio_id == config.studio_id:
        issued_at = int(time.time()) if issued_at is None else issued_at
        try:
            data["playbackUrl"] = playback_url(config, row.media_path, now=issued_at)
            data["playbackExpiresAt"] = issued_at + 3600
        except ValueError:
            pass
    return data


def candidate(studio, config, token):
    try:
        data = signing.loads(token, salt=SALT, max_age=3600)
        if data["studio"] != str(studio.pk) or data["revision"] != str(config.revision):
            raise ValueError()
        relative_path(data["path"])
        if not is_video(data["path"]) or any(part.startswith(".") for part in data["path"].split("/")):
            raise ValueError()
        return data
    except (signing.BadSignature, ValueError, KeyError, TypeError):
        fail("expired_candidate")


def imported_videos(studio):
    return LinkLibraryEntry.objects.filter(studio=studio, kind="video").values_list("media_path", "size_bytes")


class LibraryView(StaffView):
    def get(self, request):
        studio = self.studio(request)
        config = LinkMediaStorage.objects.filter(studio=studio).first()
        issued_at = int(time.time())
        return Response({"entries": [entry_data(row, config, issued_at) for row in LinkLibraryEntry.objects.filter(studio=studio)],
                         "categories": [category_data(row) for row in LinkLibraryCategory.objects.filter(studio=studio)],
                         "storageConfigured": config is not None}, headers={"Cache-Control": "private, no-store"})

    @transaction.atomic
    def post(self, request):
        studio = self.studio(request)
        Studio.objects.select_for_update().get(pk=studio.pk)
        form = EntryFields(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        fields = {"title": data["title"], "category_key": category(studio, data.get("categoryId", "")),
                  "original_url": data.get("url", ""), "tags": list(dict.fromkeys(data.get("tags", []))), "note": data.get("note", "")}
        if data.get("token"):
            config = storage(studio)
            item = candidate(studio, config, data["token"])
            identity = video_identity(item["path"], item["size"])
            # The studio row is locked above; recheck here even when a scan
            # ticket predates another successful import.
            if any(path == item["path"] or video_identity(path, size) == identity
                   for path, size in imported_videos(studio).iterator()):
                fail("duplicate_entry")
            fields.update(kind="video", media_path=item["path"], size_bytes=item["size"],
                          duration=data.get("duration"), width=data.get("width"), height=data.get("height"))
        else:
            if not fields["original_url"]:
                fail("url_required")
            fields["kind"] = "link"
        try:
            with transaction.atomic():
                row = LinkLibraryEntry.objects.create(studio=studio, **fields)
        except IntegrityError:
            fail("duplicate_entry")
        if row.kind == "video":
            transaction.on_commit(lambda pk=row.pk: enqueue(pk))
        return Response(entry_data(row, config if row.kind == "video" else None), status=201,
                        headers={"Cache-Control": "private, no-store"})


class EntryDetailView(StaffView):
    @transaction.atomic
    def patch(self, request, pk):
        studio = self.studio(request)
        Studio.objects.select_for_update().get(pk=studio.pk)
        row = get_object_or_404(LinkLibraryEntry, studio=studio, pk=pk)
        # Editing metadata must never replace the source file or entry type.
        if set(request.data) - {"title", "categoryId", "url", "tags", "note"}:
            fail("invalid_entry")
        form = EntryFields(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        # An imported YouTube bookmark uses its URL as the stored fallback title.
        if "url" in data and "title" not in data and row.title == row.original_url:
            row.title = data["url"] or row.title
        for key, field in (("title", "title"), ("url", "original_url"), ("note", "note")):
            if key in data:
                setattr(row, field, data[key])
        if "categoryId" in data:
            row.category_key = category(studio, data["categoryId"])
        if "tags" in data:
            row.tags = list(dict.fromkeys(data["tags"]))
        if row.kind == "link" and not row.original_url:
            fail("url_required")
        try:
            with transaction.atomic():
                row.save(update_fields=["title", "category_key", "original_url", "tags", "note"])
        except IntegrityError:
            fail("duplicate_entry")
        config = LinkMediaStorage.objects.filter(studio=studio).first()
        return Response(entry_data(row, config), headers={"Cache-Control": "private, no-store"})

    @transaction.atomic
    def delete(self, request, pk):
        studio = self.studio(request)
        Studio.objects.select_for_update().get(pk=studio.pk)
        row = get_object_or_404(LinkLibraryEntry, studio=studio, pk=pk)
        # Default is metadata removal only. Physical removal requires an admin
        # and a separate explicit confirmation of the exact entry identifier.
        if set(request.data) - {"deleteFile", "confirmId"}:
            fail("invalid_entry")
        delete_file = request.data.get("deleteFile", False)
        if not isinstance(delete_file, bool):
            fail("invalid_entry")
        if delete_file:
            if request.user.role != "admin":
                raise PermissionDenied()
            if row.kind != "video" or request.data.get("confirmId") != str(row.pk):
                fail("invalid_entry")
            config = storage(studio)
            try:
                with sftp_connection(config) as client:
                    remove_video(client, config.root, row.media_path, row.size_bytes)
            except Exception:
                fail("delete_file_failed")
        row.delete()
        return Response(status=204)


class ScanView(StaffView):
    def post(self, request):
        studio = self.studio(request)
        config = storage(studio)
        imported = list(imported_videos(studio))
        excluded = {path for path, _ in imported}
        identities = {video_identity(path, size) for path, size in imported}
        try:
            with sftp_connection(config) as client:
                files, limited = scan_videos(client, config.root, excluded, identities)
        except Exception:
            fail("sftp_failed")
        files.sort(key=lambda item: item["path"].casefold())
        for item in files:
            item["token"] = signing.dumps({**item, "studio": str(studio.pk), "revision": str(config.revision)}, salt=SALT)
        return Response({"files": files, "limited": limited}, headers={"Cache-Control": "private, no-store"})


class PlaybackFields(serializers.Serializer):
    token = serializers.CharField(max_length=5000, required=False)
    id = serializers.UUIDField(required=False)

    def validate(self, data):
        if bool(data.get("token")) == bool(data.get("id")):
            fail("invalid_entry")
        return data


class PlaybackView(StaffView):
    def post(self, request):
        studio = self.studio(request)
        config = storage(studio)
        form = PlaybackFields(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if data.get("token"):
            path = candidate(studio, config, data["token"])["path"]
        else:
            path = get_object_or_404(LinkLibraryEntry, studio=studio, pk=data["id"], kind="video").media_path
        return Response({"url": playback_url(config, path)}, headers={"Cache-Control": "private, no-store"})


class VideoThumbnailView(StaffView):
    def get(self, request, pk):
        studio = self.studio(request)
        entry = get_object_or_404(LinkLibraryEntry, studio=studio, pk=pk, kind="video")
        config = storage(studio)
        try:
            path = get_cached(entry, config)
            response = FileResponse(path.open("rb"), content_type="image/png")
        except ThumbnailUnsupported:
            response = HttpResponse(status=415)
        except (ThumbnailBusy, OSError):
            enqueue(entry.pk)
            response = HttpResponse(status=202)
            response["Retry-After"] = "3"
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Authorization"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "sandbox; default-src 'none'"
        return response
