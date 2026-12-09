"""Manual MUSart invoice dispatch with real SMTP acknowledgement and PDF attachment."""

from __future__ import annotations

from email.utils import formataddr, make_msgid

from django.core.mail import EmailMultiAlternatives, get_connection
from apps.core.email_policy import is_placeholder_address
from django.db import transaction
from django.utils import timezone

from apps.core.security import assert_public_host
from apps.core.mail_outbound import _open_sent_folder, _save_sent_copy, _smtp_utf8_bytes
from apps.core.international_email import validate_international_email
from apps.core.mail_cache import invalidate_sent_folder
import logging

LOG = logging.getLogger(__name__)

from .invoice_pdf import invoice_snapshot, missing_billing_fields, render_invoice_pdf
from .models import Invoice


class InvoiceDeliveryError(Exception):
    """Safe, human-readable reason why an invoice was not sent."""


def smtp_settings_for_studio(studio):
    """Never use student email or the first arbitrary admin's mail account."""
    owner = studio.owner
    prefs = owner.preferences if isinstance(owner.preferences, dict) else {}
    tech = prefs.get("technical", {})
    if not isinstance(tech, dict):
        tech = {}
    needed = ["smtp_host", "smtp_port", "smtp_username", "smtp_password", "smtp_from_email"]
    if any(not tech.get(key) for key in needed):
        raise InvoiceDeliveryError(
            "SMTP ist nicht vollständig eingerichtet (Einstellungen → Technik)."
        )
    try:
        port = int(tech["smtp_port"])
        assert_public_host(str(tech["smtp_host"]), port)
    except (ValueError, TypeError) as exc:
        raise InvoiceDeliveryError("Der eingestellte SMTP-Server ist nicht zulässig oder nicht erreichbar.") from exc

    if port not in (465, 587):
        raise InvoiceDeliveryError("Für den Rechnungsversand bitte Port 465 oder 587 verwenden.")
    return {
        "host": tech["smtp_host"],
        "port": port,
        "username": tech["smtp_username"],
        "password": tech["smtp_password"],
        "use_tls": port == 587,
        "use_ssl": port == 465,
        "timeout": 15,
    }, tech["smtp_from_email"], studio.name


