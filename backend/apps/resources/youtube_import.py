"""Import user-selected YouTube bookmarks, never audiovisual files.

Titles and thumbnail URLs are short-lived API metadata, not permanent
library data. The actual bookmark and the user's own annotations persist.
"""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

from django.conf import settings
from django.core import signing
from django.core.cache import caches
from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response

from apps.core.models import Studio
from .link_library import StaffView, category, entry_data, fail
from .models import LinkLibraryEntry

VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
PLAYLIST_ID = re.compile(r"^[A-Za-z0-9_-]{10,150}$")
YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}
THUMBNAIL_HOSTS = {"i.ytimg.com", "img.youtube.com"}
API_ROOT = "https://youtube.googleapis.com/youtube/v3/"
SALT = "link-library-youtube-v1"
TTL = 24 * 60 * 60


def parsed_youtube(value):
    try:
        parsed = urlsplit(value.strip())
        if (parsed.scheme not in ("http", "https") or parsed.hostname not in YOUTUBE_HOSTS
                or parsed.username or parsed.password or parsed.port not in (None, 80, 443)):
            return None
        return parsed
    except (ValueError, AttributeError):
        return None


def playlist_id(value):
    value = value.strip()
    if PLAYLIST_ID.fullmatch(value):
        return value
    parsed = parsed_youtube(value)
    if parsed:
        ids = parse_qs(parsed.query).get("list", [])
        if len(ids) == 1 and PLAYLIST_ID.fullmatch(ids[0]):
            return ids[0]
    fail("youtube_invalid_playlist")


def video_id(value):
    parsed = parsed_youtube(value)
    if not parsed:
        return None
    parts = parsed.path.strip("/").split("/")
    if parsed.hostname == "youtu.be":
        ident = parts[0]
    elif parsed.path == "/watch":
        ident = parse_qs(parsed.query).get("v", [""])[0]
    elif len(parts) == 2 and parts[0] in ("shorts", "live", "embed", "v"):
        ident = parts[1]
    else:
        return None
    return ident if VIDEO_ID.fullmatch(ident) else None


def watch_url(ident):
    return "https://www.youtube.com/watch?v=" + ident


def safe_thumbnail(value):
    try:
        parsed = urlsplit(value)
        return value if (parsed.scheme == "https" and parsed.hostname in THUMBNAIL_HOSTS
                         and not parsed.username and not parsed.password and parsed.port in (None, 443)) else ""
    except (ValueError, TypeError):
        return ""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def youtube_request(resource, params):
    key = settings.YOUTUBE_API_KEY.strip()
    if not key:
        fail("youtube_key_required")
    if resource not in ("playlists", "playlistItems", "videos"):
        raise ValueError("Invalid resource")
    try:
        request = Request(API_ROOT + resource + "?" + urlencode({**params, "key": key}),
                          headers={"Accept": "application/json"})
        with build_opener(NoRedirect()).open(request, timeout=7) as response:
            raw = response.read(2 * 1024 * 1024 + 1)
            if len(raw) > 2 * 1024 * 1024:
                fail("youtube_unavailable")
            data = json.loads(raw)
        if not isinstance(data, dict):
            fail("youtube_unavailable")
        return data
    except HTTPError as exc:
        # Never pass the Google response or request URL (contains the key) to clients/logs.
        try:
            reason = json.loads(exc.read(65536))["error"]["errors"][0]["reason"]
        except (ValueError, KeyError, TypeError, IndexError):
            reason = ""
        if reason in ("quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded") or exc.code == 429:
            fail("youtube_quota")
        if reason in ("keyInvalid", "accessNotConfigured", "ipRefererBlocked", "API_KEY_INVALID", "apiKeyServiceBlocked", "apiKeyIpAddressBlocked", "keyExpired") or (reason == "forbidden" and resource == "videos"):
            fail("youtube_key_invalid")
        if exc.code in (403, 404) and resource != "videos":
            fail("youtube_playlist_unavailable")
        if exc.code in (400, 403):
            fail("youtube_key_invalid")
        fail("youtube_unavailable")
    except (URLError, OSError, ValueError):
        fail("youtube_unavailable")


def cache_key(studio, ident):
    return f"yt:v1:{studio.pk}:{ident}"


def video_metadata(studio, ids, force=False):
    ids = list(dict.fromkeys(ids))
    if len(ids) > 50 or any(not isinstance(ident, str) or not VIDEO_ID.fullmatch(ident) for ident in ids):
        fail("invalid_entry")
    cache = caches["youtube_metadata"]
    keys = {ident: cache_key(studio, ident) for ident in ids}
    cached = {} if force else cache.get_many(keys.values())
    result = {ident: cached[key] for ident, key in keys.items() if key in cached}
    missing = [ident for ident in ids if ident not in result]
    if missing:
        data = youtube_request("videos", {"part": "snippet,status", "id": ",".join(missing),
                                "fields": "items(id,snippet(title,thumbnails),status(privacyStatus,uploadStatus))"})
        fresh = {ident: None for ident in missing}
        for item in data.get("items", []):
            ident = item.get("id")
            if ident not in fresh:
                continue
            status = item.get("status", {})
            snippet = item.get("snippet", {})
            title = snippet.get("title")
            if (status.get("privacyStatus") not in ("public", "unlisted") or
                    status.get("uploadStatus", "processed") != "processed" or not isinstance(title, str) or not title):
                continue
            images = snippet.get("thumbnails", {})
            thumb = next((url for size in ("high", "medium", "default")
                          if (url := safe_thumbnail(images.get(size, {}).get("url")))), "")
            fresh[ident] = {"title": title, "thumbnail": thumb}
        cache.set_many({keys[ident]: value for ident, value in fresh.items()}, timeout=TTL)
        result.update(fresh)
    return result


