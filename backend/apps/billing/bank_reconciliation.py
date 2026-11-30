"""Preparation for read-only FinTS: deliberately no network or PIN handling."""
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.tenancy import studio_for_request
from .models import BankReconciliationConfig


BANK_CODE = "16050000"
BANK_URL = "https://banking-bb6.s-fints-pt-bb.de/fints30"


class BankSetupSerializer(serializers.ModelSerializer):
    class Meta:
        model = BankReconciliationConfig
        fields = ("product_id", "login_name", "iban", "import_from")

    def validate_iban(self, value):
        value = "".join(value.split()).upper()
        if not value:
            return value
        if len(value) != 22 or not value.startswith("DE") or not value[2:].isdigit():
            raise serializers.ValidationError("Bitte eine gültige deutsche IBAN eingeben.")
        digits = value[4:] + "1314" + value[2:4]
        if int(digits) % 97 != 1:
            raise serializers.ValidationError("IBAN-Prüfziffer ist ungültig.")
        if value[4:12] != BANK_CODE:
            raise serializers.ValidationError("IBAN gehört nicht zur Mittelbrandenburgischen Sparkasse.")
        return value


def payload(config):
    return {**BankSetupSerializer(config).data,
        "bank_name": "Mittelbrandenburgische Sparkasse",
        "bank_code": BANK_CODE, "server_url": BANK_URL,
        "protocol": "FinTS 3.0", "tan_method": "S-pushTAN",
        "connection_available": False, "automatic": False, "last_success": None,
        "rows": [], "invoices": []}


class BankReconciliationSetupView(APIView):
    permission_classes = [IsAuthenticated]

    def config(self, request):
        studio = studio_for_request(request)
        if request.user.role != "admin" or studio is None:
            raise PermissionDenied()
        return BankReconciliationConfig.objects.get_or_create(studio=studio)[0]

    def get(self, request):
        return Response(payload(self.config(request)))

    def put(self, request):
        config = self.config(request)
        if "pin" in request.data or "password" in request.data:
            raise serializers.ValidationError({"detail": "PIN-Eingabe erst nach Fertigstellung der FinTS-Anbindung möglich."})
        serializer = BankSetupSerializer(config, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(payload(config))

    def post(self, request):
        self.config(request)
        return Response({"detail": "FinTS-Verbindung noch nicht verfügbar."}, status=409)
