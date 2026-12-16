from datetime import date
from decimal import Decimal
from io import BytesIO

import pytest
from PIL import Image, ImageDraw
from reportlab.pdfgen.canvas import Canvas
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.core.models import TeachingContract, TeachingContractDocument
from apps.students.contract_documents import encode_pdf
from apps.students.contract_document_pdf import signature_boxes, signature_rectangles, contract_pdf


def terms_pdf(text):
    stream = BytesIO()
    canvas = Canvas(stream)
    canvas.drawString(40, 750, text)
    canvas.save()
    return stream.getvalue()


def signature():
    img = Image.new("RGBA", (900, 166))
    draw = ImageDraw.Draw(img)
    draw.line([(10, 100), (90, 30), (150, 100), (240, 40)], fill="black", width=5)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + encode_pdf(buf.getvalue())


@pytest.fixture
def written_contract(authenticated_client, admin_user, student, studio):
    studio.address_line1 = "Testweg 1"
    studio.postal_code = "15738"
    studio.city = "Zeuthen"
    studio.phone = "030123456"
    studio.email = "studio@example.org"
    studio.save()
    student.address_line1 = "Teststraße 2"
    student.postal_code = "15738"
    student.city = "Zeuthen"
    student.birth_date = date(1980, 1, 1)
    student.save()
    contract = TeachingContract.objects.create(
        student=student, contract_start_date=date(2020, 1, 1),
        contract_adjustment_date=date(2026, 12, 14),
        contract_year_start=date(2026, 1, 1), lesson_minutes=45,
        monthly_amount=Decimal("135"),
    )
    root = f"/api/students/{student.pk}/"
    url = root + "contract-documents/"
    terms = terms_pdf("Approved AGB V1")
    upload = authenticated_client.put(root + "contract-terms/", {
        "version": "V1", "pdf": SimpleUploadedFile("AGB.pdf", terms, content_type="application/pdf")
    }, format="multipart")
    assert upload.status_code == 200, upload.data
    payload = {"mode": "amendment", "signer": "student", "place": "Zeuthen",
               "authority": True, "early_start": False, "digital": True}
    return student, contract, root, url, terms, payload


@pytest.mark.django_db
def test_existing_contract_can_be_signed_without_changing_original_start(authenticated_client, written_contract):
    student, contract, root, url, terms, payload = written_contract
    preview = authenticated_client.post(url, {**payload, "action": "preview"}, format="json")
    assert preview.status_code == 200, preview.data
    assert preview.data["signature_boxes"]["teacher"]["top"] == preview.data["signature_boxes"]["customer"]["top"]
    signed_payload = {**payload, "action": "sign", "received": True, "token": preview.data["token"],
                      "teacher": signature(), "customer": signature()}
    result = authenticated_client.post(url, signed_payload, format="json")
    assert result.status_code == 201, result.data
    doc = TeachingContractDocument.objects.get(student=student)
    assert doc.snapshot["start"] == "2020-01-01"
    assert doc.snapshot["adjustment"] == "2026-12-14"
    assert bytes(doc.contract_pdf).startswith(b"%PDF-")
    import re
    assert len(re.findall(rb"/Type\s*/Page\b", bytes(doc.contract_pdf))) == 2
    _, boxes = contract_pdf(doc.snapshot, include_boxes=True)
    assert preview.data["signature_boxes"] == boxes
    assert bytes(doc.withdrawal_pdf).startswith(b"%PDF-")
    assert bytes(doc.terms_pdf) == terms
    contract.refresh_from_db()
    assert contract.contract_start_date == date(2020, 1, 1)
    again = authenticated_client.post(url, signed_payload, format="json")
    assert again.status_code == 200
    assert TeachingContractDocument.objects.filter(student=student).count() == 1
    response = authenticated_client.get(url + str(doc.pk) + "/contract/")
    assert response.status_code == 200
    assert response["Cache-Control"] == "private, no-store"
    assert response.content == bytes(doc.contract_pdf)
    # Replacing current AGB cannot change archived copies.
    result = authenticated_client.put(root + "contract-terms/", {
        "version": "V2", "pdf": SimpleUploadedFile("AGB.pdf", terms_pdf("V2"), content_type="application/pdf")
    }, format="multipart")
    assert result.status_code == 200
    doc.refresh_from_db()
    assert bytes(doc.terms_pdf) == terms
    # Only the pupil's own signed archive is readable; management remains admin-only.
    client = APIClient()
    client.force_authenticate(user=student.user)
    listing = client.get(url)
    assert listing.status_code == 200
    assert "signers" not in listing.data
    assert [row["id"] for row in listing.data["documents"]] == [str(doc.pk)]
    assert client.get(url + str(doc.pk) + "/contract/").content == bytes(doc.contract_pdf)
    assert client.get(url + str(doc.pk) + "/terms/").content == terms
    assert client.get(root + "contract-terms/").status_code == 200
    assert client.post(url, {"action": "preview"}, format="json").status_code == 403
    assert client.post(url + str(doc.pk) + "/send/", {}, format="json").status_code == 403
    doc.snapshot["signer"]["kind"] = "guardian"
    doc.snapshot["signer"]["key"] = "guardian:primary"
    doc.save(update_fields=["snapshot"])
    assert client.get(url).data["documents"] == []
    assert client.get(url + str(doc.pk) + "/contract/").status_code == 403


