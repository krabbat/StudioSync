"""Versioned, studio-independent MUSart library data. No database access here."""
import hashlib
import json
import re
import unicodedata
from pathlib import Path
from uuid import UUID, uuid5

LIBRARY_ROOT = Path(__file__).resolve().parents[2] / "data" / "musart_teaching_library"
NAMESPACE = UUID("fb712f05-4d05-4c62-9a9d-bdc957641409")
TEXT_FIELDS = (
    "title", "prerequisites", "learning_goal", "simplification", "extension",
    "success_criteria", "transfer", "home_practice", "pedagogical_note",
    "accessibility_adaptation",
)
LIST_FIELDS = ("topics", "instruments", "levels", "age_groups", "source_ids",
               "steps", "materials_needed", "methods")
LEVELS = {"einstieg": "Einstieg", "grundlagen": "Grundlagen",
          "mittelstufe": "Mittelstufe", "fortgeschritten": "Fortgeschritten",
          "anspruchsvoll": "Anspruchsvoll"}
AGES = {"vorschul": "Vorschulkinder", "schulkind": "Schulkinder",
        "jugend": "Jugendliche", "erwachsen": "Erwachsene", "senior": "Senioren"}
INSTRUMENTS = {"piano", "guitar", "accordion", "saxophone", "recorder", "flute", "violin", "percussion"}
GENERAL = {"reading", "rhythm", "harmony", "ear", "improvisation", "composition", "interpretation"}
RECORD_FIELDS = set(TEXT_FIELDS + LIST_FIELDS + ("id", "group", "minutes", "language", "status"))
PAYLOAD_FIELDS = ("title", "learning_goal", "instructions", "minutes", "topics", "instruments", "external_links")


class LibraryError(ValueError):
    pass


def stable_id(studio_id, source_id):
    return uuid5(NAMESPACE, f"{UUID(str(studio_id))}:{source_id}")


