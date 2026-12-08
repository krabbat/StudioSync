"""Temporary owner-only review interface for the historical Apple calendar."""
from datetime import datetime
import json
from hashlib import sha256
import re
import uuid

from django.core import signing
from django.core.management.base import CommandError
from django.db import transaction
from django.db.models import Max, Min, Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.core.models import AlumniImport, AlumniImportDraft, Student, Studio, TeachingContract, User
from apps.core.views.icloud_calendar import (
    _AdminICloudView, _allowed_calendar_url, _connect, _credentials, _discover, _settings,
)
from apps.lessons.management.commands.export_icloud_student_history import calendar_rows
from apps.lessons.icloud_notes import normal
from apps.lessons.icloud_sync import LOCAL_TZ, _key
from apps.lessons.models import Lesson

SALT = "studiosync.alumni.preview.v1"
DRAFT_SALT = "studiosync.alumni.draft.v1"


def studio_for_owner(request):
    studios = list(request.user.owned_studios.all()[:2])
    if len(studios) != 1 or (getattr(request, "studio", None) and request.studio.pk != studios[0].pk):
        raise PermissionDenied("Eindeutige Studio-Zuordnung erforderlich.")
    return studios[0]


def pupils(studio):
    return Student.objects.filter(studio=studio, user__role="student").select_related("user", "family")


def choices(studio):
    result = []
    for s in pupils(studio):
        address = s.family if s.family_id and s.family.address_line1 else s
        result.append({"id": str(s.pk), "name": s.user.get_full_name(), "active": s.is_active,
                       "address": ", ".join(filter(None, [address.address_line1,
                                              " ".join(filter(None, [address.postal_code, address.city]))]))})
    return result


def source_key(url):
    return sha256(url.rstrip("/").encode()).hexdigest()


def source_slot(title, slot):
    return sha256(("\x1f".join([normal(title), *slot])).encode()).hexdigest()


def saved_index(studio, source):
    index = {}
    for batch in AlumniImport.objects.filter(studio=studio, source=source).select_related("student__user"):
        for slot in batch.slots:
            index[source_slot(batch.title, slot)] = batch
    return index


def calendar_options(user, client):
    sync = str(_settings(user).get("icloud_calendar_url") or "").rstrip("/")
    result = []
    for item in _discover(client):
        if item["url"].rstrip("/") == sync:
            continue
        color = ""
        # Apple's calendar-color is a collection property, not a VEVENT color.
        try:
            from xml.etree import ElementTree
            body = ('<?xml version="1.0" encoding="utf-8"?>'
                    '<d:propfind xmlns:d="DAV:" xmlns:a="http://apple.com/ns/ical/">'
                    '<d:prop><a:calendar-color/></d:prop></d:propfind>')
            reply = client.request(item["url"], "PROPFIND", body=body,
                                   headers={"Depth": "0", "Content-Type": "application/xml; charset=utf-8"})
            value = ""
            if reply.status == 207:
                element = ElementTree.fromstring(reply.raw).find(".//{http://apple.com/ns/ical/}calendar-color")
                if element is not None:
                    value = element.text or ""
            if re.fullmatch(r"#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?", str(value)):
                color = str(value)[:7]
        except Exception:
            pass
        result.append({**item, "color": color})
    return result


class PreviewSerializer(serializers.Serializer):
    calendar = serializers.CharField(max_length=2000)
    from_date = serializers.DateField()


class ImportSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=2000000)
    target = serializers.UUIDField(required=False, allow_null=True)
    first_name = serializers.CharField(max_length=100, allow_blank=True)
    last_name = serializers.CharField(max_length=100, allow_blank=True)
    first_date = serializers.DateField()
    last_date = serializers.DateField()
    lesson_count = serializers.IntegerField(min_value=0, max_value=999999)
    address = serializers.CharField(max_length=500, allow_blank=True)
    instrument = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")

    def validate(self, attrs):
        if attrs["first_date"] > attrs["last_date"] or attrs["last_date"] > timezone.localdate():
            raise serializers.ValidationError("Ungültiger historischer Zeitraum.")
        if not attrs.get("target") and not (attrs["first_name"].strip() or attrs["last_name"].strip()):
            raise serializers.ValidationError("Name erforderlich.")
        return attrs