@pytest.mark.django_db
def test_changed_terms_require_new_preview_and_missing_signatures_are_rejected(authenticated_client, written_contract):
    student, contract, root, url, terms, payload = written_contract
    preview = authenticated_client.post(url, {**payload, "action": "preview"}, format="json")
    assert preview.status_code == 200, preview.data
    data = {**payload, "action": "sign", "received": True, "token": preview.data["token"]}
    assert authenticated_client.post(url, data, format="json").status_code == 400
    contract.monthly_amount = Decimal("140")
    contract.save(update_fields=["monthly_amount"])
    result = authenticated_client.post(url, {**data, "teacher": signature(), "customer": signature()}, format="json")
    assert result.status_code == 409
    assert not TeachingContractDocument.objects.filter(student=student).exists()


@pytest.mark.django_db
def test_minor_must_use_existing_guardian(authenticated_client, written_contract):
    student, contract, root, url, terms, payload = written_contract
    student.birth_date = date.today()
    student.emergency_contact_first_name = "Anna"
    student.emergency_contact_last_name = "Test"
    student.save()
    options = authenticated_client.get(url).data["signers"]
    assert options and all(x["kind"] == "guardian" for x in options)
    result = authenticated_client.post(url, {**payload, "action": "preview"}, format="json")
    assert result.status_code == 400
    result = authenticated_client.post(url, {**payload, "action": "preview", "signer": options[0]["key"]}, format="json")
    assert result.status_code == 200, result.data


@pytest.mark.django_db
def test_contract_letterhead_uses_invoice_sender_settings(authenticated_client, written_contract):
    student, contract, root, url, terms, payload = written_contract
    studio = student.studio
    studio.settings = {**(studio.settings or {}), "billing_sender_name": "Absender Test",
                       "billing_sender_street": "Briefkopfweg 5", "billing_sender_postal_code": "12345",
                       "billing_sender_city": "Berlin"}
    studio.save(update_fields=["settings"])
    preview = authenticated_client.post(url, {**payload, "action": "preview"}, format="json")
    assert preview.status_code == 200, preview.data
    result = authenticated_client.post(url, {**payload, "action": "sign", "received": True,
        "token": preview.data["token"], "teacher": signature(), "customer": signature()}, format="json")
    assert result.status_code == 201, result.data
    doc = TeachingContractDocument.objects.get(student=student)
    assert doc.snapshot["provider_name"] == "Absender Test"
    assert doc.snapshot["provider_street"] == "Briefkopfweg 5"
    assert doc.snapshot["provider_postal_code"] == "12345"
    assert doc.snapshot["provider_city"] == "Berlin"


def test_signature_boxes_are_side_by_side_and_fit_signature_validation():
    boxes = signature_boxes(signature_rectangles(130))
    teacher, customer = boxes["teacher"], boxes["customer"]
    assert teacher["top"] == customer["top"]
    assert teacher["left"] + teacher["width"] < customer["left"]
    assert customer["left"] + customer["width"] < 100
    for box in boxes.values():
        height = round(1000 * box["height"] / box["width"] * (841.89 / 595.28))
        assert 30 <= height <= 600



@pytest.mark.django_db
def test_contract_two_pages_with_full_signature_block(authenticated_client, written_contract):
    import base64
    import re
    student, contract, root, url, terms, payload = written_contract
    for mode in ("new", "documentation", "amendment"):
        preview = authenticated_client.post(url, {
            **payload, "mode": mode, "action": "preview", "early_start": mode != "documentation",
        }, format="json")
        assert preview.status_code == 200, preview.data
        pdf = base64.b64decode(preview.data["contract_pdf"])
        assert len(re.findall(rb"/Type\s*/Page\b", pdf)) == 2
        for box in preview.data["signature_boxes"].values():
            # The signatures are on page two, above the footer.
            assert 0 < box["top"] < 100
            assert box["top"] + box["height"] < 93


