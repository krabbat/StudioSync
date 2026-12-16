"""Bounded, typed validation of the versioned teaching workspace."""
import json
import math
import re

from rest_framework import serializers

DOMAINS = ("repertoire", "reading", "rhythm", "harmony", "technique", "ear", "improvisation", "composition", "projects")
STATUSES = ("open", "introduced", "working", "secure", "difficulty")
PART_STATUSES = STATUSES + ("assisted", "independent")
ITEM_STATUSES = ("planned", "begun", "working", "paused", "done", "abandoned")
STATE_FIELDS = ("topics", "blocks", "statuses", "events", "items", "plan", "drawings")
STARTER = {
    "repertoire": "pieces review performance",
    "reading": "clefTreble clefBass ledger accidentals sight rhythmNotation",
    "rhythm": "pulse rhythmSense values metres dotted syncopation triplets rhythmIndependence",
    "harmony": "majorMinor intervals scales fifths triads inversions cadences harmonicUse",
    "technique": "posture coordination articulation sound fingering expression fingerIndependence handIndependence thumbUnder pedal fretting picking barre stringCrossing bellows bassButtons bellowsChanges breath tongue fingerHoles register embouchure bowing intonation shifting handAlternation strokeTechnique rhythmIndependenceTech",
    "ear": "rhythmicEar melodicEar intervalEar harmonicEar memory selective",
    "improvisation": "free motifs rhythmicImpro melodicImpro harmonicImpro",
    "composition": "ideas writeMelody form notation record",
    "projects": "projectPiece projectRecording projectEnsemble projectTheme projectInterest projectDevelopIdea projectInitiative projectFindWish projectPossibilities projectSpecify projectDecide projectMotivation",
}
STARTER_IDS = {f"{domain}:{key}": domain for domain, keys in STARTER.items() for key in keys.split()}
PROJECT_CATEGORIES = ["ownPlay","musicExperience","socialMedia","familyFriends","occasions","lessons","discoveries"]


def empty_state():
    return {"topics": [], "blocks": [], "statuses": {}, "events": [], "items": [], "plan": [], "drawings": {}}


def ident(**kwargs):
    return serializers.CharField(max_length=1024, trim_whitespace=False, **kwargs)


class TopicSerializer(serializers.Serializer):
    id = ident()
    domain = serializers.ChoiceField(choices=DOMAINS)
    title = serializers.CharField(max_length=200)
    instrument = serializers.CharField(max_length=100, required=False, allow_blank=True)


class BlockSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    instructions = serializers.CharField(max_length=16000, allow_blank=True)
    minutes = serializers.IntegerField(min_value=0, max_value=240)
    topics = serializers.ListField(child=ident(), min_length=1, max_length=30)

    def validate_topics(self, values):
        if len(set(values)) != len(values) or any(v not in STARTER_IDS for v in values):
            raise serializers.ValidationError("invalid_shared_topic")
        return values


BLOCK_INSTRUMENTS = ("piano", "guitar", "accordion", "recorder", "flute", "saxophone", "violin", "percussion")


class ExternalBlockLinkSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=300, allow_blank=True, required=False, default="")
    url = serializers.URLField(max_length=2048)

    def validate_url(self, value):
        if not value.lower().startswith(("https://", "http://")):
            raise serializers.ValidationError("invalid_external_url")
        return value


class SharedBlockSerializer(BlockSerializer):
    instruments = serializers.ListField(child=serializers.ChoiceField(choices=BLOCK_INSTRUMENTS), required=False, max_length=len(BLOCK_INSTRUMENTS))
    learning_goal = serializers.CharField(max_length=16000, allow_blank=True, required=False)
    external_links = ExternalBlockLinkSerializer(many=True, max_length=50, required=False)
    material_ids = serializers.ListField(child=serializers.UUIDField(), required=False, max_length=100)
    link_ids = serializers.ListField(child=serializers.UUIDField(), required=False, max_length=100)

    def validate_instruments(self, values):
        return list(dict.fromkeys(values))

    def validate_material_ids(self, values):
        allowed = self.context["materials"].filter(pk__in=values)
        if set(allowed.values_list("pk", flat=True)) != set(values):
            raise serializers.ValidationError("invalid_shared_material")
        return list(dict.fromkeys(values))

    def validate_link_ids(self, values):
        allowed = self.context["links"].filter(pk__in=values)
        if set(allowed.values_list("pk", flat=True)) != set(values):
            raise serializers.ValidationError("invalid_shared_link")
        return list(dict.fromkeys(values))


