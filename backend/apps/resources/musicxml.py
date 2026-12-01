"""Identify conventional MusicXML files without extracting or resolving XML entities."""

from functools import lru_cache
from pathlib import PurePosixPath
from xml.parsers.expat import ExpatError, ParserCreate
from zipfile import BadZipFile, ZipFile
from zlib import error as ZlibError


XML_PREFIX = 64 * 1024
MXL_MAX_SIZE = 50 * 1024 * 1024
MXL_CONTAINER = "META-INF/container.xml"
SCORE_ROOTS = {"score-partwise", "score-timewise", "opus"}


class FoundElement(Exception):
    pass


def first_element(data, find):
    parser = ParserCreate(namespace_separator=" ")
    ancestry = []

    def start(name, attrs):
        ancestry.append(name.rsplit(" ", 1)[-1])
        result = find(ancestry, attrs)
        if result is not None:
            raise FoundElement(result)

    def prevent_entity(*args):
        raise ExpatError("Entity declarations are not handled.")

    parser.StartElementHandler = start
    parser.EndElementHandler = lambda name: ancestry.pop()
    parser.EntityDeclHandler = prevent_entity
    try:
        parser.Parse(data, False)
    except FoundElement as found:
        return found.args[0]
    return None


def is_score_prefix(data):
    return first_element(data, lambda path, attrs: path[0]) in SCORE_ROOTS


def check_musicxml(storage, name):
    suffix = PurePosixPath(name).suffix.lower()
    return suffix in {".xml", ".musicxml", ".mxl"} and _inspect(storage, name, suffix)


@lru_cache(maxsize=256)
def _inspect(storage, name, suffix):
    try:
        with storage.open(name, "rb") as source:
            if suffix != ".mxl":
                return is_score_prefix(source.read(XML_PREFIX))
            source.seek(0, 2)
            if source.tell() > MXL_MAX_SIZE:
                return False
            with ZipFile(source) as archive:
                with archive.open(MXL_CONTAINER) as container:
                    root = first_element(container.read(XML_PREFIX), lambda path, attrs:
                        attrs.get("full-path") if path == ["container", "rootfiles", "rootfile"] else None)
                if root:
                    with archive.open(root) as score:
                        return is_score_prefix(score.read(XML_PREFIX))
    except (OSError, EOFError, ExpatError, KeyError, ValueError, RuntimeError, BadZipFile, ZlibError):
        return False
    return False