@pytest.mark.django_db
def test_contract_mail_uses_current_recipient_and_archived_pdfs_in_sent(
    authenticated_client, written_contract, admin_user,
):
    from email import policy
    from email.parser import BytesParser
    from unittest.mock import MagicMock, patch

    student, contract, root, url, terms, payload = written_contract
    student.contact_email = "contract-recipient@example.org"
    student.save(update_fields=["contact_email"])
    preview = authenticated_client.post(url, {**payload, "action": "preview"}, format="json")
    assert preview.status_code == 200, preview.data
    signed = authenticated_client.post(url, {
        **payload, "action": "sign", "received": True, "token": preview.data["token"],
        "teacher": signature(), "customer": signature(),
    }, format="json")
    assert signed.status_code == 201, signed.data
    assert signed.data["email"] == student.contact_email
    doc = TeachingContractDocument.objects.get(pk=signed.data["id"])
    endpoint = url + str(doc.pk) + "/send/"
    # A replaced studio AGB must never replace the signed archive attachment.
    authenticated_client.put(root + "contract-terms/", {
        "version": "V2", "pdf": SimpleUploadedFile("AGB.pdf", terms_pdf("New AGB"), content_type="application/pdf"),
    }, format="multipart")
    admin_user.preferences = {"technical": {
        "smtp_host": "smtp.example.org", "smtp_port": "465",
        "smtp_username": "studio@example.org", "smtp_password": "test",
        "smtp_from_email": "studio@example.org", "imap_host": "imap.example.org",
        "imap_port": "993", "imap_security": "ssl",
        "imap_username": "studio@example.org", "imap_password": "test",
    }}
    admin_user.save(update_fields=["preferences"])
    connection = MagicMock()
    connection.send_messages.return_value = 1
    imap = MagicMock()
    imap.append.return_value = ("OK", [])
    with (
        patch("apps.core.mail_outbound.assert_public_host"),
        patch("apps.core.mail_outbound.get_connection", return_value=connection),
        patch("apps.core.mail_outbound._open_sent_folder", return_value=(imap, b'"Sent"')),
        patch("apps.core.mail_cache.invalidate_sent_folder") as invalidate,
    ):
        unauthorized = APIClient()
        unauthorized.force_authenticate(user=student.user)
        assert unauthorized.post(endpoint, {"email": student.contact_email}, format="json").status_code == 403
        rejected = authenticated_client.post(endpoint, {"email": "other@example.org"}, format="json")
        assert rejected.status_code == 409
        connection.send_messages.assert_not_called()
        response = authenticated_client.post(endpoint, {"email": student.contact_email, "locale": "de"}, format="json")
        assert response.status_code == 200, response.data
        assert response.data == {"sent": True, "copies_failed": 0}
        message = connection.send_messages.call_args.args[0][0]
        assert message.to == [student.contact_email]
        assert message.subject == "Vertragsunterlagen für den Musikunterricht"
        assert message.body.startswith(f"Guten Tag {doc.snapshot['signer']['name']},\n\n")
        expected = {
            "Unterrichtsvertrag.pdf": bytes(doc.contract_pdf),
            "Widerrufsbelehrung.pdf": bytes(doc.withdrawal_pdf),
            "AGB.pdf": terms,
        }
        assert {attachment[0]: attachment[1] for attachment in message.attachments} == expected
        imap.append.assert_called_once()
        saved = BytesParser(policy=policy.default).parsebytes(imap.append.call_args.args[3])
        assert saved["Message-ID"] == message.extra_headers["Message-ID"]
        assert {part.get_filename(): part.get_payload(decode=True) for part in saved.iter_attachments()} == expected
        invalidate.assert_called_once()

        student.contact_email = "updated@example.org"
        student.save(update_fields=["contact_email"])
        stale = authenticated_client.post(endpoint, {"email": "contract-recipient@example.org"}, format="json")
        assert stale.status_code == 409
        assert connection.send_messages.call_count == 1
        assert authenticated_client.get(url).data["documents"][0]["email"] == "updated@example.org"

        imap.append.return_value = ("NO", [])
        failed_copy = authenticated_client.post(endpoint, {"email": "updated@example.org", "locale": "en"}, format="json")
        assert failed_copy.status_code == 200
        assert failed_copy.data == {"sent": True, "copies_failed": 1}
        assert connection.send_messages.call_count == 2
        english = connection.send_messages.call_args.args[0][0]
        assert english.subject == "Contract documents for music lessons"
        assert english.body.startswith(f"Hello {doc.snapshot['signer']['name']},\n\n")
