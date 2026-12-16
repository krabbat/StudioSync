"""Private contract preview, handwritten signing and archived PDF copies."""
from base64 import b64decode, b64encode
from binascii import Error as Base64Error
from hashlib import sha256
from io import BytesIO
import json
import logging
import uuid

from PIL import Image, ImageChops, UnidentifiedImageError
from django.core import signing
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.http import HttpResponse
from django.utils.http import content_disposition_header
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.billing.models import StudentBillingProfile
from apps.billing.invoice_pdf import lesson_subject
from apps.core.email_policy import is_placeholder_address
from apps.core.mail_outbound import _valid_email
from apps.core.models import Student, Studio, StudioContractTerms, TeachingContract, TeachingContractDocument
from apps.lessons.models import Lesson
from apps.students.contract_dates import today
from apps.students.travel_contract import travel_contract_data
from .contract_document_pdf import ContractLayoutOverflow, contract_pdf, withdrawal_pdf

LOG = logging.getLogger(__name__)
PDF_LIMIT = 3 * 1024 * 1024
SIGNATURE_LIMIT = 450_000
TEMPLATE_VERSION = "2026-12-14.4"
SALT = "studiosync.teaching-contract-document.v1"
PDF_FIELDS = {"contract": "contract_pdf", "withdrawal": "withdrawal_pdf", "terms": "terms_pdf"}
PDF_NAMES = {"contract": "Unterrichtsvertrag.pdf", "withdrawal": "Widerrufsbelehrung.pdf", "terms": "AGB.pdf"}


def require_owner(request, student):
    if request.user.role != "admin" or student.studio.owner_id != request.user.pk:
        raise PermissionDenied("Nur der Studioinhaber darf Vertragsdokumente verwalten.")


def is_student_reader(request, student):
    return request.user.role == "student" and request.user.pk == student.user_id


def student_document_visible(document):
    # The immutable signed snapshot identifies the contractual party.
    # A pupil cannot gain access to a guardian's archive by editing personal data.
    signer = document.snapshot.get("signer") or {}
    return signer.get("kind") == "student" and signer.get("key") == "student"


def student_document_list(student):
    terms = StudioContractTerms.objects.filter(studio_id=student.studio_id).defer("pdf").first()
    documents = TeachingContractDocument.objects.filter(student=student).defer(*PDF_FIELDS.values())
    return {
        "terms": terms_meta(terms),
        "documents": [
            {"id": str(doc.pk), "signed_at": doc.signed_at.isoformat(),
             "terms_version": doc.snapshot.get("terms_version", "")}
            for doc in documents if student_document_visible(doc)
        ],
    }


def digest(value):
    return sha256(value).hexdigest()


def clean(value):
    return str(value or "").strip()


def address(street, postal, city):
    street, postal, city = map(clean, (street, postal, city))
    return ", ".join((street, postal + " " + city)) if street and postal and city else ""


def email_or_blank(value):
    return clean(value) if value and not is_placeholder_address(value) else ""


def is_minor(student, day):
    if not student.birth_date:
        return None
    birth = student.birth_date
    return (day.year - birth.year - ((day.month, day.day) < (birth.month, birth.day))) < 18


def signer_choices(student):
    """Existing contact records are candidates, not proof of legal authority."""
    own_address = address(student.address_line1, student.postal_code, student.city)
    billing = getattr(student, "billing_profile", None)
    family = student.family
    choices = []
    age = is_minor(student, today())

    def add(key, kind, name, email="", phone="", candidate_address=""):
        name = clean(name)
        if not name or any(x["kind"] == kind and x["name"].casefold() == name.casefold() for x in choices):
            return
        email = _valid_email(email)
        if billing and clean(billing.recipient_name).casefold() == name.casefold():
            email = email or _valid_email(billing.recipient_email)
            candidate_address = address(billing.recipient_address_line1, billing.recipient_postal_code, billing.recipient_city) or candidate_address
        if family and clean(family.billing_recipient_name).casefold() == name.casefold():
            email = email or _valid_email(family.billing_email)
            candidate_address = address(family.address_line1, family.postal_code, family.city) or candidate_address
        choices.append({
            "key": key, "kind": kind, "name": name,
            "email": email_or_blank(email), "phone": clean(phone),
            "address": candidate_address or own_address,
        })

    if age is not True:
        add("student", "student", student.user.get_full_name(), _valid_email(student.contact_email) or student.user.email, student.user.phone)
    if age is not False:
        if family:
            family_address = address(family.address_line1, family.postal_code, family.city)
            for key, parent in (("primary", family.primary_parent), ("secondary", family.secondary_parent)):
                if parent:
                    add("family:" + key, "guardian", parent.get_full_name(), parent.email, parent.phone, family_address)
        main = " ".join(filter(None, (student.emergency_contact_first_name, student.emergency_contact_last_name))) or student.emergency_contact_name
        add("guardian:primary", "guardian", main, student.contact_email, student.emergency_contact_phone)
        for index, row in enumerate(student.additional_guardians or []):
            if isinstance(row, dict):
                add("guardian:" + str(index), "guardian", " ".join(filter(None, (row.get("first_name"), row.get("last_name")))), row.get("email"), row.get("phone"))
    return choices