class StoredBlockSerializer(BlockSerializer):
    id = ident()

    def validate_topics(self, values):
        if len(set(values)) != len(values):
            raise serializers.ValidationError("duplicate_topic")
        return values


class EventSerializer(serializers.Serializer):
    id = ident()
    date = serializers.DateField()
    recordedAt = serializers.DateTimeField(required=False)
    kind = serializers.ChoiceField(choices=("attempt", "status", "item", "play", "part"))
    topics = serializers.ListField(child=ident(), max_length=30)
    domains = serializers.ListField(child=serializers.ChoiceField(choices=DOMAINS), min_length=1, max_length=len(DOMAINS))
    blockId = ident(required=False)
    title = serializers.CharField(max_length=300, required=False, allow_blank=True)
    rating = serializers.IntegerField(min_value=1, max_value=5, required=False)
    status = serializers.ChoiceField(choices=PART_STATUSES, required=False)
    itemStatus = serializers.ChoiceField(choices=ITEM_STATUSES, required=False)
    note = serializers.CharField(max_length=16000, required=False, allow_blank=True)
    itemId = ident(required=False)
    partIds = serializers.ListField(child=ident(), max_length=200, required=False)
    lessonId = serializers.CharField(max_length=36, required=False)

    def validate(self, value):
        kind = value["kind"]
        if kind != "part" and value.get("status") in ("assisted", "independent"):
            raise serializers.ValidationError("invalid_status")
        if value.get("rating") == 5 and (kind != "play" or value.get("partIds")):
            raise serializers.ValidationError("performance_ready_requires_whole_piece")
        if kind == "attempt" and not ("rating" in value and value.get("blockId") and value["topics"]):
            raise serializers.ValidationError("invalid_attempt")
        if kind == "status" and not ("status" in value and len(value["topics"]) == 1):
            raise serializers.ValidationError("invalid_status")
        if kind == "item" and not ("itemStatus" in value and value.get("title")):
            raise serializers.ValidationError("invalid_item")
        if kind in ("play", "part"):
            if not value.get("itemId") or not value.get("title") or value["domains"] != ["repertoire"] or value["topics"]:
                raise serializers.ValidationError("invalid_piece_event")
            if kind == "part" and ("status" not in value or len(value.get("partIds", [])) != 1):
                raise serializers.ValidationError("invalid_part_event")
            if kind == "play" and "rating" not in value:
                raise serializers.ValidationError("invalid_play_rating")
            if len(set(value.get("partIds", []))) != len(value.get("partIds", [])):
                raise serializers.ValidationError("duplicate_part")
        return value


class PiecePartSerializer(serializers.Serializer):
    id = ident()
    templateId = ident(required=False)
    parentId = ident(required=False)
    title = serializers.CharField(max_length=200)
    kind = serializers.ChoiceField(choices=("section", "movement"))
    bars = serializers.CharField(max_length=100, allow_blank=True)
    status = serializers.ChoiceField(choices=PART_STATUSES)
    note = serializers.CharField(max_length=16000, allow_blank=True)


