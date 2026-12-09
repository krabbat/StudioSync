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
