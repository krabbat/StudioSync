"""Read-only Sparkasse adapter. No payment initiation or automatic login retries."""
from collections import Counter
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
from functools import partial
from hashlib import sha256
import json
import logging
import time as clock
import unicodedata

from lxml import etree

BANK_CODE = "16050000"
BANK_URL = "https://banking-bb6.s-fints-pt-bb.de/fints30"


class BankImportError(Exception):
    """Only raise with a safe, fixed error message, never raw bank data."""


def bank_response_codes(message):
    """Read only four ASCII digits per response, never text or parameters."""
    result = []
    for kind in ("HIRMG", "HIRMS"):
        for segment in message.find_segments(kind):
            for response in segment.responses:
                code = str(response.code)
                if len(code) == 4 and code.isascii() and code.isdigit() and code not in result:
                    result.append(code)
    return result


def import_error_details(exc, phase, codes):
    """Keep the original safe cause through FinTSDialogInitError wrapping."""
    chain = []
    seen = set()
    current = exc
    safe = None
    while current is not None and id(current) not in seen and len(chain) < 8:
        seen.add(id(current))
        chain.append(type(current).__name__)
        if isinstance(current, BankImportError):
            safe = str(current)
            break
        current = current.__cause__
    if "9078" in codes:
        message = "FinTS-Produktregistrierung von der Bank noch nicht anerkannt (9078). Keine weiteren PIN-Versuche."
    elif safe:
        message = safe
    elif any(c.startswith("9") for c in codes):
        message = "Bank hat den Abruf abgelehnt. Keine wiederholten PIN-Versuche."
    elif any(name in chain for name in ("FinTSConnectionError", "Timeout", "ConnectTimeout", "ReadTimeout")):
        message = "FinTS-Server nicht erreichbar oder Zeitlimit überschritten."
    else:
        message = "Bankabruf fehlgeschlagen. Keine wiederholten PIN-Versuche."
    suffix = " [Phase: " + phase + "; Codes: " + (", ".join(codes) or "keine") + "; " + " / ".join(chain) + "]"
    # Preserve the diagnostic suffix even when the friendly message is long.
    return message[:max(0, 255-len(suffix))] + suffix


def clean(value):
    return " ".join(unicodedata.normalize("NFC", str(value or "")).split())


