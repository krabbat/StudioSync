"""Read the original Apple teaching calendar; export review data, never import."""
import csv
import io
import re
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.core.models import Student, User
from apps.core.views.icloud_calendar import _allowed_calendar_url, _connect, _credentials, _discover, _settings
from apps.lessons.icloud_notes import normal
from apps.lessons.icloud_sync import LOCAL_TZ, _dt, _expand, _key, _master_and_overrides, _raw

CANCEL = re.compile(r"\b(?:abgesagt|ausgefallen|entfällt|entfaellt|entfallen|nicht erschienen|cancelled|canceled|no.show)\b", re.I)
GROUP = re.compile(r"\b(?:familie|gruppe|gruppenunterricht|duo|paarunterricht)\b|\s(?:&|und|\+)\s", re.I)
HEADERS = [
    "Übernehmen (ja/nein)", "Vorname (korrigieren)", "Nachname (korrigieren)",
    "Kalendertitel", "Titelvarianten", "Erster Termin", "Letzter Termin",
    "Unterrichtseinheiten laut Kalender", "Unterrichtsminuten laut Kalender",
    "Absagen", "Letzte bekannte Anschrift", "Weitere Anschriften", "Adresse vom",
    "Instrument (Hinweis)", "Schülerstatus", "StudioSync-ID", "Prüfhinweise",
]
INSTRUMENTS = {"klavier", "gitarre", "akkordeon", "blockflöte", "querflöte",
               "saxophon", "geige", "violine", "musiktheorie", "gehörbildung", "musiktechnik"}


def safe_cell(value):
    # Prevent spreadsheet formula evaluation on untrusted calendar text.
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


# Names cannot be proven from free text. Reject obvious non-person events.
NON_PERSON = re.compile(r"\b(?:geburtstag|birthday|geburtstage|ferien|urlaub|feiertag|arzt|zahnarzt|einkauf|meeting|besprechung|termin|probe|konzert|feier|hochzeit|weihnachten|ostern|unterricht|musikunterricht|klavierunterricht|gitarrenunterricht|test|studio|privat|sport|schule|unterrichtsfrei|jubiläum|party|fahrt|reparatur|friseur|werkstatt|impfung|urlaubstag|mittagessen|arbeit|bank|einkaufen|training|unterrichtsplanung|musikschule|klavier|gitarre|saxophon|akkordeon|geige|violine|blockflöte|querflöte)\b", re.I)
NAME_TOKEN = re.compile(r"[^\W\d_]+(?:[-’'][^\W\d_]+)*\.?$", re.UNICODE)


def name_candidate(title):
    parts = title.split()
    return bool(1 <= len(parts) <= 5 and not NON_PERSON.search(title)
                and not GROUP.search(title) and not CANCEL.search(title)
                and all(NAME_TOKEN.fullmatch(p) for p in parts))


# A calendar title can be suitable for manual review without being a single
# person's name. Keep the original title and slot identity unchanged.
ADDRESS_SUFFIX = re.compile(
    r"(?:,\s*|\s+)(?:[^\W\d_]+(?:[-’'][^\W\d_]+)*\s+){0,3}"
    r"[^\W\d_]*(?:straße|strasse|str\.|weg|allee|platz|ring|damm|gasse|chaussee)\s+\d+[a-z]?"
    r"(?:\s*[-/]\s*\d+[a-z]?)?(?:\s*,?\s*\d{5}\s+[^\W\d_][^\d]*)?$", re.I
)
PERSON_SEPARATOR = re.compile(r"\s*[,;&+]\s*|\s+und\s+", re.I)
GROUP_PREFIX = re.compile(r"^(?:familie|gruppe|gruppenunterricht|duo|paarunterricht)\s*[:\-]?\s+", re.I)


def review_candidate(title):
    if NON_PERSON.search(title) or CANCEL.search(title):
        return False
    if name_candidate(title):
        return True
    # Strip a recognizable trailing street/house number for classification
    # only. Arbitrary numbered events (e.g. "Anna 123") remain excluded.
    names = ADDRESS_SUFFIX.sub("", title).strip()
    names = GROUP_PREFIX.sub("", names).strip()
    parts = PERSON_SEPARATOR.split(names)
    return bool(parts and all(name_candidate(part) for part in parts))


