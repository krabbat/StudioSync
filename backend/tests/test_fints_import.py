"""Offline FinTS parser/adapter tests with synthetic statements only."""
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest

from apps.billing.fints_import import BankImportError, payment_snapshot, xml_entries, read_bank

IBAN = "DE00160500001234567890"
DAY = date(2026, 12, 1)
ZONE = ZoneInfo("Europe/Berlin")


def statement():
    entry = """<Ntry><Amt Ccy="EUR">135.00</Amt><CdtDbtInd>CRDT</CdtDbtInd>
    <Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-12-01</Dt></BookgDt>
    <ValDt><Dt>2026-12-01</Dt></ValDt><AcctSvcrRef>ref-one</AcctSvcrRef>
    <NtryDtls><TxDtls><RltdPties><Dbtr><Pty><Nm>Jörg Böhm</Nm></Pty></Dbtr></RltdPties>
    <RmtInf><Ustrd>Unterricht</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>"""
    debit = entry.replace("CRDT", "DBIT")
    pending = entry.replace("BOOK", "PDNG")
    reversal = entry.replace("<Sts>", "<RvslInd>true</RvslInd><Sts>")
    usd = entry.replace('Ccy="EUR"', 'Ccy="USD"')
    return ('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><Rpt>'
        '<Acct><Id><IBAN>'+IBAN+'</IBAN></Id><Ccy>EUR</Ccy></Acct>'
        +entry+entry+debit+pending+reversal+usd+'</Rpt></BkToCstmrAcctRpt></Document>').encode()


def test_camt_only_booked_eur_credits_duplicate_counts_and_unicode():
    rows = list(xml_entries([statement()], IBAN))
    result = payment_snapshot(rows, IBAN, DAY, DAY, ZONE)
    assert len(result) == 2  # two genuine identical entries, not one
    assert all(v["amount"] == Decimal("135.00") and v["payer_name"] == "Jörg Böhm" for v in result.values())
    assert result == payment_snapshot(rows, IBAN, DAY, DAY, ZONE)
    assert not payment_snapshot(rows, IBAN, date(2026,12,2), date(2026,12,2), ZONE)


def test_wrong_account_and_bad_xml_fail_closed():
    with pytest.raises(BankImportError):
        list(xml_entries([statement()], "DE99999999999999999999"))
    with pytest.raises(BankImportError):
        list(xml_entries([b"<Document/>"], IBAN))
    with pytest.raises(BankImportError):
        payment_snapshot([{"amount":"NaN","currency":"EUR"}], IBAN, DAY, DAY, ZONE)


def test_adapter_uses_only_read_operations_and_real_decoupled_loop(monkeypatch):
    from fints import client as library

    class Challenge(library.NeedTANResponse):
        def __init__(self):
            self.decoupled = True

    calls = []

    class MockClient:
        def __init__(self, bank, login, pin, url, **kwargs):
            calls.append("init")
            assert kwargs["product_id"] == "P"*25
            assert kwargs["product_version"] == "1.0"
            self.connection = SimpleNamespace(session=SimpleNamespace(post=lambda *a, **k: None, close=lambda: calls.append("close")))
            self.init_tan_response = Challenge()

        def fetch_tan_mechanisms(self):
            calls.append("mechanisms")

        def get_tan_mechanisms(self):
            return {"921": SimpleNamespace(tan_process="2", name="S-pushTAN", VERSION=7,
                decoupled_max_poll_number=3, automated_polling_allowed=True, wait_before_first_poll=0)}

        def set_tan_mechanism(self, code):
            assert code == "921"

        def is_tan_media_required(self):
            return False

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def send_tan(self, challenge, tan):
            assert challenge.decoupled and tan == ""
            calls.append("approve")
            return None

        def get_sepa_accounts(self):
            calls.append("accounts")
            return [SimpleNamespace(iban=IBAN)]

        def get_transactions_xml(self, account, **kwargs):
            calls.append("read")
            assert account.iban == IBAN
            assert kwargs["start_date"] == DAY
            return [statement()], [b"ignored pending data"]

    monkeypatch.setattr(library, "FinTS3PinTanClient", MockClient)
    clock = [0]
    monkeypatch.setattr("apps.billing.fints_import.clock.monotonic", lambda: clock[0])
    monkeypatch.setattr("apps.billing.fints_import.clock.sleep", lambda seconds: clock.__setitem__(0, clock[0]+seconds))
    config = SimpleNamespace(login_name="synthetic", pin="dummy", product_id="P"*25, tan_medium="", iban=IBAN)
    states = []
    result = read_bank(config, DAY, DAY, ZONE, states.append, lambda:True, lambda:True, 180)
    assert calls == ["init","mechanisms","approve","accounts","read","close"]
    assert states == ["approval","running"]
    assert len(result) == 2


def test_safe_bank_codes_survive_dialog_wrapper_without_secrets():
    from apps.billing.fints_import import bank_response_codes, import_error_details
    from fints.exceptions import FinTSDialogInitError
    secret = "SYNTHETIC-PRIVATE-BANK-TEXT"
    response = lambda code: SimpleNamespace(code=code, text=secret, parameters=[secret])
    message = SimpleNamespace(find_segments=lambda kind: [
        SimpleNamespace(responses=[response("9050"), response("9800")])
    ] if kind == "HIRMG" else [
        SimpleNamespace(responses=[response("9078"), response(secret), response("9050")])
    ])
    codes = bank_response_codes(message)
    assert codes == ["9050", "9800", "9078"]
    try:
        try:
            raise BankImportError("Bank hat den Abruf abgelehnt (FinTS 9050).")
        except BankImportError as cause:
            raise FinTSDialogInitError(secret) from cause
    except FinTSDialogInitError as exc:
        detail = import_error_details(exc, "Dialogaufbau", codes)
    assert "9078" in detail and "Produktregistrierung" in detail
    assert "Dialogaufbau" in detail and "FinTSDialogInitError" in detail
    assert secret not in detail
    assert len(detail) <= 255