class ItemSerializer(serializers.Serializer):
    id = ident()
    domain = serializers.ChoiceField(choices=("repertoire", "improvisation", "composition", "projects"))
    title = serializers.CharField(max_length=200)
    status = serializers.ChoiceField(choices=ITEM_STATUSES)
    note = serializers.CharField(max_length=16000, allow_blank=True)
    instrument = serializers.CharField(max_length=100, required=False, allow_blank=True)
    composer = serializers.CharField(max_length=200, required=False, allow_blank=True)
    startDate = serializers.DateField(required=False)
    completionDate = serializers.DateField(required=False)
    legacyId = serializers.UUIDField(required=False)
    workId = serializers.UUIDField(required=False)
    isExercise = serializers.BooleanField(required=False)
    performanceReady = serializers.BooleanField(required=False)
    parts = PiecePartSerializer(many=True, max_length=200, required=False)
    sectionTemplateSeen = serializers.ListField(child=ident(), max_length=200, required=False)
    materialIds = serializers.ListField(child=serializers.UUIDField(), max_length=100, required=False)
    projectCategory = serializers.CharField(max_length=220, required=False)
    projectCreated = serializers.DateField(required=False)

    def validate(self, value):
        if value["domain"] != "projects" and any(k in value for k in ("projectCategory", "projectCreated")):
            raise serializers.ValidationError("project_fields_on_non_project")
        if value["domain"] != "repertoire":
            if value["status"] == "begun" or any(k in value for k in ("composer", "startDate", "completionDate", "legacyId", "workId", "parts", "sectionTemplateSeen", "materialIds", "isExercise", "performanceReady")):
                raise serializers.ValidationError("piece_fields_on_non_piece")
        if value.get("isExercise") and value.get("performanceReady"):
            raise serializers.ValidationError("exercise_cannot_be_performance_ready")
        if value.get("startDate") and value.get("completionDate") and value["startDate"] > value["completionDate"]:
            raise serializers.ValidationError("invalid_piece_dates")
        if len(set(value.get("materialIds", []))) != len(value.get("materialIds", [])):
            raise serializers.ValidationError("duplicate_material")
        parts = value.get("parts", [])
        by_id = {p["id"]: p for p in parts}
        if len(by_id) != len(parts):
            raise serializers.ValidationError("duplicate_part")
        for part in parts:
            seen = {part["id"]}
            parent = part.get("parentId")
            while parent:
                if parent not in by_id or parent in seen:
                    raise serializers.ValidationError("invalid_part_parent")
                seen.add(parent)
                parent = by_id[parent].get("parentId")
        return value


class PlanSerializer(serializers.Serializer):
    id = ident()
    title = serializers.CharField(max_length=300)
    topics = serializers.ListField(child=ident(), max_length=30)
    blockId = ident(required=False)
    pieceId = ident(required=False)
    done = serializers.BooleanField()
    lessonId = serializers.CharField(max_length=36, required=False)


class PointSerializer(serializers.Serializer):
    x = serializers.FloatField(min_value=0, max_value=1000.1)
    y = serializers.FloatField(min_value=0, max_value=3000.1)
    pressure = serializers.FloatField(min_value=0, max_value=1, required=False)

    def validate(self, value):
        if not all(math.isfinite(v) for v in value.values()):
            raise serializers.ValidationError("invalid_point")
        return value


class StrokeSerializer(serializers.Serializer):
    points = PointSerializer(many=True, min_length=1, max_length=10000)
    color = serializers.RegexField(r"^#[0-9a-fA-F]{6}$")
    width = serializers.FloatField(min_value=1, max_value=100)
    marker = serializers.BooleanField()
    opacity = serializers.FloatField(min_value=0, max_value=1, required=False)
    tool = serializers.ChoiceField(choices=('pencil','fountain','felt','marker','eraser'), required=False)

    def validate_opacity(self, value):
        if not math.isfinite(value):
            raise serializers.ValidationError('invalid_opacity')
        return value

    def validate(self, value):
        if value.get('tool') == 'eraser':
            if 'opacity' not in value or value['marker'] or any('pressure' in p for p in value['points']):
                raise serializers.ValidationError('invalid_eraser')
        elif value['width'] > 40:
            raise serializers.ValidationError('invalid_width')
        return value

    def validate_width(self, value):
        if not math.isfinite(value):
            raise serializers.ValidationError("invalid_width")
        return value


class DrawingSerializer(serializers.Serializer):
    paper = serializers.ChoiceField(choices=("blank", "grid", "lined", "staff", "piano", "tab"))
    height = serializers.IntegerField(min_value=450, max_value=3000, required=False)
    musicHeader = serializers.BooleanField(required=False)
    pianoLayout = serializers.ChoiceField(choices=(2,), required=False)
    strokes = StrokeSerializer(many=True, max_length=1000)

    def validate(self, value):
        if any(p["y"] > value.get("height",450)+.1 for s in value["strokes"] for p in s["points"]):
            raise serializers.ValidationError("point_outside_page")
        return value


