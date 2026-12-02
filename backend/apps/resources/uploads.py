"""Validation shared by single and batch material uploads."""

from pathlib import Path
from xml.parsers.expat import ExpatError, ParserCreate

from rest_framework.exceptions import ValidationError

from .musicxml import SCORE_ROOTS

MIB = 1024 * 1024
MAX_BATCH_FILES = 20
MAX_BATCH_BYTES = 90 * MIB
MAX_FILE_BYTES = 50 * MIB
ACTIVE_SUFFIXES = {".html", ".htm", ".xhtml", ".svg", ".svgz", ".js", ".mjs", ".xsl"}


def validate_score_xml(file):
    """Parse the whole document without expanding entities or fetching external DTDs.

    A MusicXML root alone is not sufficient for accepting an XML upload.
    Reject processing instructions, entity declarations and excessive nesting.
    """
    parser = ParserCreate(namespace_separator=" ")
    depth = 0

    def start(name, attrs):
        nonlocal depth
        depth += 1
        if depth > 256 or (depth == 1 and name.rsplit(" ", 1)[-1] not in SCORE_ROOTS):
            raise ExpatError("Not a supported score document.")

    def end(name):
        nonlocal depth
        depth -= 1

    def reject(*args):
        raise ExpatError("Active XML content is not allowed.")

    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.EntityDeclHandler = reject
    parser.ProcessingInstructionHandler = reject
    parser.ExternalEntityRefHandler = lambda *args: 0
    try:
        file.seek(0)
        for chunk in file.chunks(64 * 1024):
            parser.Parse(chunk, False)
        parser.Parse(b"", True)
    except (ExpatError, OSError, ValueError):
        raise ValidationError({"code": "upload_type"})
    finally:
        file.seek(0)


def validate_upload(file):
    suffix = Path(file.name).suffix.lower()
    content_type = getattr(file, "content_type", "")
    if not 0 < file.size <= MAX_FILE_BYTES:
        raise ValidationError({"code": "upload_size"})
    if suffix in ACTIVE_SUFFIXES or content_type in {"text/html", "application/xhtml+xml", "image/svg+xml"}:
        raise ValidationError({"code": "upload_type"})
    if suffix in {".xml", ".musicxml"}:
        validate_score_xml(file)
