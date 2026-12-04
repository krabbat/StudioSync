"""Outbound-only guard; placeholder login identities remain valid internally."""
from email.utils import parseaddr


def is_placeholder_address(value):
    raw = str(value or "").strip()
    address = parseaddr(raw)[1] or raw.strip("<>")
    domain = address.rpartition("@")[2].strip().rstrip(".").casefold()
    return domain == "invalid" or domain.endswith(".invalid")