def digest(values):
    return sha256(json.dumps(values, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).hexdigest()


def day(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except (ValueError, TypeError):
        return None


def xml_entries(streams, iban):
    """Read only booked credit entries from CAMT reports/statements.
    Never split an aggregate credit into guessed individual transactions.
    """
    for stream in streams:
        parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False, huge_tree=False)
        root = etree.fromstring(stream, parser=parser)
        if root.getroottree().docinfo.doctype:
            raise BankImportError("Nicht unterstütztes Kontoauszugsformat.")
        reports = root.findall(".//{*}Rpt") + root.findall(".//{*}Stmt")
        if not reports:
            raise BankImportError("Kein gültiger CAMT-Kontoauszug empfangen.")
        for report in reports:
            text = lambda node, path: clean(node.findtext(path, default=""))
            account = text(report, "{*}Acct/{*}Id/{*}IBAN").replace(" ", "").upper()
            if account != iban:
                raise BankImportError("Kontoauszug gehört nicht eindeutig zur gewählten IBAN.")
            for entry in report.findall("{*}Ntry"):
                if text(entry, "{*}CdtDbtInd") != "CRDT":
                    continue
                if text(entry, "{*}RvslInd").lower() in ("true", "1"):
                    continue
                status = text(entry, "{*}Sts/{*}Cd") or text(entry, "{*}Sts")
                if status and status != "BOOK":
                    continue
                amount = entry.find("{*}Amt")
                if amount is None:
                    raise BankImportError("Betrag im Kontoauszug fehlt.")
                details = entry.findall("{*}NtryDtls/{*}TxDtls")
                name = account_number = purpose = end_to_end = tx_id = ""
                if len(details) == 1:
                    tx = details[0]
                    name = text(tx, "{*}RltdPties/{*}Dbtr/{*}Pty/{*}Nm") or text(tx, "{*}RltdPties/{*}Dbtr/{*}Nm")
                    account_number = text(tx, "{*}RltdPties/{*}DbtrAcct/{*}Id/{*}IBAN")
                    purpose = " ".join(clean(x.text) for x in tx.findall("{*}RmtInf/{*}Ustrd"))
                    end_to_end = text(tx, "{*}Refs/{*}EndToEndId")
                    tx_id = text(tx, "{*}Refs/{*}TxId")
                yield {
                    "amount": amount.text,
                    "currency": amount.get("Ccy") or text(report, "{*}Acct/{*}Ccy"),
                    "date": text(entry, "{*}BookgDt/{*}Dt") or text(entry, "{*}BookgDt/{*}DtTm"),
                    "value_date": text(entry, "{*}ValDt/{*}Dt") or text(entry, "{*}ValDt/{*}DtTm"),
                    "name": name, "counterparty": account_number, "purpose": purpose,
                    "reference": text(entry, "{*}AcctSvcrRef") or text(entry, "{*}NtryRef"),
                    "end_to_end": end_to_end, "tx_id": tx_id,
                }


def mt940_entries(transactions):
    for tx in transactions:
        data = tx.data
        amount = data.get("amount")
        if amount is None:
            raise BankImportError("Betrag im Kontoauszug fehlt.")
        if data.get("status") not in ("C",):
            continue
        yield {
            "amount": amount.amount, "currency": amount.currency,
            "date": data.get("guessed_entry_date") or data.get("entry_date") or data.get("date"),
            "value_date": data.get("date"), "name": data.get("applicant_name"),
            "counterparty": data.get("applicant_iban") or data.get("applicant_bin"),
            "purpose": data.get("purpose"), "reference": data.get("bank_reference"),
            "end_to_end": data.get("end_to_end_reference"), "tx_id": data.get("customer_reference"),
        }


def payment_snapshot(entries, iban, start, end, zone):
    """Stable account-scoped fingerprints; count identical credits separately.
    Full booking days are fetched, so repeated overlapping windows keep IDs.
    A bank-format change can change a fingerprint; all booking is manual.
    """
    seen = Counter()
    snapshot = {}
    for entry in entries:
        try:
            amount = Decimal(str(entry["amount"]))
            if not amount.is_finite():
                raise InvalidOperation()
            if amount <= 0 or entry.get("currency") != "EUR":
                continue
            if amount > Decimal("99999999.99") or amount != amount.quantize(Decimal(".01")):
                raise InvalidOperation()
        except (KeyError, InvalidOperation, ValueError, TypeError):
            raise BankImportError("Ungültiger Betrag im Kontoauszug.") from None
        booked = day(entry.get("date"))
        if booked is None:
            raise BankImportError("Buchungsdatum im Kontoauszug fehlt.")
        if not start <= booked <= end:
            continue
        # The amount/date/account and all available references form the
        # fingerprint; no payer IBAN or purpose is persisted in clear text.
        name = clean(entry.get("name"))
        base = digest([iban, booked.isoformat(), format(amount, ".2f"),
            str(day(entry.get("value_date")) or ""), name.casefold(),
            clean(entry.get("counterparty")), clean(entry.get("reference")),
            clean(entry.get("end_to_end")), clean(entry.get("tx_id")), clean(entry.get("purpose"))])
        seen[base] += 1
        external = "fints:" + base + ":" + str(seen[base])
        snapshot[external] = {"payer_name": name[:255],
            "received_at": datetime.combine(booked, time.min, zone),
            "amount": amount}
    return snapshot


def read_bank(config, start, end, zone, update, active, approved, deadline):
    """Hold one live dialog in a queue worker, never deserialize client input.
    Poll only for this explicitly requested read; bank timing limits apply.
    """
    from fints.client import FinTS3PinTanClient, NeedRetryResponse, NeedTANResponse
    from fints.exceptions import FinTSUnsupportedOperation

    # FinTS wire logs can contain account data and product identifiers.
    for name in ("fints", "fints.client", "fints.connection", "fints.dialog", "fints.security"):
        logging.getLogger(name).setLevel(logging.CRITICAL + 1)

    phase = "Initialisierung"
    response_codes = []

    class ReadOnlyBankClient(FinTS3PinTanClient):
        def process_response_message(self, dialog, message, internal_send=True):
            # Capture global AND segment-specific codes before the library
            # or our fail-closed handler raises on a summary error (9050).
            # Otherwise a later, more specific 9078/9942 may never be seen.
            response_codes[:] = bank_response_codes(message)
            return super().process_response_message(dialog, message, internal_send=internal_send)

        def _process_response(self, dialog, segment, response):
            # Some library readers return an empty list after a rejected
            # business segment. Fail closed on all bank error codes before
            # a partial or empty result can replace the prior snapshot.
            code = str(response.code)
            try:
                super()._process_response(dialog, segment, response)
            except Exception:
                if code.isascii() and len(code) == 4 and code.isdigit():
                    raise BankImportError(
                        "Bank hat den Abruf abgelehnt (FinTS " + code +
                        "). Registrierung, Zugang und Freigabe prüfen; keine wiederholten PIN-Versuche."
                    ) from None
                raise
            if len(code) == 4 and code.isascii() and code.isdigit() and code.startswith("9"):
                raise BankImportError(
                    "Bank hat den Abruf abgelehnt (FinTS " + code + "). Vorherige Ergebnisse bleiben erhalten."
                )

    client = ReadOnlyBankClient(BANK_CODE, config.login_name, config.pin, BANK_URL,
        product_id=config.product_id, product_version="1.0", tan_medium=config.tan_medium or None)
    session = client.connection.session
    # Keep certificate verification enabled, never forward PIN/TAN to redirects.
    session.post = partial(session.post, timeout=(8, 15), allow_redirects=False)
    mechanism = None

    def guard():
        if clock.monotonic() >= deadline or not active():
            raise BankImportError("Abruf abgelaufen oder beendet. Bitte bei Bedarf erneut starten.")

    def wait(seconds, manual=False):
        stop = clock.monotonic() + seconds
        while clock.monotonic() < stop or (manual and not approved()):
            guard()
            clock.sleep(min(1, max(0.1, stop-clock.monotonic())) if clock.monotonic() < stop else 1)

    def complete(result):
        polls = 0
        first = True
        while isinstance(result, NeedRetryResponse):
            if not isinstance(result, NeedTANResponse) or not result.decoupled:
                raise BankImportError("Die Bank verlangt ein anderes TAN-Verfahren. Bitte S-pushTAN prüfen.")
            guard()
            bank_limit = getattr(mechanism, "decoupled_max_poll_number", None)
            limit = min(int(bank_limit) if bank_limit is not None else 20, 30)
            if polls >= limit:
                raise BankImportError("S-pushTAN-Freigabe nicht innerhalb der erlaubten Abfragen erhalten.")
            manual = getattr(mechanism, "automated_polling_allowed", None) is not True
            if manual and getattr(mechanism, "manual_confirmation_allowed", None) is False:
                raise BankImportError("Dieses TAN-Verfahren erlaubt keine unterstützte Statusabfrage.")
            update("approval_manual" if manual else "approval")
            delay = getattr(mechanism, "wait_before_first_poll" if first else "wait_before_next_poll", None)
            wait(max(5, int(delay or 5)), manual=manual)
            guard()
            update("running")  # also consumes a manual confirmation
            result = client.send_tan(result, "")
            polls += 1
            first = False
        return result

    try:
        guard()
        phase = "TAN-Verfahren/System-ID"
        client.fetch_tan_mechanisms()
        mechanisms = client.get_tan_mechanisms()
        # Select the actual push/decoupled method offered to this login.
        candidates = [(code, method) for code, method in mechanisms.items()
            if str(getattr(method, "tan_process", "")) == "2"
            and ("push" in (str(getattr(method, "name", "")) + " " + str(getattr(method, "zka_id", ""))).casefold()
                 or (getattr(method, "VERSION", 0) >= 7 and getattr(method, "decoupled_max_poll_number", None)))]
        if not candidates:
            raise BankImportError("Die Bank bietet diesem Zugang kein unterstütztes S-pushTAN-Verfahren an.")
        candidates.sort(key=lambda pair: (
            "push" not in str(getattr(pair[1], "name", "")).casefold(),
            not bool(getattr(pair[1], "decoupled_max_poll_number", None)),
            -getattr(pair[1], "VERSION", 0), str(pair[0])))
        code, mechanism = candidates[0]
        client.set_tan_mechanism(code)
        # A supplied TAN device name avoids ambiguous multi-device selection.
        # For a single active medium ask the bank; Sparkasse may accept empty.
        if not config.tan_medium and client.is_tan_media_required():
            guard()
            phase = "TAN-Medium"
            media = client.get_tan_media()
            if media is None:
                raise BankImportError("TAN-Medium konnte nicht ermittelt werden. Bitte Gerätenamen eintragen.")
            if len(media[1]) > 1:
                raise BankImportError("Mehrere TAN-Medien vorhanden. Bitte den Gerätenamen aus dem Online-Banking eintragen.")
            if media[1]:
                client.set_tan_medium(media[1][0])
            else:
                client.selected_tan_medium = ""
        guard()
        phase = "Dialogaufbau"
        with client:
            # PSD2 may require approval already when establishing a dialog.
            phase = "Anmeldefreigabe"
            client.init_tan_response = complete(client.init_tan_response)
            guard()
            phase = "Kontoliste"
            accounts = complete(client.get_sepa_accounts())
            account = next((a for a in accounts if clean(a.iban).replace(" ", "").upper() == config.iban), None)
            if account is None:
                raise BankImportError("Die eingetragene IBAN ist für diesen Bankzugang nicht verfügbar.")
            guard()
            phase = "Umsatzabruf"
            # Sparkasse primarily offers CAMT. Use MT940 only if CAMT is
            # explicitly unsupported, not after authentication/network errors.
            try:
                booked, _pending = complete(client.get_transactions_xml(account, start_date=start, end_date=end))
                entries = xml_entries(booked, config.iban)
            except FinTSUnsupportedOperation:
                transactions = complete(client.get_transactions(account, start_date=start, end_date=end, include_pending=False))
                entries = mt940_entries(transactions)
            snapshot = payment_snapshot(entries, config.iban, start, end, zone)
            guard()
        return snapshot
    except Exception as exc:
        # Never pass the original exception text or raw bank response to logs.
        # The safe message survives the library's dialog-init wrapper.
        raise BankImportError(import_error_details(exc, phase, response_codes)) from None
    finally:
        session.close()