class DraftRowSerializer(serializers.Serializer):
    id = serializers.RegexField(r"^[a-f0-9]{64}$")
    token = serializers.CharField(max_length=2000000)
    title = serializers.CharField(max_length=500)
    first_name = serializers.CharField(max_length=100, allow_blank=True, trim_whitespace=False)
    last_name = serializers.CharField(max_length=100, allow_blank=True, trim_whitespace=False)
    first_date = serializers.CharField(max_length=10, allow_blank=True)
    last_date = serializers.CharField(max_length=10, allow_blank=True)
    lesson_count = serializers.IntegerField(min_value=0, max_value=999999)
    address = serializers.CharField(max_length=500, allow_blank=True, trim_whitespace=False)
    other_addresses = serializers.CharField(max_length=20000, allow_blank=True)
    instrument = serializers.CharField(max_length=100, allow_blank=True)
    hint = serializers.CharField(max_length=2000, allow_blank=True)
    target = serializers.CharField(max_length=36, allow_blank=True)
    selected = serializers.BooleanField(default=False)
    imported = serializers.BooleanField(default=False)
    partial = serializers.BooleanField(default=False)
    edited = serializers.BooleanField(default=False)


class DraftSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=0)
    calendar = serializers.CharField(max_length=2000)
    from_date = serializers.DateField()
    rows = DraftRowSerializer(many=True, max_length=10000)
    hidden = serializers.ListField(child=serializers.RegexField(r"^[a-f0-9]{64}$"), max_length=20000)
    search = serializers.CharField(max_length=500, allow_blank=True)
    sort_key = serializers.ChoiceField(choices=("first_name", "last_name", "first_date", "last_date", "lesson_count", "address", "target", "selected", "hidden"))
    sort_asc = serializers.BooleanField()
    show_hidden = serializers.BooleanField()
    scroll_top = serializers.IntegerField(min_value=0, max_value=100000000, required=False, default=0)


def draft_response(draft, studio):
    if not draft:
        return None
    state = dict(draft.state)
    source = source_key(state["calendar"])
    index = saved_index(studio, source)
    hidden = set(state["hidden"])
    rows = []
    for original in state["rows"]:
        row = dict(original)
        # Reissue short-lived import tokens only from a server-verified saved draft.
        payload = signing.loads(row["token"], salt=DRAFT_SALT)
        row["token"] = signing.dumps(payload, salt=SALT, compress=True)
        slots = payload["slots"]
        known = [index.get(source_slot(payload["title"], slot)) for slot in slots]
        ids = {str(batch.student_id) for batch in known if batch is not None}
        complete = bool(slots) and all(known) and len(ids) == 1
        row["imported"] = complete
        row["partial"] = any(known) and not complete
        if complete:
            row["target"] = next(iter(ids))
        if complete or row["partial"] or row["id"] in hidden:
            row["selected"] = False
        rows.append(row)
    state["rows"] = rows
    return {"state": state, "revision": draft.revision, "updated_at": draft.updated_at.isoformat()}


@transaction.atomic
def save_draft(studio, actor, data):
    Studio.objects.select_for_update().get(pk=studio.pk)
    draft = AlumniImportDraft.objects.filter(studio=studio, owner=actor).first()
    if data["revision"] != (draft.revision if draft else 0):
        return None
    # Verify original row identities before saving. Existing trusted draft tokens
    # may be old; use the verified stored payload instead of trusting an expired
    # token from an unrelated row or extending arbitrary client data.
    previous = {row["id"]: row for row in draft.state["rows"]} if draft else {}
    source = source_key(data["calendar"])
    seen = set()
    rows = []
    for original in data["rows"]:
        row = dict(original)
        if row["id"] in seen:
            raise ValidationError("Doppelter Eintrag im Arbeitsstand.")
        seen.add(row["id"])
        try:
            payload = signing.loads(row["token"], salt=SALT, max_age=86400)
        except signing.SignatureExpired:
            old = previous.get(row["id"])
            if not old:
                raise ValidationError("Abfrage abgelaufen. Bitte erneut abfragen.")
            try:
                payload = signing.loads(old["token"], salt=DRAFT_SALT)
                expired = signing.loads(row["token"], salt=SALT)
            except signing.BadSignature:
                raise ValidationError("Ungültiger Arbeitsstand.")
            if payload != expired:
                raise ValidationError("Abfrage abgelaufen. Bitte erneut abfragen.")
        except signing.BadSignature:
            raise ValidationError("Ungültiger Arbeitsstand.")
        if (payload.get("owner") != str(actor.pk) or payload.get("studio") != str(studio.pk)
                or payload.get("source") != source or payload.get("title") != row["title"]
                or sha256((source+normal(row["title"])).encode()).hexdigest() != row["id"]):
            raise PermissionDenied("Arbeitsstand gehört nicht zu dieser Abfrage.")
        row["token"] = signing.dumps(payload, salt=DRAFT_SALT, compress=True)
        rows.append(row)
    state = {key: value for key, value in data.items() if key != "revision"}
    state["rows"] = rows
    state["from_date"] = data["from_date"].isoformat()
    state["hidden"] = list(dict.fromkeys(data["hidden"]))
    if len(json.dumps(state, ensure_ascii=False).encode()) > 4 * 1024 * 1024:
        raise ValidationError("Arbeitsstand zu groß zum Speichern.")
    if draft:
        draft.state = state
        draft.revision += 1
        draft.save(update_fields=["state", "revision", "updated_at"])
    else:
        draft = AlumniImportDraft.objects.create(studio=studio, owner=actor, state=state)
    return draft