def existing_ids(studio):
    return {ident for url in LinkLibraryEntry.objects.filter(studio=studio, kind="link")
            .values_list("original_url", flat=True).iterator() if (ident := video_id(url))}


class PlaylistFields(serializers.Serializer):
    playlist = serializers.CharField(max_length=2048)
    cursor = serializers.CharField(max_length=3000, required=False, allow_blank=True)


class PlaylistPreviewView(StaffView):
    def post(self, request):
        studio = self.studio(request)
        form = PlaylistFields(data=request.data)
        form.is_valid(raise_exception=True)
        ident = playlist_id(form.validated_data["playlist"])
        cursor = form.validated_data.get("cursor", "")
        params = {"part": "contentDetails", "playlistId": ident, "maxResults": 50,
                  "fields": "nextPageToken,items(contentDetails(videoId))"}
        if cursor:
            try:
                payload = signing.loads(cursor, salt=SALT + "-cursor", max_age=3600)
                if payload["studio"] != str(studio.pk) or payload["playlist"] != ident:
                    raise ValueError()
                params["pageToken"] = payload["page"]
            except (signing.BadSignature, KeyError, TypeError, ValueError):
                fail("youtube_expired")
        data = youtube_request("playlistItems", params)
        ids = list(dict.fromkeys(item.get("contentDetails", {}).get("videoId", "")
                                  for item in data.get("items", [])))
        ids = [v for v in ids if isinstance(v, str) and VIDEO_ID.fullmatch(v)]
        existing = existing_ids(studio)
        metadata = video_metadata(studio, ids)
        items = []
        unavailable = 0
        for vid in ids:
            meta = metadata.get(vid)
            if not meta:
                unavailable += 1
                continue
            items.append({"id": vid, "url": watch_url(vid), **meta, "imported": vid in existing,
                          "token": signing.dumps({"studio": str(studio.pk), "video": vid}, salt=SALT)})
        page = data.get("nextPageToken")
        next_cursor = signing.dumps({"studio": str(studio.pk), "playlist": ident, "page": page},
                                    salt=SALT + "-cursor") if page else ""
        return Response({"items": items, "cursor": next_cursor, "unavailable": unavailable},
                        headers={"Cache-Control": "private, no-store"})


class ImportFields(serializers.Serializer):
    tokens = serializers.ListField(child=serializers.CharField(max_length=1000), min_length=1, max_length=500)
    categoryId = serializers.CharField(max_length=160, allow_blank=True, required=False)
    tags = serializers.ListField(child=serializers.CharField(max_length=80), max_length=50, required=False)


class PlaylistImportView(StaffView):
    @transaction.atomic
    def post(self, request):
        studio = self.studio(request)
        form = ImportFields(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        ids = []
        for token in data["tokens"]:
            try:
                payload = signing.loads(token, salt=SALT, max_age=3600)
                ident = payload["video"]
                if payload["studio"] != str(studio.pk) or not isinstance(ident, str) or not VIDEO_ID.fullmatch(ident):
                    raise ValueError()
                ids.append(ident)
            except (signing.BadSignature, KeyError, ValueError, TypeError):
                fail("youtube_expired")
        Studio.objects.select_for_update().get(pk=studio.pk)
        target = category(studio, data.get("categoryId", ""))
        existing = existing_ids(studio)
        tags = list(dict.fromkeys(data.get("tags", [])))
        saved = []
        skipped = 0
        for ident in ids:
            if ident in existing:
                skipped += 1
                continue
            url = watch_url(ident)
            # Save the user-selected link, not an indefinite copy of API metadata.
            # A user can still explicitly set their own display title.
            row = LinkLibraryEntry.objects.create(studio=studio, kind="link",
                     title=url, original_url=url, category_key=target, tags=tags)
            existing.add(ident)
            saved.append(entry_data(row))
        return Response({"entries": saved, "skipped": skipped},
                        headers={"Cache-Control": "private, no-store"})


class MetadataFields(serializers.Serializer):
    ids = serializers.ListField(child=serializers.UUIDField(), min_length=1, max_length=50)


class YoutubeMetadataView(StaffView):
    def post(self, request):
        studio = self.studio(request)
        form = MetadataFields(data=request.data)
        form.is_valid(raise_exception=True)
        rows = LinkLibraryEntry.objects.filter(studio=studio, kind="link", pk__in=form.validated_data["ids"])
        mapping = {str(row.pk): ident for row in rows if (ident := video_id(row.original_url))}
        result = video_metadata(studio, mapping.values())
        return Response({"items": {pk: result.get(ident) for pk, ident in mapping.items()}},
                        headers={"Cache-Control": "private, no-store"})
