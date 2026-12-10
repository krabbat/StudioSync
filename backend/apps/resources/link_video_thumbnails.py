"""Protected, bounded video thumbnail cache. Never expose a playback ticket.

Read a registered video via the existing pinned SFTP connection. Temporarily
copy it locally for FFmpeg, then discard the copy. Only a small PNG survives.
"""
from hashlib import sha256
import logging
import os
from pathlib import Path
import posixpath
import shutil
import stat
import tempfile
import time

from django.conf import settings

from .link_media import is_video, relative_path, sftp_connection
from .models import LinkLibraryEntry, LinkMediaStorage
from .thumbnails import (
    ThumbnailBusy, ThumbnailUnsupported, lock, render_thumbnail, touch_cached, trim_cache,
)

logger = logging.getLogger(__name__)
MAX_SOURCE_BYTES = 256 * 1024**2
MAX_PREVIEW_BYTES = 2 * 1024**2
DOWNLOAD_SECONDS = 25
QUEUE_TTL = 180
FAILURE_TTL = 3600
VERSION = "video-png-480-v1"


def cache_root():
    root = Path(settings.MEDIA_ROOT) / ".link-video-thumbnails"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return root


def cache_paths(entry, config):
    if entry.kind != "video" or not is_video(entry.media_path):
        raise ThumbnailUnsupported()
    try:
        relative_path(entry.media_path)
    except ValueError:
        raise ThumbnailUnsupported() from None
    if entry.studio_id != config.studio_id or not 0 < entry.size_bytes <= MAX_SOURCE_BYTES:
        raise ThumbnailUnsupported()
    root = cache_root()
    version = sha256(f"{VERSION}|{entry.studio_id}|{config.revision}|{entry.media_path}|{entry.size_bytes}".encode()).hexdigest()
    target = root / f"{entry.pk}-{version}.png"
    stripe = int(sha256(str(entry.pk).encode()).hexdigest()[:8], 16) % 64
    return root, target, root / f"stripe-{stripe}.lock"


def recent(path, seconds):
    try:
        return time.time() - path.stat().st_mtime < seconds
    except FileNotFoundError:
        return False


def copy_source(config, entry, output):
    deadline = time.monotonic() + DOWNLOAD_SECONDS
    with sftp_connection(config) as client:
        root = client.normalize(config.root)
        remote = posixpath.join(root, relative_path(entry.media_path))
        # Do not follow symlinks or read outside the configured media root.
        if client.normalize(remote) != remote or not remote.startswith(root.rstrip("/") + "/"):
            raise ThumbnailUnsupported()
        info = client.lstat(remote)
        if not stat.S_ISREG(info.st_mode or 0) or not 0 < info.st_size <= MAX_SOURCE_BYTES:
            raise ThumbnailUnsupported()
        if info.st_size != entry.size_bytes:
            raise ThumbnailUnsupported()
        with client.open(remote, "rb") as source, output.open("xb") as local:
            # Bounded concurrent SFTP requests; no unbounded prefetch.
            source.prefetch(file_size=info.st_size, max_concurrent_requests=16)
            remaining = info.st_size
            while remaining:
                if time.monotonic() >= deadline:
                    raise ThumbnailBusy()
                chunk = source.read(min(1024 * 1024, remaining))
                if not chunk:
                    raise ThumbnailUnsupported()
                local.write(chunk)
                remaining -= len(chunk)
            if source.read(1):
                raise ThumbnailUnsupported()


def get_cached(entry, config):
    root, target, _ = cache_paths(entry, config)
    if target.is_file():
        touch_cached(target)
        return target
    if recent(target.with_suffix(".failed"), FAILURE_TTL):
        raise ThumbnailUnsupported()
    raise ThumbnailBusy()


