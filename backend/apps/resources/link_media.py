"""SFTP discovery and explicitly authorized removal; expiring HTTPS playback tickets."""
import base64
import hashlib
import hmac
import ipaddress
import posixpath
import socket
import stat
import time
import unicodedata
from contextlib import contextmanager
from urllib.parse import urlencode, urlsplit

import paramiko

VIDEO_EXTENSIONS = {".mp4", ".m4v", ".mov", ".webm"}
MAX_FILES = 5000
MAX_NODES = 20000


def relative_path(path):
    if (not isinstance(path, str) or not path or len(path.encode("utf-8")) > 1000 or
            any(ord(c) < 32 or ord(c) == 127 for c in path) or "\\" in path or
            any(part in ("", ".", "..") for part in path.split("/"))):
        raise ValueError("Invalid media path")
    return path


def is_video(path):
    return posixpath.splitext(path)[1].lower() in VIDEO_EXTENSIONS


def video_identity(path, size):
    """Compare the original filename (not the display title) and exact bytes.

    Normalize Unicode and letter case to recognize copies from other devices.
    This is a lightweight heuristic, not a content hash.
    """
    return (unicodedata.normalize("NFC", posixpath.basename(path)).casefold(), int(size))


def public_addresses(host, port):
    # Resolve once, reject every non-public result, and connect only to a checked
    # sockaddr (no second DNS lookup / DNS-rebinding window).
    rows = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not rows or any(not ipaddress.ip_address(row[4][0]).is_global or
                       ipaddress.ip_address(row[4][0]).is_multicast for row in rows):
        raise ValueError("Non-public media host")
    return rows


@contextmanager
def sftp_connection(config):
    rows = public_addresses(config.host, config.port)
    family, kind, proto, _, addr = rows[0]
    sock = socket.socket(family, kind, proto)
    transport = None
    client = None
    try:
        sock.settimeout(8)
        sock.connect(addr)
        transport = paramiko.Transport(sock)
        transport.banner_timeout = 8
        transport.auth_timeout = 8
        transport.channel_timeout = 8
        transport.start_client(timeout=8)
        digest = base64.b64encode(hashlib.sha256(transport.get_remote_server_key().asbytes()).digest()).decode().rstrip("=")
        if not hmac.compare_digest("SHA256:" + digest, config.fingerprint):
            raise ValueError("Host key mismatch")
        transport.auth_password(config.username, config.password, fallback=False)
        client = paramiko.SFTPClient.from_transport(transport)
        client.get_channel().settimeout(8)
        yield client
    finally:
        if client:
            client.close()
        if transport:
            transport.close()
        sock.close()


def scan_videos(client, root, excluded, excluded_identities=()):
    seen_identities = set(excluded_identities)
    root = client.normalize(root)
    deadline = time.monotonic() + 25
    files, seen, depth_limited = [], 0, False
    stack = [("", 0)]
    while stack:
        folder, depth = stack.pop()
        if time.monotonic() > deadline:
            return files, True
        directory = posixpath.join(root, folder)
        # Recheck directory before traversal and never intentionally follow symlinks.
        if not stat.S_ISDIR(client.lstat(directory).st_mode) or client.normalize(directory) != directory.rstrip("/") and directory != "/":
            continue
        for item in client.listdir_iter(directory, read_aheads=1):
            seen += 1
            if seen > MAX_NODES or len(files) >= MAX_FILES or time.monotonic() > deadline:
                return files, True
            try:
                path = relative_path(posixpath.join(folder, relative_path(item.filename)))
                if "/" in item.filename or item.filename.startswith("."):
                    continue
            except ValueError:
                continue
            mode = item.st_mode or 0
            if stat.S_ISDIR(mode):
                if depth < 8:
                    stack.append((path, depth + 1))
                else:
                    depth_limited = True
            elif stat.S_ISREG(mode) and is_video(path) and path not in excluded:
                size = max(0, item.st_size or 0)
                identity = video_identity(path, size)
                if identity in seen_identities:
                    continue
                seen_identities.add(identity)
                files.append({"path": path, "size": size})
    return files, depth_limited


def playback_url(config, path, now=None):
    relative_path(path)
    if not is_video(path):
        raise ValueError("Unsupported media")
    expires = int(time.time() if now is None else now) + 3600
    token = base64.urlsafe_b64encode(path.encode("utf-8")).decode().rstrip("=")
    signature = hmac.new(config.gateway_secret.encode(), f"{expires}.{token}".encode(), hashlib.sha256).hexdigest()
    return config.gateway + "?" + urlencode({"p": token, "exp": expires, "sig": signature})


def validate_gateway(value):
    parsed = urlsplit(value)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or not parsed.path.endswith(".php"):
        raise ValueError("HTTPS gateway required")
    return value

def remove_video(client, root, path, expected_size):
    """Remove only the exact registered regular file, never a directory or link."""
    path = relative_path(path)
    if not is_video(path):
        raise ValueError("Unsupported media")
    root = client.normalize(root)
    target = posixpath.join(root, path)
    if client.normalize(target) != target or not target.startswith(root.rstrip("/") + "/"):
        raise ValueError("Invalid media path")
    info = client.lstat(target)
    if not stat.S_ISREG(info.st_mode or 0) or info.st_size != expected_size:
        raise ValueError("Media changed since import")
    client.remove(target)