def send_invoice(invoice_id, *, resend=False):
    """Send another email only if explicitly requested for an issued invoice.

    Resending preserves the archived PDF, original addressee and first send date.
    """
    with transaction.atomic():
        invoice = (
            Invoice.objects.select_for_update()
            # The student FK is nullable: joining it here creates an OUTER JOIN
            # that PostgreSQL refuses to lock with SELECT FOR UPDATE.
            # Student and user are loaded lazily when building the snapshot.
            .select_related("studio__owner")
            .get(pk=invoice_id)
        )
        if invoice.sent_at and not resend:
            return False
        already_sent = bool(invoice.sent_at)
        if invoice.status == "cancelled":
            raise InvoiceDeliveryError("Eine stornierte Rechnung kann nicht versendet werden.")

        snapshot = dict(invoice.document_snapshot or invoice_snapshot(invoice))
        block = getattr(invoice, "block_bill", None)
        test_only = invoice.monthly_test or bool(block and block.test_only)
        if test_only:
            snapshot["test_only"] = True
            if snapshot.get("recipient_email", "").strip().rsplit("@", 1)[-1].casefold() != "musart.de":
                raise InvoiceDeliveryError("Testversand ist ausschließlich an @musart.de erlaubt.")

        if not already_sent:
            snapshot.update(already_paid=str(invoice.amount_paid), balance_due=str(max(invoice.balance_due, 0)))
        missing = missing_billing_fields(invoice, snapshot)
        if missing:
            raise InvoiceDeliveryError("Rechnungsversand nicht möglich. Es fehlen: " + ", ".join(missing))
        connection_args, sender_email, sender_name = smtp_settings_for_studio(invoice.studio)
        pdf = bytes(invoice.pdf_document) if invoice.pdf_document else render_invoice_pdf(snapshot)

        from django.core.exceptions import ValidationError
        try:
            recipient_email = validate_international_email(snapshot["recipient_email"])
            if is_placeholder_address(snapshot["recipient_email"]):
                raise ValidationError("invalid recipient")
            sender_email = validate_international_email(sender_email)
            reply_to = snapshot.get('sender_email') or ''
            if reply_to and reply_to != sender_email:
                reply_to = validate_international_email(reply_to)
            else:
                reply_to = ''
        except ValidationError as exc:
            raise InvoiceDeliveryError("Die Rechnungs- oder Absender-E-Mail ist ungültig.") from exc

        paid = float(snapshot["balance_due"]) <= 0
        subject = f"MUSart – Rechnung {invoice.invoice_number}"
        if test_only:
            subject = "[TEST] " + subject
        intro = (
            "Der Rechnungsbetrag wurde bereits beglichen."
            if paid else
            f"Bitte beachten Sie die Fälligkeit am {snapshot['due_date']}."
        )
        if snapshot.get("travel_credit"):
            intro = "Die Abrechnung weist ein Fahrtkostenguthaben aus. Es ist keine Zahlung erforderlich."
        elif snapshot.get("travel_no_payment"):
            intro = "Der Fahrtkostenausgleich ist ohne Zahlungsaufforderung."
        if test_only:
            intro = "Dies ist eine Testrechnung. Bitte nicht bezahlen."
        body = (
            f"Guten Tag {snapshot['recipient_name']},\n\n"
            f"anbei erhalten Sie Ihre MUSart-Rechnung {invoice.invoice_number} als PDF.\n"
            f"{intro}\n\n"
            f"Mit freundlichen Grüßen\n{snapshot.get('sender_name') or sender_name}\n"
        )
        raw_message = None
        try:
            needs_utf8 = any(not address.rsplit("@", 1)[0].isascii()
                             for address in (recipient_email, sender_email, reply_to) if address)
            if needs_utf8:
                # Use the same RFC 6532 message construction as ordinary
                # StudioSync mail. Django's SMTP backend alone cannot send
                # internationalized local parts correctly.
                def envelope(address):
                    local, domain = address.rsplit("@", 1)
                    return local + "@" + domain.encode("idna").decode("ascii")
                sender = envelope(sender_email)
                recipient = envelope(recipient_email)
                raw_message = _smtp_utf8_bytes(
                    sender=sender, recipient=recipient, studio_name=sender_name,
                    subject=subject, plain=body, html=None,
                    attachments=[(f"MUSart-Rechnung-{invoice.invoice_number}.pdf", pdf, "application/pdf")],
                    message_id=make_msgid(), reply_to=envelope(reply_to) if reply_to else None,
                )
                connection = get_connection(
                    backend="django.core.mail.backends.smtp.EmailBackend", **connection_args)
                email = None
                try:
                    connection.open()
                    smtp = connection.connection
                    if smtp is None or not smtp.has_extn("smtputf8"):
                        raise InvoiceDeliveryError("SMTPUTF8 wird vom Mailserver nicht unterstützt.")
                    refused = smtp.sendmail(sender, [recipient], raw_message,
                        mail_options=("SMTPUTF8", "BODY=8BITMIME"))
                    if refused:
                        raise InvoiceDeliveryError("Der SMTP-Server hat den Versand nicht bestätigt.")
                finally:
                    try:
                        connection.close()
                    except Exception:
                        LOG.warning("Closing invoice SMTP connection failed")
            else:
                email = EmailMultiAlternatives(
                    subject=subject,
                    body=body,
                    from_email=formataddr((sender_name, sender_email)),
                    to=[snapshot["recipient_email"]],
                    reply_to=(
                        [snapshot["sender_email"]]
                        if snapshot.get("sender_email")
                        and snapshot["sender_email"] != sender_email
                        else []
                    ),
                    connection=get_connection(
                        backend="django.core.mail.backends.smtp.EmailBackend",
                        **connection_args,
                    ),
                )
                email.attach(
                    f"MUSart-Rechnung-{invoice.invoice_number}.pdf",
                    pdf,
                    "application/pdf",
                )
                if email.send(fail_silently=False) != 1:
                    raise InvoiceDeliveryError("Der SMTP-Server hat den Versand nicht bestätigt.")
        except InvoiceDeliveryError:
            raise
        except Exception as exc:
            # Do not expose SMTP details or credentials in API responses.
            import logging
            logging.getLogger(__name__).exception(
                "Invoice email failed for invoice %s", invoice.id
            )
            raise InvoiceDeliveryError("SMTP-Versand fehlgeschlagen. Die E-Mail wurde nicht bestätigt.") from exc

        # Show native invoice emails in the same IMAP Sent folder as the
        # StudioSync mailclient. Any IMAP-copy error must not be interpreted as
        # SMTP failure: the invoice was already delivered.
        technical = (invoice.studio.owner.preferences or {}).get("technical", {})
        if isinstance(technical, dict) and all(technical.get(key) for key in (
            "imap_host", "imap_username", "imap_password",
        )):
            sent_client = None
            try:
                sent_client, sent_folder = _open_sent_folder(technical)
                if raw_message is not None:
                    _save_sent_copy(sent_client, sent_folder, email, raw_message)
                else:
                    _save_sent_copy(sent_client, sent_folder, email)
                invalidate_sent_folder(invoice.studio, invoice.studio.owner, technical)
            except Exception as exc:
                LOG.warning("Invoice accepted by SMTP, but IMAP Sent copy failed (%s)",
                            type(exc).__name__)
            finally:
                if sent_client is not None:
                    try:
                        sent_client.logout()
                    except Exception:
                        pass

        if block:
            type(block).objects.filter(pk=block.pk).update(delivery_error="")
        if already_sent:
            # Do not touch previously issued invoice data or its original send timestamp.
            return True
        invoice.pdf_document = pdf
        invoice.document_snapshot = snapshot
        invoice.pdf_created_at = timezone.now()
        invoice.sent_at = timezone.now()
        if invoice.status == "draft":
            invoice.status = "sent"
        invoice.save(update_fields=[
            "pdf_document", "document_snapshot", "pdf_created_at", "sent_at", "status", "updated_at"
        ])
        return True


def invoice_pdf_bytes(invoice):
    """Download immutable archived PDF, or preview current draft without freezing it."""
    if invoice.pdf_document:
        return bytes(invoice.pdf_document)
    snapshot = dict(invoice.document_snapshot or invoice_snapshot(invoice))
    snapshot.update(already_paid=str(invoice.amount_paid), balance_due=str(max(invoice.balance_due, 0)))
    return render_invoice_pdf(snapshot)