def calendar_rows(calendar, students, *, now=None, from_date=None, details=None, names_only=False):
    now = now or timezone.now()
    low = datetime.combine(from_date or date(1900, 1, 1), datetime.min.time(), LOCAL_TZ)
    stats = Counter()
    by_slot = {}
    roster = defaultdict(list)
    for pupil in students:
        roster[normal(pupil.user.get_full_name())].append(pupil)
    for item in calendar.events():
        stats["resources"] += 1
        raw = item.data
        if not raw:
            item.load()
            raw = item.data
        if not raw:
            raise CommandError("Kalendereintrag nicht vollständig lesbar; Export abgebrochen.")
        data, master, overrides = _master_and_overrides(_raw(raw))
        if _dt(master["DTSTART"].dt) is None:
            stats["all_day"] += 1
            continue
        if isinstance(master.get("RRULE"), list) or master.get("EXRULE") or any(str(v["RECURRENCE-ID"].params.get("RANGE", "")).upper() == "THISANDFUTURE" for v in overrides.values()):
            raise CommandError("Nicht unterstützte historische Serienregel (mehrfache RRULE/EXRULE/THISANDFUTURE); kein vollständiger Export möglich.")
        for event in [master, *overrides.values()]:
            dates = event.get("RDATE", [])
            for values in dates if isinstance(dates, list) else [dates]:
                if any(isinstance(v.dt, tuple) for v in values.dts):
                    raise CommandError("RDATE-Zeitraum gefunden; Export zur Vermeidung falscher Zählung abgebrochen.")
        # Convert explicit duration to DTEND for the shared historical expander.
        # This modifies only the in-memory copy, never the source calendar.
        for event in [master, *overrides.values()]:
            if event.get("DURATION") and not event.get("DTEND") and event.get("DTSTART"):
                start = _dt(event["DTSTART"].dt)
                if start is not None:
                    event.add("DTEND", start + event.decoded("DURATION"))
                    del event["DURATION"]
        missing_duration = not master.get("DTEND")
        for occ in _expand(data.to_ical(), now=now, low=low, high=now, historical_wall_clock=True):
            start, end = occ["start"], occ["end"]
            if not start or not end or end <= start or end > now or start < low:
                continue
            title = " ".join(occ["title"].split())
            if not title or normal(title).startswith("studiosync verbindungstest"):
                stats["empty_or_test"] += 1
                continue
            if names_only and not review_candidate(title) and normal(title) not in roster:
                stats["non_name"] += 1
                continue
            cancelled = bool(occ["cancelled"] or CANCEL.search(title))
            # Remove exact duplicate slots, but do not merge different names.
            # Conflicting cancel states are conservatively counted as cancelled.
            slot = (normal(title), _key(start), _key(end))
            online = str(occ.get("online_marker", "")) == "1"
            location = "" if online else " ".join(occ["location"].split())
            if not online:
                override = overrides.get(occ["rid"])
                # Apple's map location can contain a separate postal address.
                candidate = override if override is not None and (
                    "LOCATION" in override or "X-APPLE-STRUCTURED-LOCATION" in override
                ) else master
                structured = candidate.get("X-APPLE-STRUCTURED-LOCATION")
                if structured is not None and not isinstance(structured, list):
                    address = structured.params.get("X-ADDRESS")
                    if isinstance(address, str) and address.strip():
                        location = " ".join(address.replace("\\n", ", ").split())
            first_line = occ["description"].splitlines()[:1]
            if first_line and CANCEL.fullmatch(first_line[0].strip()):
                cancelled = True
            instrument = first_line[0].strip() if first_line and normal(first_line[0]) in INSTRUMENTS else ""
            row = by_slot.get(slot)
            if row is None:
                by_slot[slot] = {"title": title, "start": start, "end": end, "cancelled": cancelled,
                                 "locations": {location} if location else set(), "instruments": {instrument} if instrument else set(),
                                 "variants": {title}, "estimated": missing_duration, "conflict": False}
            else:
                stats["duplicates"] += 1
                row["conflict"] |= row["cancelled"] != cancelled
                row["cancelled"] |= cancelled
                if location:
                    row["locations"].add(location)
                if instrument:
                    row["instruments"].add(instrument)
                row["variants"].add(title)
                row["estimated"] |= missing_duration
    grouped = defaultdict(list)
    for slot, row in by_slot.items():
        grouped[slot[0]].append(row)
    result = []
    for key, items in sorted(grouped.items()):
        items.sort(key=lambda r: (r["start"], r["end"]))
        held = [r for r in items if not r["cancelled"]]
        cancelled = len(items)-len(held)
        variants = sorted(set().union(*(r["variants"] for r in items)))
        title = items[-1]["title"]
        matches = roster[key]
        hints = []
        first, last, status, pupil_id = "", "", "Nicht erfasst", ""
        if len(matches) == 1:
            pupil = matches[0]
            first, last = pupil.user.first_name, pupil.user.last_name
            status, pupil_id = ("Aktiv" if pupil.is_active else "Inaktiv"), str(pupil.pk)
        elif len(matches) > 1:
            status = "Mehrdeutig"
            hints.append("Mehrere vorhandene Schüler mit diesem Namen")
        else:
            hints.append("Name/Unterrichtsbezug prüfen")
            # Suggestions only, not a claim that arbitrary calendar titles are names.
            parts = title.split()
            if name_candidate(title):
                first, last = parts[0], " ".join(parts[1:])
        if GROUP.search(title) or PERSON_SEPARATOR.search(ADDRESS_SUFFIX.sub("", title)):
            hints.append("Familie/Gruppe: Teilnehmer manuell aufteilen")
            if not matches:
                first, last = "", ""
        if ADDRESS_SUFFIX.search(title):
            hints.append("Anschrift im Kalendertitel: Namen und Anschrift prüfen")
            if not matches:
                first, last = "", ""
        if CANCEL.search(title):
            hints.append("Absage im Titel: Namensvariante prüfen")
        if any(r["estimated"] for r in held):
            hints.append("Dauer teilweise geschätzt (fehlendes DTEND)")
        if any(r["conflict"] for r in items):
            hints.append("Doppelte Termine mit widersprüchlichem Absagestatus")
        if not held:
            hints.append("Keine nicht abgesagten vergangenen Termine")
        addresses = {}
        for r in held:
            for loc in sorted(r["locations"]):
                addresses[loc] = r["start"]
        ordered = sorted(addresses, key=lambda a: (addresses[a], a), reverse=True)
        if len(ordered) > 1:
            hints.append("Mehrere Kalenderorte; Anschrift prüfen")
        if not ordered:
            hints.append("Keine Anschrift im Kalender")
        if ordered and sum(addresses[a] == addresses[ordered[0]] for a in ordered) > 1:
            hints.append("Mehrere Orte zum jüngsten Termin")
        instruments = sorted(set().union(*(r["instruments"] for r in held))) if held else []
        fmt = lambda d: d.astimezone(LOCAL_TZ).date().isoformat()
        result.append([
            "nein" if matches or not held else "", first, last, title, " | ".join(variants),
            fmt(held[0]["start"]) if held else "", fmt(held[-1]["start"]) if held else "",
            len(held), round(sum((r["end"]-r["start"]).total_seconds()/60 for r in held), 2),
            cancelled, ordered[0] if ordered else "", " | ".join(ordered[1:]),
            fmt(addresses[ordered[0]]) if ordered else "", " | ".join(instruments),
            status, pupil_id, "; ".join(hints),
        ])
        if details is not None:
            details.append({"key": key, "slots": [[_key(r["start"]), _key(r["end"])] for r in held], "row": dict(zip(HEADERS, result[-1]))})
        stats["past_occurrences"] += len(held)
        stats["cancelled"] += cancelled
    stats["rows"] = len(result)
    return result, stats