def split_address(address):
    # Only split an explicit German postal code. Never invent address data.
    match = re.search(r"(?<!\d)(\d{5})\s+([^,]+)(?:,.*)?$", address)
    if match:
        street, postal, city = address[:match.start()].rstrip(", "), match.group(1), match.group(2).strip()
    else:
        street, postal, city = address, "", ""
    if len(street) > 200 or len(city) > 100:
        raise ValidationError("Anschrift zu lang; bitte vor Übernahme korrigieren.")
    return street, postal, city


@transaction.atomic
def import_one(studio, actor, data):
    try:
        payload = signing.loads(data["token"], salt=SALT, max_age=86400)
    except signing.SignatureExpired:
        # A saved workspace remains usable after a long editing session.
        try:
            payload = signing.loads(data["token"], salt=SALT)
            draft = AlumniImportDraft.objects.filter(studio=studio, owner=actor).first()
            if not draft or not any(signing.loads(row["token"], salt=DRAFT_SALT) == payload
                                    for row in draft.state["rows"]):
                raise signing.BadSignature()
        except signing.BadSignature:
            raise ValidationError("Abfrage abgelaufen oder ungültig. Bitte Arbeitsstand laden.")
    except signing.BadSignature:
        raise ValidationError("Abfrage abgelaufen oder ungültig. Bitte neu abfragen.")
    if payload.get("owner") != str(actor.pk) or payload.get("studio") != str(studio.pk):
        raise PermissionDenied()
    slots = payload["slots"]
    title = payload["title"]
    source = payload["source"]
    if not slots:
        raise ValidationError("Keine historischen Termine zum Übernehmen.")
    Studio.objects.select_for_update().get(pk=studio.pk)
    index = saved_index(studio, source)
    previous = [index.get(source_slot(title, slot)) for slot in slots]
    known = [b for b in previous if b is not None]
    if known:
        ids = {b.student_id for b in known}
        if len(known) == len(slots) and len(ids) == 1:
            existing = known[0].student
            if data.get("target") and data["target"] != existing.pk:
                raise ValidationError("Bereits einem anderen Schüler zugeordnet.")
            return existing, True
        raise ValidationError("Teilweise bereits übernommen. Bitte Abfrage erneuern und nur neue Termine prüfen.")
    target = data.get("target")
    if target:
        student = pupils(studio).filter(pk=target).first()
        if student is None:
            raise ValidationError("Schüler nicht gefunden.")
        student = Student.objects.select_for_update().get(pk=student.pk, studio=studio)
        # Reject any overlap with another imported alias of the same pupil.
        old = {tuple(slot) for batch in student.alumni_imports.filter(source=source) for slot in batch.slots}
        overlap = old.intersection(map(tuple, slots))
        # Existing scheduled/completed StudioSync events are not historical additions.
        actual = Lesson.objects.filter(studio=studio).filter(Q(student=student) | Q(participants__student=student)).values_list("scheduled_start", "scheduled_end")
        existing_slots = {(_key(start), _key(end)) for start, end in actual}
        overlap |= existing_slots.intersection(map(tuple, slots))
        if overlap:
            if data["lesson_count"] != len(slots):
                raise ValidationError("Überschneidende Termine bei manuell korrigierter Stundenzahl. Bitte zuerst den Zeitraum eingrenzen.")
            # With an unchanged count each source slot corresponds to one lesson.
            # Mark duplicate slots as reviewed, but never count them again.
            data = {**data, "lesson_count": len(slots) - len(overlap)}
        # A merge into an active pupil or a real contract must never end that contract.
        # For an inactive archival pupil extend a previously imported end date,
        # but preserve an explicitly different end date.
        previous_end = student.alumni_imports.filter(studio=studio).aggregate(value=Max("last_date"))["value"]
        student.enrollment_date = min(student.enrollment_date, data["first_date"])
        student.last_lesson_date = max(filter(None, [student.last_lesson_date, data["last_date"]]))
        fields = ["enrollment_date", "last_lesson_date", "updated_at"]
        if (not student.is_active and not TeachingContract.objects.filter(student=student).exists()
                and (student.contract_end_date is None or student.contract_end_date == previous_end)):
            student.contract_end_date = max(filter(None, [previous_end, data["last_date"]]))
            fields.append("contract_end_date")
        if not student.address_line1 and not student.postal_code and not student.city and not student.family_id:
            student.address_line1, student.postal_code, student.city = split_address(data["address"])
            fields += ["address_line1", "postal_code", "city"]
        student.save(update_fields=fields)
    else:
        full_name = normal(data["first_name"] + " " + data["last_name"])
        if any(normal(s.user.get_full_name()) == full_name for s in pupils(studio)):
            raise ValidationError("Name bereits vorhanden. Bitte 'Hinzufügen zu' auswählen.")
        # Use the existing placeholder-email convention. No password, invitation,
        # enabled login, or post-save integrations for archival accounts.
        user = User(email=f"student-{uuid.uuid4().hex}@example.invalid", first_name=data["first_name"],
                    last_name=data["last_name"], role="student", is_active=False, is_approved=False)
        user.set_unusable_password()
        User.objects.bulk_create([user])
        street, postal, city = split_address(data["address"])
        student = Student(user=user, studio=studio, is_active=False, enrollment_date=data["first_date"],
                          last_lesson_date=data["last_date"], contract_end_date=data["last_date"], instrument=data["instrument"],
                          address_line1=street, postal_code=postal, city=city)
        Student.objects.bulk_create([student])
    AlumniImport.objects.create(studio=studio, student=student, source=source, title=title,
                               slots=slots, first_date=data["first_date"], last_date=data["last_date"],
                               lesson_count=data["lesson_count"])
    return student, False