def terms_meta(terms):
    return {"version": terms.version, "sha256": terms.sha256, "updated_at": terms.updated_at.isoformat()} if terms else None


def delivery_email(student, signer):
    """Use the current stored address for the same contractual party, never
    silently redirect confidential documents to another family member."""
    match = next((candidate for candidate in signer_choices(student)
                  if candidate["key"] == signer.get("key")
                  and candidate["kind"] == signer.get("kind")
                  and candidate["name"].casefold() == clean(signer.get("name")).casefold()), None)
    return _valid_email(match["email"]) if match else ""


def metadata(doc, student):
    return {
        "id": str(doc.pk), "signed_at": doc.signed_at.isoformat(),
        "signature_date": doc.snapshot["signature_date"],
        "adjustment_date": doc.snapshot["adjustment"],
        "mode": doc.snapshot["mode"], "signer": doc.snapshot["signer"]["name"],
        "email": delivery_email(student, doc.snapshot["signer"]), "terms_version": doc.snapshot["terms_version"],
        "digital": doc.snapshot["digital"],
    }


def document_list(student):
    terms = StudioContractTerms.objects.filter(studio_id=student.studio_id).defer("pdf").first()
    contract = TeachingContract.objects.filter(student=student).first()
    return {
        "terms": terms_meta(terms),
        "has_contract": bool(contract),
        "start": contract.contract_start_date.isoformat() if contract else None,
        "adjustment": contract.contract_adjustment_date.isoformat() if contract and contract.contract_adjustment_date else None,
        "today": today().isoformat(),
        "student_city": student.city,
        "signers": signer_choices(student),
        "documents": [metadata(doc, student) for doc in TeachingContractDocument.objects.filter(student=student).defer(*PDF_FIELDS.values())],
    }


def upload_terms(request, student):
    version = clean(request.data.get("version"))
    upload = request.FILES.get("pdf")
    if not version or len(version) > 120 or not upload or upload.size > PDF_LIMIT:
        raise ValidationError("Bitte die gültige AGB-Fassung und eine PDF-Datei (maximal 3 MB) auswählen.")
    raw = upload.read(PDF_LIMIT + 1)
    if len(raw) > PDF_LIMIT or not raw.startswith(b"%PDF-") or b"%%EOF" not in raw[-4096:]:
        raise ValidationError("Die AGB-Datei ist keine gültige PDF-Datei.")
    with transaction.atomic():
        Studio.objects.select_for_update().get(pk=student.studio_id)
        terms, _ = StudioContractTerms.objects.update_or_create(
            studio_id=student.studio_id, defaults={"version": version, "pdf": raw, "sha256": digest(raw)}
        )
    return Response(terms_meta(terms))


def download_pdf(raw, kind):
    response = HttpResponse(bytes(raw), content_type="application/pdf")
    response["Content-Disposition"] = content_disposition_header(as_attachment=True, filename=PDF_NAMES[kind])
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def schedule_description(student):
    # The current contract model has no permanent weekday/time field. Do not
    # infer a legally binding recurring slot from one rescheduled appointment.
    from django.utils import timezone
    from django.db.models import Q
    from zoneinfo import ZoneInfo
    next_lesson = Lesson.objects.filter(
        Q(student=student) | Q(participants__student=student),
        studio_id=student.studio_id, status="scheduled", scheduled_start__gte=timezone.now(),
        lesson_type__in=("private", "group"),
    ).order_by("scheduled_start").first()
    if not next_lesson:
        return "Regelmäßiger Termin nach individueller Vereinbarung.", "Gemäß individueller Vereinbarung"
    local = next_lesson.scheduled_start.astimezone(ZoneInfo("Europe/Berlin"))
    form = "Gruppenunterricht" if next_lesson.lesson_type == "group" else "Einzelunterricht"
    return ("Regelmäßiger Termin nach individueller Vereinbarung. Nächster gespeicherter Termin (zur Information): " + local.strftime("%d.%m.%Y, %H:%M Uhr"), form + " (laut hinterlegtem Termin)")