class Command(BaseCommand):
    help = "Export historical Apple teaching calendar titles for manual alumni review (read-only)."

    def add_arguments(self, parser):
        parser.add_argument("--list-calendars", action="store_true")
        parser.add_argument("--calendar", help="Exact name of the original teaching calendar")
        parser.add_argument("--from-date", type=date.fromisoformat)
        parser.add_argument("--owner", help="Admin ID if multiple iCloud accounts exist")

    def handle(self, *args, **options):
        users = User.objects.filter(role="admin", owned_studios__isnull=False).distinct()
        if options["owner"]:
            users = users.filter(pk=options["owner"])
        users = [u for u in users if _settings(u).get("icloud_username") and _settings(u).get("icloud_app_password")]
        if len(users) != 1:
            raise CommandError("Genau ein konfiguriertes iCloud-Konto erforderlich; ggf. --owner nutzen.")
        if not options["list_calendars"] and not options["calendar"]:
            raise CommandError("Erst --list-calendars, danach --calendar mit exaktem Namen verwenden.")
        user = users[0]
        studios = list(user.owned_studios.all()[:2])
        if len(studios) != 1:
            raise CommandError("Export erfordert eindeutige Studio-Zuordnung.")
        sync_url = str(_settings(user).get("icloud_calendar_url") or "").rstrip("/")
        username, password = _credentials(user)
        try:
            with _connect(username, password) as client:
                calendars = _discover(client)
                if options["list_calendars"]:
                    for item in calendars:
                        marker = " [laufender StudioSync-Kalender]" if item["url"].rstrip("/") == sync_url else ""
                        self.stdout.write(item["name"] + marker)
                    return
                matches = [item for item in calendars if item["name"] == options["calendar"]]
                if len(matches) != 1:
                    raise CommandError("Kalendername fehlt oder ist nicht eindeutig.")
                target = _allowed_calendar_url(matches[0]["url"])
                if target.rstrip("/") == sync_url:
                    raise CommandError("Bitte ursprünglichen Unterrichtskalender statt Synchronisationskalender auswählen.")
                students = list(Student.objects.filter(studio=studios[0]).select_related("user"))
                rows, stats = calendar_rows(client.calendar(url=target), students, from_date=options["from_date"])
        except CommandError:
            raise
        except Exception as exc:
            # No credentials, calendar URL, names or private event bodies in logs.
            raise CommandError(f"Kalenderexport fehlgeschlagen ({type(exc).__name__}); keine CSV ausgegeben.") from None
        stream = io.StringIO(newline="")
        writer = csv.writer(stream, delimiter=";", lineterminator="\r\n")
        writer.writerow(HEADERS)
        writer.writerows([safe_cell(cell) for cell in row] for row in rows)
        self.stdout.write("\ufeff" + stream.getvalue(), ending="")
        self.stderr.write("Export (nur Lesen): " + ", ".join(f"{k}={v}" for k,v in sorted(stats.items())))
