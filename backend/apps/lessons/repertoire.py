"""Structured studio repertoire and conservative material matching."""
import hashlib
import json
import re
import unicodedata

from django.db.models import Q
from rest_framework import serializers

from apps.resources.access import FolderAccess
from .board_access import board_materials
from .models import RepertoireCreator, RepertoireWork

PIECE_CATEGORIES = {"currentPieces", "plannedPieces", "wishes"}


def normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def key(*parts):
    return hashlib.sha256(json.dumps([normalize(p) for p in parts], ensure_ascii=False).encode()).hexdigest()


class RepertoireInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["person", "group"])
    first_name = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")
    last_name = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")
    group_name = serializers.CharField(max_length=200, allow_blank=True, required=False, default="")
    title = serializers.CharField(max_length=200)

    def validate(self, attrs):
        if "kind" not in attrs or "title" not in attrs:
            raise serializers.ValidationError("Creator type and title are required.")
        for field in ("first_name", "last_name", "group_name"):
            attrs.setdefault(field, "")
        if attrs["kind"] == "person":
            if not attrs["last_name"] and not attrs["first_name"]:
                raise serializers.ValidationError("A person requires a name.")
            attrs["group_name"] = ""
        else:
            if not attrs["group_name"]:
                raise serializers.ValidationError("A group requires a name.")
            attrs["first_name"] = attrs["last_name"] = ""
        return attrs


def creator_data(creator):
    return {"id": str(creator.pk), "kind": creator.kind, "first_name": creator.first_name,
            "last_name": creator.last_name, "group_name": creator.group_name,
            "display_name": creator.display_name}


def work_data(work, *, include_sections=False):
    data = {"id": str(work.pk), "creator": creator_data(work.creator), "title": work.title}
    if include_sections:
        data["section_template"] = (work.section_template or {}).get("parts", [])
    return data


def save_work(studio_id, data):
    creator, _ = RepertoireCreator.objects.get_or_create(
        studio_id=studio_id, name_key=key(data["kind"], data["first_name"], data["last_name"], data["group_name"]),
        defaults={field: data[field] for field in ("kind","first_name","last_name","group_name")},
    )
    work, _ = RepertoireWork.objects.get_or_create(creator=creator, title_key=key(data["title"]), defaults={"title": data["title"]})
    return work


def suggestions(student, creator_query="", work_query="", creator_id=None):
    creators = RepertoireCreator.objects.filter(studio_id=student.studio_id)
    works = RepertoireWork.objects.filter(creator__studio_id=student.studio_id).select_related("creator")
    if creator_query:
        for term in creator_query.split()[:8]:
            creators = creators.filter(Q(first_name__icontains=term) | Q(last_name__icontains=term) | Q(group_name__icontains=term))
    if creator_id:
        works = works.filter(creator_id=creator_id)
    elif creator_query:
        works = works.filter(creator__in=creators)
    if work_query:
        works = works.filter(title__icontains=work_query)
    return {"creators": [creator_data(c) for c in creators[:50]], "works": [work_data(w) for w in works[:50]]}


def material_file_extension(file):
    from pathlib import PurePosixPath
    return PurePosixPath(str(file)).suffix.lower() if file else ""


def material_suggestions(request, student, creator, title, surname=""):
    # Match both the title and musical name; never inspect a foreign student's personal folder.
    if not creator.strip() or not title.strip():
        return []
    access = FolderAccess(student.studio_id, student.pk)
    allowed = [pk for pk in access.rows if access.rule(pk)[0] == "general" or access.personal(pk)]
    qs = board_materials(request, student).filter(Q(folder__isnull=True) | Q(folder_id__in=allowed))
    qs = qs.filter(Q(resource_type="pdf") | Q(mime_type="application/pdf") | Q(file__iendswith=".pdf"))
    def words(value):
        return set(re.findall(r"[^\W_]+", normalize(value), flags=re.UNICODE))
    title_words, creator_words = words(title), words(creator)
    surname_words = words(surname) if surname else set()
    if not title_words or not creator_words:
        return []
    # Narrow the database search by a substantial title token before Python matching.
    token = max(title_words, key=len)
    candidates = qs.filter(Q(title__icontains=token) | Q(file__icontains=token)).order_by("title", "id").values("id","title","resource_type","composer","file")[:500]
    matches = []
    for row in candidates:
        title_tokens = words(row["title"] + " " + str(row["file"]))
        creator_tokens = title_tokens | words(row["composer"])
        if title_words <= title_tokens and (creator_words <= creator_tokens or (surname_words and surname_words <= creator_tokens)):
            matches.append({**{k: row[k] for k in ("id","title","resource_type")}, "file_extension": material_file_extension(row["file"])})
            if len(matches) == 30:
                break
    return matches