def build_snapshot(student, contract, terms, actor, inputs, document_id):
    if not contract:
        raise ValidationError("Bitte zuerst die bestehenden Vertragsdaten vollständig speichern.")
    if not terms:
        raise ValidationError("Bitte einmalig die aktuelle AGB-PDF für das Studio hinterlegen.")
    day = today()
    mode = inputs.get("mode")
    if mode not in ("new", "documentation", "amendment"):
        raise ValidationError("Bitte die Art des Vertragsabschlusses auswählen.")
    if mode == "amendment" and not contract.contract_adjustment_date:
        raise ValidationError("Bitte das Vertragsanpassungsdatum in den Vertragsdaten speichern.")
    place = clean(inputs.get("place"))
    if not place or len(place) > 100:
        raise ValidationError("Bitte den Ort der Unterzeichnung eintragen.")
    if inputs.get("authority") is not True:
        raise ValidationError("Bitte Vertragspartner, Vertretungsberechtigung und Anschrift bestätigen.")
    if not isinstance(inputs.get("digital"), bool) or not isinstance(inputs.get("early_start"), bool):
        raise ValidationError("Bitte die Erklärungen zur Ausfertigung und zum Unterrichtsbeginn bestätigen.")
    early_start = inputs["early_start"]
    if mode == "documentation" and early_start:
        raise ValidationError("Bei bloßer Dokumentation keine neue Erklärung zum vorzeitigen Beginn.")
    signer = next((row for row in signer_choices(student) if row["key"] == inputs.get("signer")), None)
    if not signer:
        raise ValidationError("Bitte einen gespeicherten, vertretungsberechtigten Vertragspartner auswählen.")
    studio = student.studio
    settings = studio.settings if isinstance(studio.settings, dict) else {}
    provider_name = clean(settings.get("billing_sender_name") or studio.owner.get_full_name())
    provider_address = address(settings.get("billing_sender_street") or studio.address_line1,
                               settings.get("billing_sender_postal_code") or studio.postal_code,
                               settings.get("billing_sender_city") or studio.city)
    provider_email = email_or_blank(settings.get("billing_sender_email") or studio.email)
    provider_phone = clean(studio.phone or studio.owner.phone)
    student_address = address(student.address_line1, student.postal_code, student.city)
    if not all((provider_name, provider_address, provider_email, provider_phone)):
        raise ValidationError("Bitte Name, Geschäftsanschrift, Telefon und E-Mail in den Studio-/Rechnungsdaten vervollständigen.")
    if not all((student.user.get_full_name().strip(), student_address, signer["address"])):
        raise ValidationError("Bitte Namen und Anschrift des Schülers bzw. Vertragspartners vervollständigen.")
    billing = getattr(student, "billing_profile", None)
    family = student.family
    payment_source = family if family and not family.individual_billing and not family.archived_at else billing
    payment = (payment_source or StudentBillingProfile(student=student)).get_payment_method_display()
    travel = travel_contract_data(contract, student)
    from decimal import Decimal
    monthly = contract.monthly_amount
    total = monthly + Decimal(travel["monthly_amount"])
    schedule, lesson_form = schedule_description(student)
    subject = lesson_subject(student)
    if student.instruments:
        subject = ", ".join(dict.fromkeys([subject] + [clean(x) for x in student.instruments if isinstance(x, str) and clean(x) and clean(x) != student.instrument]))
    website = clean(studio.website)
    return {
        "template_version": TEMPLATE_VERSION, "document_id": str(document_id),
        "student_id": str(student.pk), "actor_id": str(actor.pk),
        "studio_name": studio.name, "provider_name": provider_name,
        "provider_address": provider_address, "provider_email": provider_email, "provider_phone": provider_phone,
        "provider_street": clean(settings.get("billing_sender_street") or studio.address_line1),
        "provider_postal_code": clean(settings.get("billing_sender_postal_code") or studio.postal_code),
        "provider_city": clean(settings.get("billing_sender_city") or studio.city),
        "teacher_name": provider_name,
        "student_name": student.user.get_full_name(), "student_address": student_address,
        "birth_date": student.birth_date.isoformat() if student.birth_date else "",
        "signer": signer, "subject": subject, "minutes": contract.lesson_minutes,
        "schedule": schedule, "lesson_form": lesson_form, "start": contract.contract_start_date.isoformat(),
        "adjustment": contract.contract_adjustment_date.isoformat() if contract.contract_adjustment_date else None,
        "end": student.contract_end_date.isoformat() if student.contract_end_date else None,
        "monthly": str(monthly), "travel_monthly": travel["monthly_amount"],
        "travel_enabled": contract.travel_enabled, "travel_rate": str(contract.travel_rate),
        "travel_km": str(contract.travel_distance_km), "total": str(total), "payment": payment,
        "special": contract.special_agreements, "website": website,
        "agb_url": website.rstrip("/") + "/agb" if website else "",
        "terms_version": terms.version, "terms_sha256": terms.sha256,
        "mode": mode, "signature_date": day.isoformat(), "place": place,
        "early_start": early_start, "digital": inputs["digital"],
    }