def normalized(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def content_key(data):
    return (normalized(data["learning_goal"]), normalized(data["instructions"]))


def unique_json_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise LibraryError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def require(condition, message):
    if not condition:
        raise LibraryError(message)


def string(value):
    return isinstance(value, str) and bool(value.strip())


def validate_record(record, group, sources):
    require(isinstance(record, dict) and set(record) == RECORD_FIELDS,
            f"Invalid record fields in {group}")
    sid = record["id"]
    require(isinstance(sid, str) and re.fullmatch(r"MUSART-[A-Z]+-[0-9]{4,}", sid)
            and sid.split("-")[1].lower() == group, f"Invalid source ID: {sid}")
    require(record["group"] == group, f"{sid}: group mismatch")
    require(record["language"] == "de" and record["status"] in ("pilot", "reviewed", "approved"),
            f"{sid}: unsupported language or status")
    require(type(record["minutes"]) is int and 1 <= record["minutes"] <= 240, f"{sid}: invalid duration")
    for field in TEXT_FIELDS:
        require(string(record[field]), f"{sid}: missing {field}")
    for field in LIST_FIELDS:
        values = record[field]
        require(isinstance(values, list) and all(string(v) for v in values)
                and (bool(values) or field == "instruments"), f"{sid}: invalid {field}")
        if field in ("topics", "instruments", "levels", "age_groups", "source_ids"):
            require(len(set(values)) == len(values), f"{sid}: duplicate {field}")
    require(len(record["steps"]) >= 3 and all(len(s) >= 15 for s in record["steps"]), f"{sid}: incomplete steps")
    require(set(record["levels"]) <= LEVELS.keys() and set(record["age_groups"]) <= AGES.keys(), f"{sid}: invalid target group")
    require(set(record["instruments"]) <= INSTRUMENTS, f"{sid}: invalid instrument")
    if group in INSTRUMENTS:
        require(group in record["instruments"], f"{sid}: primary instrument missing")
    require(set(record["source_ids"]) <= sources.keys(), f"{sid}: unknown source")


def payload_for(record, sources):
    instructions = [
        "Leistungsstand: " + ", ".join(LEVELS[x] for x in record["levels"]) +
        "\nAltersgruppen: " + ", ".join(AGES[x] for x in record["age_groups"]),
        "Voraussetzungen\n" + record["prerequisites"],
        "Durchführung\n" + "\n".join(f"{i}. {step}" for i, step in enumerate(record["steps"], 1)),
        "Vereinfachung\n" + record["simplification"],
        "Erweiterung\n" + record["extension"],
        "Beobachtungskriterien\n" + record["success_criteria"],
        "Transfer\n" + record["transfer"],
        "Selbstständig üben\n" + record["home_practice"],
        "Materialbedarf\n" + ", ".join(record["materials_needed"]),
        "Anpassung\n" + record["accessibility_adaptation"],
        "Pädagogischer Hintergrund\n" + ", ".join(record["methods"]) + ". " + record["pedagogical_note"],
    ]
    return {
        "title": record["title"], "learning_goal": record["learning_goal"],
        "minutes": record["minutes"], "topics": record["topics"], "instruments": record["instruments"],
        "instructions": "\n\n".join(instructions),
        "external_links": [{"title": sources[s]["title"], "url": sources[s]["url"]} for s in record["source_ids"]],
    }


def load_library(root=LIBRARY_ROOT):
    """Read only declared catalog files and calculate a digest of the exact inputs."""
    root = Path(root)
    digest = hashlib.sha256()

    def read(name):
        raw = (root / name).read_bytes()
        digest.update(name.encode("utf-8") + b"\0" + raw + b"\0")
        return json.loads(raw.decode("utf-8"), object_pairs_hook=unique_json_pairs)

    try:
        manifest = read("manifest.json")
        schema = read("schema.json")
        raw_sources = read("sources.json")
        require(isinstance(manifest, dict) and manifest.get("library") == "MUSart Teaching Library"
                and manifest.get("language") == "de" and string(manifest.get("version")), "Invalid manifest")
        require(isinstance(schema, dict) and set(schema.get("required", [])) == RECORD_FIELDS, "Source schema mismatch")
        require(isinstance(raw_sources, list), "Invalid sources")
        sources = {}
        for source in raw_sources:
            require(isinstance(source, dict) and all(string(source.get(k)) for k in (
                "id", "title", "url", "type", "relevance", "limitations", "access", "checked_on", "reuse")),
                "Incomplete source metadata")
            require(source["id"] not in sources, f"Duplicate source: {source['id']}")
            sources[source["id"]] = source

        files = manifest.get("files")
        allowed = {f"instruments/{x}.json" for x in INSTRUMENTS} | {f"general/{x}.json" for x in GENERAL}
        require(isinstance(files, list) and bool(files) and all(isinstance(f, str) and f in allowed for f in files)
                and len(set(files)) == len(files), "Invalid manifest file list")
        # Fail if a new module was accidentally omitted from the manifest.
        actual = {p.relative_to(root).as_posix() for folder in ("instruments", "general")
                  for p in (root / folder).glob("*.json")}
        require(actual == set(files), "Manifest does not match the module files")
        records = []
        ids, titles, contents = set(), set(), set()
        for filename in sorted(files):
            group = Path(filename).stem
            batch = read(filename)
            require(isinstance(batch, list) and bool(batch), f"Invalid module: {filename}")
            for record in batch:
                validate_record(record, group, sources)
                sid = record["id"]
                payload = payload_for(record, sources)
                title = normalized(payload["title"])
                key = content_key(payload)
                require(sid not in ids, f"Duplicate ID: {sid}")
                require(title not in titles, f"Duplicate title: {sid}")
                require(key not in contents, f"Duplicate content: {sid}")
                ids.add(sid)
                titles.add(title)
                contents.add(key)
                records.append((sid, payload))
        require(type(manifest.get("count")) is int and manifest["count"] == len(records), "Manifest count mismatch")
        return manifest, sorted(records), digest.hexdigest()
    except (OSError, UnicodeError, json.JSONDecodeError, KeyError, TypeError) as exc:
        raise LibraryError(f"Cannot read library: {exc}") from exc