class StateSerializer(serializers.Serializer):
    topics = TopicSerializer(many=True, max_length=500)
    blocks = StoredBlockSerializer(many=True, max_length=500)
    statuses = serializers.DictField(child=serializers.ChoiceField(choices=STATUSES))
    events = EventSerializer(many=True, max_length=20000)
    items = ItemSerializer(many=True, max_length=2000)
    plan = PlanSerializer(many=True, max_length=1000)
    drawings = serializers.DictField(child=DrawingSerializer())
    excludedLegacyIds = serializers.ListField(child=serializers.UUIDField(), max_length=2000, required=False)
    projectCategories = serializers.ListField(child=serializers.CharField(max_length=200), max_length=100, required=False)

    def to_internal_value(self, data):
        if not isinstance(data, dict) or not set(STATE_FIELDS).issubset(data) or set(data) - set(STATE_FIELDS) - {'excludedLegacyIds', 'projectCategories'}:
            raise serializers.ValidationError("invalid_state_fields")
        try:
            if len(json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8")) > 2_000_000:
                raise serializers.ValidationError("state_too_large")
        except (ValueError, TypeError, RecursionError):
            raise serializers.ValidationError("invalid_state")
        return super().to_internal_value(data)

    def validate(self, value):
        for key in ("topics", "blocks", "events", "items", "plan"):
            ids = [row["id"] for row in value[key]]
            if len(set(ids)) != len(ids):
                raise serializers.ValidationError({key: "duplicate_id"})
        categories = value.get("projectCategories", [])
        if len({name.casefold() for name in categories}) != len(categories):
            raise serializers.ValidationError({"projectCategories": "duplicate_category"})
        allowed_categories = set(PROJECT_CATEGORIES) | {"custom:" + name for name in categories}
        for item in value["items"]:
            if "projectCategory" in item and item["projectCategory"] not in allowed_categories:
                raise serializers.ValidationError({"items": "unknown_project_category"})
        topic_map = dict(STARTER_IDS)
        for topic in value["topics"]:
            if topic["id"] in topic_map or topic["id"].startswith("technique:"):
                raise serializers.ValidationError("reserved_topic_id")
            topic_map[topic["id"]] = topic["domain"]

        def domain_of(topic_id):
            if topic_id in topic_map:
                return topic_map[topic_id]
            # Instrument-qualified technique topics use the existing starter keys.
            match = re.fullmatch(r"(technique:[A-Za-z]+)@(.{1,1000})", topic_id)
            if match and match.group(1) in STARTER_IDS:
                return "technique"
            raise serializers.ValidationError("unknown_topic")

        for key in value["statuses"]:
            domain_of(key)
        for row in value["events"] + value["plan"] + value["blocks"]:
            domains = {domain_of(k) for k in row["topics"]}
            if "domains" in row and row["kind"] not in ("item", "play", "part") and domains != set(row["domains"]):
                raise serializers.ValidationError("invalid_event_domains")
        pieces = {i["id"]: i for i in value["items"] if i["domain"] == "repertoire"}
        legacy = [i["legacyId"] for i in pieces.values() if "legacyId" in i]
        if len(legacy) != len(set(legacy)):
            raise serializers.ValidationError("duplicate_legacy_piece")
        for event in value["events"]:
            if event["kind"] in ("play", "part"):
                piece = pieces.get(event["itemId"])
                if not piece or not set(event.get("partIds", [])).issubset({p["id"] for p in piece.get("parts", [])}):
                    raise serializers.ValidationError("invalid_piece_reference")
        if len(value["drawings"]) > 1000:
            raise serializers.ValidationError("too_many_drawings")
        for key in value["drawings"]:
            domain_of(key)
        return value


class SaveSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=0, max_value=2147483646)
    state = StateSerializer()
    deletedEventIds = serializers.ListField(child=ident(), max_length=20000, required=False, default=list)
    clearedNoteIds = serializers.ListField(child=ident(), max_length=20000, required=False, default=list)
