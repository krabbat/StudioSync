"""Contract settings and calendar-year quota preview. No invoice side effects."""
import calendar
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from fractions import Fraction

from rest_framework import serializers
from apps.core.models import TeachingContract
from .contract_dates import today

ANNUAL_QUOTA = 44
CENT = Decimal("0.01")


def calendar_year_quota(start, end, year):
    """Prorate calendar months by covered days, inclusive, round total half up."""
    first = max(start, date(year, 1, 1))
    last = min(end or date(year, 12, 31), date(year, 12, 31))
    if first > last:
        return 0
    months = Fraction(0)
    for month in range(first.month, last.month + 1):
        days = calendar.monthrange(year, month)[1]
        left = first.day if month == first.month else 1
        right = last.day if month == last.month else days
        months += Fraction(right - left + 1, days)
    units = months * ANNUAL_QUOTA / 12
    return (2 * units.numerator + units.denominator) // (2 * units.denominator)


def round_money(amount):
    return amount.quantize(CENT, rounding=ROUND_HALF_UP)


class TravelContractSerializer(serializers.ModelSerializer):
    class Meta:
        model = TeachingContract
        fields = ["travel_enabled", "travel_rate", "travel_distance_km"]
        extra_kwargs = {
            "travel_enabled": {"required": True},
            "travel_rate": {"required": True},
            "travel_distance_km": {"required": True},
        }

    def validate(self, data):
        if data["travel_enabled"]:
            for key in ("travel_rate", "travel_distance_km"):
                if data[key] <= 0:
                    raise serializers.ValidationError({key: "Must be greater than zero when travel fees are enabled."})
        return data


def travel_contract_data(contract, student):
    year = max(today().year, contract.contract_start_date.year)
    if student.contract_end_date:
        year = min(year, student.contract_end_date.year)
    quota = calendar_year_quota(contract.contract_start_date, student.contract_end_date, year)
    trip = round_money(contract.travel_rate * contract.travel_distance_km * 2) if contract.travel_enabled else Decimal("0.00")
    annual = trip * ANNUAL_QUOTA
    return {
        **TravelContractSerializer(contract).data,
        "calendar_year": year,
        "calendar_year_quota": quota,
        "trip_amount": str(trip),
        "annual_amount": str(annual),
        "monthly_amount": str(round_money(annual / 12)),
    }