@transaction.atomic
def repair_imported_dates(studio):
    """Fill missing historical dates from reviewed batches without touching drafts."""
    Studio.objects.select_for_update().get(pk=studio.pk)
    ranges = (AlumniImport.objects.filter(studio=studio, student__studio=studio)
              .values("student_id").annotate(first=Min("first_date"), last=Max("last_date"))
              .order_by("student_id"))
    counts = {"updated": 0, "unchanged": 0, "protected": 0}
    for item in ranges:
        student = Student.objects.select_for_update().filter(pk=item["student_id"], studio=studio).first()
        if student is None or student.is_active or TeachingContract.objects.filter(student=student).exists():
            counts["protected"] += 1
            continue
        # An already filled contract end marks a completed date record.
        # Do not undo subsequent manual date corrections on another repair run.
        if student.contract_end_date is not None:
            counts["unchanged"] += 1
            continue
        fields = []
        first, last = item["first"], item["last"]
        if student.enrollment_date > first:
            student.enrollment_date = first
            fields.append("enrollment_date")
        if student.last_lesson_date is None or student.last_lesson_date < last:
            student.last_lesson_date = last
            fields.append("last_lesson_date")
        if student.contract_end_date is None:
            student.contract_end_date = last
            fields.append("contract_end_date")
        if fields:
            student.save(update_fields=fields+["updated_at"])
            counts["updated"] += 1
        else:
            counts["unchanged"] += 1
    return counts