def fingerprint(snapshot):
    return digest(json.dumps(snapshot, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def encode_pdf(raw):
    return b64encode(raw).decode("ascii")


def validate_signature(value):
    if not isinstance(value, str) or not value.startswith("data:image/png;base64,") or len(value) > SIGNATURE_LIMIT * 2:
        raise ValidationError("Bitte beide Unterschriften mit dem Stift erfassen.")
    try:
        raw = b64decode(value.split(",", 1)[1], validate=True)
        if len(raw) > SIGNATURE_LIMIT:
            raise ValueError("size")
        with Image.open(BytesIO(raw)) as im:
            if im.format != "PNG" or not (50 <= im.width <= 1600 and 30 <= im.height <= 600):
                raise ValueError("dimensions")
            im.load()
            rgba = im.convert("RGBA")
            white = Image.new("RGB", rgba.size, "white")
            white.paste(rgba, mask=rgba.getchannel("A"))
            diff = ImageChops.difference(white, Image.new("RGB", white.size, "white"))
            bbox = diff.getbbox()
            if not bbox or bbox[2] - bbox[0] < 12 or bbox[3] - bbox[1] < 6:
                raise ValueError("empty")
            # Re-encode to discard any supplied metadata or ancillary payload.
            out = BytesIO()
            rgba.save(out, format="PNG")
            return out.getvalue()
    except (ValueError, Base64Error, OSError, UnidentifiedImageError, Image.DecompressionBombError):
        raise ValidationError("Eine Unterschrift fehlt oder ist ungültig.")


def preview(request, student):
    contract = TeachingContract.objects.filter(student=student).first()
    terms = StudioContractTerms.objects.filter(studio_id=student.studio_id).defer("pdf").first()
    document_id = uuid.uuid4()
    snapshot = build_snapshot(student, contract, terms, request.user, request.data, document_id)
    token = signing.dumps({"id": str(document_id), "hash": fingerprint(snapshot), "student": str(student.pk), "actor": str(request.user.pk)}, salt=SALT)
    try:
        pdf, boxes = contract_pdf(snapshot, include_boxes=True)
    except ContractLayoutOverflow:
        raise ValidationError({"code": "contract_layout_too_long"})
    return Response({
        "token": token, "contract_pdf": encode_pdf(pdf),
        "withdrawal_pdf": encode_pdf(withdrawal_pdf(snapshot)),
        "signature_boxes": boxes,
        "terms_version": snapshot["terms_version"], "terms_sha256": snapshot["terms_sha256"],
        "signer": snapshot["signer"], "signature_date": snapshot["signature_date"],
    })


def finalize(request, student):
    if request.data.get("received") is not True:
        raise ValidationError("Bitte die vorab erfolgte Bereitstellung der Vertragsunterlagen bestätigen.")
    try:
        token = signing.loads(request.data.get("token", ""), salt=SALT, max_age=3600)
        if token["student"] != str(student.pk) or token["actor"] != str(request.user.pk):
            raise signing.BadSignature()
        document_id = uuid.UUID(token["id"])
    except (signing.BadSignature, ValueError, TypeError, KeyError):
        raise ValidationError("Die Vorschau ist abgelaufen. Bitte den Vertrag neu anzeigen.")
    with transaction.atomic():
        Studio.objects.select_for_update().get(pk=student.studio_id)
        student = Student.objects.select_for_update().select_related("user", "studio", "studio__owner").get(pk=student.pk)
        previous = TeachingContractDocument.objects.filter(pk=document_id, student=student, created_by=request.user).defer(*PDF_FIELDS.values()).first()
        if previous:
            return Response(metadata(previous, student))
        contract = TeachingContract.objects.select_for_update().filter(student=student).first()
        terms = StudioContractTerms.objects.select_for_update().filter(studio_id=student.studio_id).first()
        snapshot = build_snapshot(student, contract, terms, request.user, request.data, document_id)
        if fingerprint(snapshot) != token["hash"]:
            return Response({"detail": "Vertragsdaten oder AGB wurden geändert. Bitte eine neue Vorschau erstellen."}, status=409)
        signatures = {role: validate_signature(request.data.get(role)) for role in ("customer", "teacher")}
        try:
            signed = contract_pdf(snapshot, signatures)
        except ContractLayoutOverflow:
            raise ValidationError({"code": "contract_layout_too_long"})
        withdrawal = withdrawal_pdf(snapshot)
        agb = bytes(terms.pdf)
        if digest(agb) != terms.sha256:
            raise ValidationError("Die AGB-Datei konnte nicht verifiziert werden. Bitte erneut hinterlegen.")
        doc = TeachingContractDocument.objects.create(
            pk=document_id, student=student, created_by=request.user, snapshot=snapshot,
            contract_pdf=signed, withdrawal_pdf=withdrawal, terms_pdf=agb,
            contract_sha256=digest(signed), withdrawal_sha256=digest(withdrawal), terms_sha256=digest(agb),
        )
        return Response(metadata(doc, student), status=201)


def send_document(request, student, document):
    from apps.core.mail_outbound import MailSendError, send_student_mail
    from apps.core.views.mail import _mailbox_config
    from apps.core.views.mail_outbound import _saved_smtp_settings
    from apps.core.mail_cache import invalidate_sent_folder
    email = delivery_email(student, document.snapshot["signer"])
    # The visible recipient must still agree with the stored address when the
    # button is pressed. A stale page or arbitrary address cannot redirect PDFs.
    if not email:
        raise ValidationError({"code": "contract_mail_no_recipient"})
    if _valid_email(clean(request.data.get("email"))) != email:
        return Response({"code": "contract_mail_recipient_changed"}, status=409)
    locale = request.data.get("locale", "de")
    if locale not in ("de", "en"):
        raise ValidationError({"code": "contract_mail_invalid_locale"})
    recipient_name = clean(document.snapshot["signer"]["name"])
    subject, body = {
        "de": (
            "Vertragsunterlagen für den Musikunterricht",
            f"Guten Tag {recipient_name},\n\n"
            "anbei erhalten Sie die vollständigen Vertragsunterlagen für den Musikunterricht:\n\n"
            "• den unterzeichneten Unterrichtsvertrag\n"
            "• die Widerrufsbelehrung einschließlich Muster-Widerrufsformular\n"
            "• die vereinbarten Allgemeinen Geschäftsbedingungen (AGB)\n\n"
            "Bitte bewahren Sie die Unterlagen auf. Bei Fragen können Sie sich gerne an mich wenden.\n\n"
            "Mit musikalischen Grüßen",
        ),
        "en": (
            "Contract documents for music lessons",
            f"Hello {recipient_name},\n\n"
            "Please find attached the complete contract documents for your music lessons:\n\n"
            "• the signed tuition contract\n"
            "• the withdrawal information including the model withdrawal form\n"
            "• the agreed terms and conditions\n\n"
            "Please keep these documents for your records. If you have any questions, feel free to contact me.\n\n"
            "Kind regards",
        ),
    }[locale]
    files = [SimpleUploadedFile(PDF_NAMES[k], bytes(getattr(document, f)), content_type="application/pdf") for k, f in PDF_FIELDS.items()]
    try:
        result = send_student_mail(
            studio=student.studio, config={**_mailbox_config(request), **_saved_smtp_settings(request)},
            student_ids=[], manual_recipient=email,
            subject=subject, body=body,
            uploads=files,
        )
    except MailSendError as exc:
        raise ValidationError(str(exc))
    if result["sent"] != 1:
        return Response({"detail": "E-Mail konnte nicht zugestellt werden."}, status=502)
    try:
        invalidate_sent_folder(student.studio, request.user, _mailbox_config(request))
    except Exception:
        LOG.warning("Contract mail sent; sent-folder cache could not be invalidated")
    return Response({"sent": True, "copies_failed": result.get("copies_failed", 0)})
