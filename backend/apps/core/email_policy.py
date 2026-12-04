"""Outbound-only guard; placeholder login identities remain valid internally."""
from email.utils import parseaddr


def is_placeholder_address(value):
    address = parseaddr(str(value or ""))[1]
    domain = address.rpartition("@")[2].strip().rstrip(".").casefold()
    return domain == "invalid" or domain.endswith(".invalid")