class AlumniImportView(_AdminICloudView):
    def get(self, request):
        studio = studio_for_owner(request)
        if request.query_params.get("draft") == "1":
            draft = AlumniImportDraft.objects.filter(studio=studio, owner=request.user).first()
            return Response({"draft": draft_response(draft, studio),
                             "students": choices(studio)})
        try:
            username, password = _credentials(request.user)
            with _connect(username, password) as client:
                calendars = calendar_options(request.user, client)
        except Exception:
            return Response({"detail": "Apple-Kalender konnten nicht geladen werden."}, status=502)
        return Response({"calendars": calendars, "students": choices(studio)})

    def post(self, request):
        studio = studio_for_owner(request)
        if request.data.get("action") == "save_draft":
            serializer = DraftSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            draft = save_draft(studio, request.user, serializer.validated_data)
            if draft is None:
                return Response({"detail": "Ein neuerer Arbeitsstand ist bereits gespeichert. Bitte Seite neu öffnen, um ihn zu laden."}, status=409)
            return Response({"revision": draft.revision, "updated_at": draft.updated_at.isoformat()})
        if request.data.get("action") == "repair_dates":
            return Response(repair_imported_dates(studio))
        if request.data.get("action") == "import":
            serializer = ImportSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            student, already = import_one(studio, request.user, serializer.validated_data)
            return Response({"student_id": str(student.pk), "name": student.user.get_full_name(),
                             "already": already, "students": choices(studio)})
        if request.data.get("action") != "preview":
            raise ValidationError("Ungültige Aktion.")
        serializer = PreviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        args = serializer.validated_data
        if args["from_date"] > timezone.localdate():
            raise ValidationError("Startdatum liegt in der Zukunft.")
        try:
            username, password = _credentials(request.user)
            with _connect(username, password) as client:
                sync = str(_settings(request.user).get("icloud_calendar_url") or "").rstrip("/")
                allowed = {r["url"] for r in _discover(client) if r["url"].rstrip("/") != sync}
                target = _allowed_calendar_url(args["calendar"])
                if target not in allowed:
                    raise ValidationError("Bitte ursprünglichen Unterrichtskalender auswählen.")
                details = []
                _, stats = calendar_rows(client.calendar(url=target), list(pupils(studio)),
                                         from_date=args["from_date"], details=details, names_only=True)
        except ValidationError:
            raise
        except CommandError as exc:
            return Response({"detail": str(exc)}, status=422)
        except Exception:
            return Response({"detail": "Kalenderabfrage nicht vollständig möglich."}, status=502)
        source = source_key(target)
        index = saved_index(studio, source)
        rows = []
        for detail in details:
            r = detail["row"]
            slots = detail["slots"]
            if not slots:
                continue
            title = r["Kalendertitel"]
            existing = [index[source_slot(title, slot)] for slot in slots if source_slot(title, slot) in index]
            ids = {str(b.student_id) for b in existing}
            completed = len(existing) == len(slots) and len(ids) == 1
            partial = bool(existing) and not completed
            hint = r["Prüfhinweise"]
            first_date, last_date, count = r["Erster Termin"], r["Letzter Termin"], r["Unterrichtseinheiten laut Kalender"]
            # Offer remaining occurrences of a partially imported title if the
            # previous assignment is unambiguous. Never reassign reviewed slots.
            if partial and len(ids) == 1:
                slots = [slot for slot in slots if source_slot(title, slot) not in index]
                first_date = min(datetime.fromisoformat(slot[0]).astimezone(LOCAL_TZ).date().isoformat() for slot in slots)
                last_date = max(datetime.fromisoformat(slot[0]).astimezone(LOCAL_TZ).date().isoformat() for slot in slots)
                count = len(slots)
                hint = (hint + "; " if hint else "") + "Nur noch nicht übernommene Termine"
                partial = False
            token = signing.dumps({"owner": str(request.user.pk), "studio": str(studio.pk),
                                   "source": source, "title": title, "slots": slots},
                                  salt=SALT, compress=True)
            rows.append({"id": sha256((source+detail["key"]).encode()).hexdigest(),
                         "token": token, "title": title, "first_name": r["Vorname (korrigieren)"],
                         "last_name": r["Nachname (korrigieren)"], "first_date": first_date,
                         "last_date": last_date, "lesson_count": count,
                         "address": r["Letzte bekannte Anschrift"], "other_addresses": r["Weitere Anschriften"],
                         "instrument": r["Instrument (Hinweis)"][:100], "hint": hint,
                         "target": next(iter(ids)) if len(ids) == 1 else r["StudioSync-ID"],
                         "imported": completed, "partial": partial})
        return Response({"rows": rows, "students": choices(studio), "stats": dict(stats)})