def enqueue(entry_id):
    """Deduplicate lazy requests and imports without a schema migration."""
    try:
        entry = LinkLibraryEntry.objects.filter(pk=entry_id, kind="video").first()
        if not entry:
            return
        config = LinkMediaStorage.objects.filter(studio_id=entry.studio_id).first()
        if not config:
            return
        root, target, stripe = cache_paths(entry, config)
        with lock(stripe):
            queued = target.with_suffix(".queued")
            if target.is_file() or recent(queued, QUEUE_TTL) or recent(target.with_suffix(".failed"), FAILURE_TTL):
                return
            queued.touch(mode=0o600)
            try:
                from django_q.tasks import async_task
                async_task("apps.resources.link_video_thumbnails.warm_video_thumbnail", str(entry.pk),
                           task_name="Link video thumbnail")
            except Exception:
                queued.unlink(missing_ok=True)
                logger.warning("Could not queue link video thumbnail %s", entry.pk)
    except (ThumbnailBusy, ThumbnailUnsupported, OSError):
        return
    except Exception:
        logger.warning("Could not prepare thumbnail queue for %s", entry_id)


def warm_video_thumbnail(entry_id):
    entry = LinkLibraryEntry.objects.filter(pk=entry_id, kind="video").first()
    if not entry:
        return "missing"
    config = LinkMediaStorage.objects.filter(studio_id=entry.studio_id).first()
    if not config:
        return "missing"
    try:
        root, target, stripe = cache_paths(entry, config)
    except (ThumbnailUnsupported, OSError):
        return "unsupported"
    queued = target.with_suffix(".queued")
    failed = target.with_suffix(".failed")
    try:
        with lock(stripe):
            try:
                if target.is_file():
                    return "ready"
                if recent(failed, FAILURE_TTL):
                    return "unsupported"
                if shutil.disk_usage(root).free < MAX_SOURCE_BYTES + 512 * 1024**2:
                    return "busy"
                # At most one remote video download/render at a time; it must
                # not occupy the whole teaching/calendar queue.
                with lock(root / "video-render.lock"):
                    try:
                        # A killed worker can leave its private temporary copy.
                        # No other video renderer is active while we hold this lock.
                        for old in root.glob("video-*"):
                            if old.is_dir() and not old.is_symlink() and not recent(old, 180):
                                shutil.rmtree(old, ignore_errors=True)
                        for old in root.glob("*.queued"):
                            if not recent(old, QUEUE_TTL):
                                old.unlink(missing_ok=True)
                        with tempfile.TemporaryDirectory(prefix="video-", dir=root) as work:
                            source = Path(work) / ("source" + Path(entry.media_path).suffix.lower())
                            output = Path(work) / "preview.png"
                            copy_source(config, entry, source)
                            render_thumbnail(source, output, source.suffix.lower())
                            if output.stat().st_size > MAX_PREVIEW_BYTES:
                                raise ThumbnailUnsupported()
                            # Don't publish a result for a changed or removed entry.
                            if not LinkLibraryEntry.objects.filter(pk=entry.pk, studio_id=entry.studio_id,
                                    media_path=entry.media_path, size_bytes=entry.size_bytes, kind="video").exists():
                                return "missing"
                            if not LinkMediaStorage.objects.filter(pk=config.pk, revision=config.revision).exists():
                                return "busy"
                            os.replace(output, target)
                    except ThumbnailUnsupported:
                        failed.touch(mode=0o600)
                        trim_cache(root)
                        return "unsupported"
                    except ThumbnailBusy:
                        return "busy"
                    except Exception:
                        # Network/credentials failure is not a permanent unsupported
                        # format. Back off for a short time and retry on future access.
                        logger.warning("Link video preview failed for %s", entry.pk)
                        failed.touch(mode=0o600)
                        trim_cache(root)
                        return "unavailable"
                failed.unlink(missing_ok=True)
                for old in root.glob(f"{entry.pk}-*"):
                    if old != target and old.suffix in {".png", ".failed"}:
                        old.unlink(missing_ok=True)
                trim_cache(root)
                return "ready"
            finally:
                queued.unlink(missing_ok=True)
    except (ThumbnailBusy, OSError):
        return "busy"
