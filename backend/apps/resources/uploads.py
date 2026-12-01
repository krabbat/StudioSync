"""Validation shared by single and batch material uploads."""

from pathlib import Path

from rest_framework.exceptions import ValidationError

MIB = 1024 * 1024
MAX_BATCH_FILES = 20
MAX_BATCH_BYTES = 90 * MIB
ACTIVE_SUFFIXES = {".html", ".htm", ".xhtml", ".svg", ".svgz", ".js", ".mjs", ".xml", ".xsl"}


def validate_upload(file):
    suffix = Path(file.name).suffix.lower()
    content_type = getattr(file, "content_type", "")
    limit = 10 * MIB if suffix == ".pdf" or content_type == "application/pdf" else 50 * MIB
    if not 0 < file.size <= limit:
        raise ValidationError({"code": "upload_size"})
    if suffix in ACTIVE_SUFFIXES or content_type in {"text/html", "application/xhtml+xml", "image/svg+xml"}:
        raise ValidationError({"code": "upload_type"})
