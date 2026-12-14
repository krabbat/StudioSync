from datetime import date
from decimal import Decimal
import pytest
from rest_framework.test import APIClient
from apps.core.models import TeachingContract
from apps.students.travel_contract import calendar_year_quota, travel_contract_data


def test_calendar_year_quota():
    assert calendar_year_quota(date(2027, 1, 1), None, 2027) == 44
    assert calendar_year_quota(date(2027, 2, 1), None, 2027) == 40
    assert calendar_year_quota(date(2027, 3, 1), None, 2027) == 37
    assert calendar_year_quota(date(2027, 7, 1), None, 2027) == 22
    assert calendar_year_quota(date(2027, 7, 1), date(2027, 12, 31), 2027) == 22
    assert calendar_year_quota(date(2027, 7, 1), None, 2028) == 44
    assert calendar_year_quota(date(2027, 12, 31), None, 2027) == 0
    assert calendar_year_quota(date(2027, 1, 1), date(2027, 1, 1), 2028) == 0


@pytest.mark.django_db
def test_travel_settings_independent_of_tuition(authenticated_client, student):
    api = authenticated_client
    url = f"/api/students/{student.pk}/contract-travel/"
    assert api.get(url).data is None
    contract = TeachingContract.objects.create(student=student, contract_start_date=date(2027, 7, 1),
        contract_year_start=date(2027, 7, 1), lesson_minutes=45, monthly_amount=Decimal("135.00"))
    assert api.get(url).data["travel_enabled"] is False
    data = {"travel_enabled": True, "travel_rate": "0.30", "travel_distance_km": "6.00"}
    result = api.put(url, data, format="json")
    assert result.status_code == 200, result.data
    assert result.data["monthly_amount"] == "13.20"
    contract.refresh_from_db()
    assert contract.monthly_amount == Decimal("135.00")
    assert contract.travel_distance_km == Decimal("6.00")
    assert api.put(url, {**data, "travel_distance_km": "0.00"}, format="json").status_code == 400
    owner = APIClient()
    owner.force_authenticate(user=student.user)
    assert owner.get(url).status_code == 200
    assert owner.put(url, data, format="json").status_code == 403


@pytest.mark.django_db
def test_calendar_account_preserves_existing_corrections(student, monkeypatch):
    from apps.core.models import TeachingYearAccount
    from apps.students.lesson_account import lesson_account_response
    monkeypatch.setattr("apps.students.lesson_account.today", lambda: date(2027, 9, 1))
    TeachingContract.objects.create(
        student=student, contract_start_date=date(2027, 7, 1),
        contract_year_start=date(2027, 1, 1), lesson_minutes=45,
        monthly_amount=Decimal("135.00"),
    )
    account = TeachingYearAccount.objects.create(
        student=student, year_start=date(2027, 1, 1), quota=44, manual_taught_delta=3,
    )
    result = lesson_account_response(student)
    assert result["year_start"] == "2027-01-01"
    assert result["year_end"] == "2027-12-31"
    assert result["quota"] == 22
    assert result["summary"]["credited"] == 3
    assert result["summary"]["remaining"] == 19
    assert result["available_years"] == ["2027-01-01"]
    account.refresh_from_db()
    assert account.quota == 44
    assert account.manual_taught_delta == 3
    account.quota_reason = "Individuelle Vereinbarung"
    account.save(update_fields=["quota_reason"])
    assert lesson_account_response(student)["quota"] == 44
    monkeypatch.setattr("apps.students.lesson_account.today", lambda: date(2028, 1, 1))
    assert lesson_account_response(student)["year_start"] == "2028-01-01"
    assert lesson_account_response(student)["quota"] == 44
    assert lesson_account_response(student, "2027-01-01")["summary"]["credited"] == 3


def test_new_contract_anchor_normalized():
    from apps.students.serializers import TeachingContractSerializer
    serializer = TeachingContractSerializer()
    assert serializer.validate_contract_year_start(date(2027, 7, 1)) == date(2027, 1, 1)


@pytest.mark.django_db
def test_new_contract_first_year_is_not_skipped_by_future_bookkeeping_anchor(student, monkeypatch):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from apps.core.models import TeachingYearAccount
    from apps.students.lesson_account import lesson_account_response

    contract = TeachingContract.objects.create(
        student=student, contract_start_date=date(2026, 12, 14),
        contract_year_start=date(2027, 1, 1), lesson_minutes=45,
        monthly_amount=Decimal("135.00"),
    )
    TeachingContract.objects.filter(pk=contract.pk).update(
        created_at=datetime(2026, 12, 14, 9, tzinfo=ZoneInfo("Europe/Berlin"))
    )
    monkeypatch.setattr("apps.students.lesson_account.today", lambda: date(2026, 12, 14))
    result = lesson_account_response(student)
    assert result["year_start"] == "2026-01-01"
    assert result["quota"] == 2
    assert result["summary"]["remaining"] == 2
    assert result["available_years"] == ["2026-01-01", "2027-01-01"]
    assert lesson_account_response(student, "2027-01-01")["quota"] == 44
    assert not TeachingYearAccount.objects.filter(student=student).exists()

    # Next January the normal entitlement is 44, and the partial first year
    # remains accessible even if no manual account row has been created.
    monkeypatch.setattr("apps.students.lesson_account.today", lambda: date(2027, 1, 1))
    result = lesson_account_response(student)
    assert result["year_start"] == "2027-01-01"
    assert result["quota"] == 44
    assert lesson_account_response(student, "2026-01-01")["quota"] == 2


@pytest.mark.django_db
def test_future_midyear_contract_opens_actual_start_year(student, monkeypatch):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from apps.students.lesson_account import lesson_account_response

    contract = TeachingContract.objects.create(
        student=student, contract_start_date=date(2027, 7, 1),
        contract_year_start=date(2026, 1, 1), lesson_minutes=45,
        monthly_amount=Decimal("135.00"),
    )
    TeachingContract.objects.filter(pk=contract.pk).update(
        created_at=datetime(2026, 12, 14, 9, tzinfo=ZoneInfo("Europe/Berlin"))
    )
    monkeypatch.setattr("apps.students.lesson_account.today", lambda: date(2026, 12, 14))
    result = lesson_account_response(student)
    assert result["year_start"] == "2027-01-01"
    assert result["quota"] == 22
    assert result["summary"]["remaining"] == 22


@pytest.mark.django_db
def test_historical_contract_keeps_selected_bookkeeping_year(student, monkeypatch):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from apps.students.lesson_account import lesson_account_response

    contract = TeachingContract.objects.create(
        student=student, contract_start_date=date(2018, 7, 1),
        contract_year_start=date(2027, 1, 1), lesson_minutes=45,
        monthly_amount=Decimal("135.00"),
    )
    TeachingContract.objects.filter(pk=contract.pk).update(
        created_at=datetime(2026, 12, 14, 9, tzinfo=ZoneInfo("Europe/Berlin"))
    )
    monkeypatch.setattr("apps.students.lesson_account.today", lambda: date(2026, 12, 14))
    result = lesson_account_response(student)
    assert result["year_start"] == "2027-01-01"
    assert result["quota"] == 44
    assert result["available_years"] == ["2027-01-01"]
