"""Contract dates and student activity, independent of login and billing records."""
from zoneinfo import ZoneInfo
from django.utils import timezone
from apps.core.models import Student

LOCAL_TZ = ZoneInfo("Europe/Berlin")


def today():
    return timezone.localdate(timezone=LOCAL_TZ)


def expired(end):
    return end is not None and end < today()


def deactivate_expired():
    # The WHERE clause is evaluated by the database when updating the row.
    # Never reactivate students, change account access, or delete their records.
    return Student.objects.filter(is_active=True, contract_end_date__lt=today()).update(
        is_active=False, updated_at=timezone.now()
    )
