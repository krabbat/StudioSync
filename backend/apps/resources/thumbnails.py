"""Private, bounded on-disk thumbnail cache shared by backend and Q workers."""
from contextlib import contextmanager
from hashlib import sha256
import fcntl
import logging
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time

from django.conf import settings

logger = logging.getLogger(__name__)
THUMBNAIL_VERSION = "png-2048-v1"
THUMBNAIL_SUFFIXES = {".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp"}
MAX_SOURCE_BYTES = 50 * 1024**2
MAX_CACHE_BYTES = 512 * 1024**2
MAX_CACHE_ENTRIES = 6000
MAX_THUMBNAIL_BYTES = 24 * 1024**2
MIN_FREE_BYTES = 512 * 1024**2
RENDER_TIMEOUT = 22
FAILURE_TTL = 3600


class ThumbnailBusy(Exception):
    pass


class ThumbnailUnsupported(Exception):
    pass


def cache_root():
    # ProtectedMediaView has no authorization branch for this prefix.
    root = Path(settings.MEDIA_ROOT) / ".material-thumbnails"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return root


def supported(resource):
    return bool(resource.file and Path(resource.file.name).suffix.lower() in THUMBNAIL_SUFFIXES)


def source_info(resource):
    if not supported(resource):
        raise ThumbnailUnsupported()
    try:
        # Keep the cache tied to actual file bytes rather than title/folder changes.
        # This deployment uses the local media volume. Remote storage falls back.
        source = Path(resource.file.path).resolve(strict=True)
        media = Path(settings.MEDIA_ROOT).resolve() / "resources"
        if media not in source.parents or not source.is_file():
            raise ThumbnailUnsupported()
        stat = source.stat()
        if not 0 < stat.st_size <= MAX_SOURCE_BYTES:
            raise ThumbnailUnsupported()
    except (OSError, NotImplementedError, ValueError):
        raise ThumbnailUnsupported() from None
    version = sha256(
        f"{THUMBNAIL_VERSION}|{resource.file.name}|{stat.st_size}|{stat.st_mtime_ns}|{stat.st_ino}".encode()
    ).hexdigest()
    return source, version


@contextmanager
def lock(path):
    with path.open("a+b") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ThumbnailBusy() from None
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


@contextmanager
def render_slot(root):
    # Limit concurrent external renders across all backend and Q processes.
    for index in range(2):
        slot = lock(root / f"slot-{index}.lock")
        try:
            slot.__enter__()
        except ThumbnailBusy:
            continue
        try:
            yield
        finally:
            slot.__exit__(None, None, None)
        return
    raise ThumbnailBusy()


def trim_cache(root):
    try:
        with lock(root / "trim.lock"):
            entries = []
            for path in root.iterdir():
                if path.suffix not in {".png", ".failed"}:
                    continue
                try:
                    stat = path.stat()
                    entries.append((stat.st_mtime, stat.st_size, path))
                except FileNotFoundError:
                    pass
            total = sum(size for _, size, _ in entries)
            count = len(entries)
            for _, size, path in sorted(entries):
                if total <= MAX_CACHE_BYTES and count <= MAX_CACHE_ENTRIES:
                    break
                path.unlink(missing_ok=True)
                total -= size
                count -= 1
    except ThumbnailBusy:
        pass


def touch_cached(path):
    try:
        # A true cache hit should not require a disk write every time.
        if time.time() - path.stat().st_mtime > 86400:
            os.utime(path, None)
    except FileNotFoundError:
        pass


def render_thumbnail(source, output, suffix):
    script = Path(__file__).with_name("thumbnail_render.py")
    # Use a minimal environment, not the database/JWT secrets of the parent.
    env = {"PATH": os.defpath + ":/usr/local/bin", "LANG": "C.UTF-8", "HOME": str(output.parent)}
    with subprocess.Popen(
        [sys.executable, str(script), str(source), str(output), suffix],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        env=env, cwd=output.parent, start_new_session=True,
    ) as process:
        try:
            result = process.wait(timeout=RENDER_TIMEOUT)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()
            raise ThumbnailUnsupported() from None
        if result or not output.is_file() or not 0 < output.stat().st_size <= MAX_THUMBNAIL_BYTES:
            raise ThumbnailUnsupported()


def get_thumbnail(resource):
    source, version = source_info(resource)
    root = cache_root()
    prefix = f"{resource.pk}-"
    target = root / f"{prefix}{version}.png"
    failed = target.with_suffix(".failed")
    if target.is_file():
        touch_cached(target)
        return target, version
    # Fixed number of locks; no lock-file growth with library size.
    stripe = int(sha256(str(resource.pk).encode()).hexdigest()[:8], 16) % 64
    with lock(root / f"stripe-{stripe}.lock"):
        if target.is_file():
            touch_cached(target)
            return target, version
        if failed.is_file() and time.time() - failed.stat().st_mtime < FAILURE_TTL:
            raise ThumbnailUnsupported()
        if shutil.disk_usage(root).free < MIN_FREE_BYTES:
            raise ThumbnailBusy()
        with render_slot(root):
            try:
                with tempfile.TemporaryDirectory(prefix="render-", dir=root) as work:
                    output = Path(work) / "preview.png"
                    render_thumbnail(source, output, source.suffix.lower())
                    if source_info(resource)[1] != version:
                        raise ThumbnailBusy()
                    os.replace(output, target)
            except ThumbnailUnsupported:
                failed.touch(mode=0o600)
                trim_cache(root)
                raise
            failed.unlink(missing_ok=True)
            # Remove versions for this resource that are no longer current.
            for old in root.glob(prefix + "*"):
                if old != target and old.suffix in {".png", ".failed"}:
                    old.unlink(missing_ok=True)
            trim_cache(root)
            return target, version


def warm_resource_thumbnail(resource_id):
    from .models import Resource
    resource = Resource.objects.filter(pk=resource_id).first()
    if not resource or not supported(resource):
        return "unsupported"
    for _ in range(10):
        try:
            get_thumbnail(resource)
            return "ready"
        except ThumbnailBusy:
            time.sleep(2)
        except ThumbnailUnsupported:
            return "unsupported"
        except OSError:
            logger.warning("Thumbnail storage unavailable for resource %s", resource_id)
            return "unavailable"
    # Lazy retrieval can retry later; never block billing/calendar jobs indefinitely.
    return "busy"


def discard_resource_thumbnails(resource_id):
    try:
        for path in cache_root().glob(f"{resource_id}-*"):
            if path.suffix in {".png", ".failed"}:
                path.unlink(missing_ok=True)
    except OSError:
        logger.warning("Unable to remove thumbnail cache for resource %s", resource_id)
