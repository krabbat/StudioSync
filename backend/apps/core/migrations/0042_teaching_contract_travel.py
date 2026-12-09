from decimal import Decimal
from django.core.validators import MinValueValidator
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0041_student_contract_end_date")]
    operations = [
        migrations.AddField(model_name="teachingcontract", name="travel_enabled",
                            field=models.BooleanField(default=False)),
        migrations.AddField(model_name="teachingcontract", name="travel_rate",
                            field=models.DecimalField(max_digits=7, decimal_places=2,
                                default=Decimal("0.30"), validators=[MinValueValidator(Decimal("0.00"))])),
        migrations.AddField(model_name="teachingcontract", name="travel_distance_km",
                            field=models.DecimalField(max_digits=7, decimal_places=2,
                                default=Decimal("0.00"), validators=[MinValueValidator(Decimal("0.00"))])),
    ]
