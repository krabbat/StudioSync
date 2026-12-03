from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import permissions, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.core.international_email import InternationalEmailField
from apps.core.models import StudentProspect, Teacher
from apps.core.tenancy import studio_for_request, studios_for_request
from .serializers import StudentCreateUpdateSerializer


class ProspectAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role == "admin"


def prospects_for_request(request):
    if request.user.role != "admin":
        return StudentProspect.objects.none()
    return StudentProspect.objects.filter(studio__in=studios_for_request(request).filter(owner=request.user))


class ProspectSerializer(serializers.ModelSerializer):
    email = InternationalEmailField(required=False, allow_blank=True)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)

    class Meta:
        model = StudentProspect
        fields = ["id", "status", "first_name", "last_name", "email", "phone", "instrument",
                  "address_line1", "postal_code", "city", "notes", "trial_date", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]


class ProspectViewSet(viewsets.ModelViewSet):
    permission_classes = [ProspectAdmin]
    serializer_class = ProspectSerializer
    pagination_class = None

    def get_queryset(self):
        return prospects_for_request(self.request)

    def perform_create(self, serializer):
        studio = studio_for_request(self.request)
        if studio is None or studio.owner_id != self.request.user.pk:
            raise ValidationError("No accessible studio.")
        serializer.save(studio=studio)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def convert(self, request, pk=None):
        prospect = get_object_or_404(self.get_queryset().select_for_update(), pk=serializers.UUIDField().run_validation(pk))
        if prospect.status != "trial":
            raise ValidationError("Only a trial can be converted.")
        data = {field: getattr(prospect, field) for field in (
            "first_name", "last_name", "email", "phone", "instrument", "address_line1", "postal_code", "city"
        )}
        data.update(access_mode="none", instruments=[prospect.instrument] if prospect.instrument else [])
        serializer = StudentCreateUpdateSerializer(data=data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        notes = prospect.notes
        if prospect.trial_date:
            notes = "\n".join(filter(None, (notes, f"Probestunde / Trial lesson: {prospect.trial_date:%d.%m.%Y}")))
        extra = {"studio": prospect.studio, "notes": notes}
        teacher = Teacher.objects.filter(studio=prospect.studio, user=prospect.studio.owner, is_active=True).first()
        if teacher and (prospect.studio.settings or {}).get("solo_teacher_mode"):
            extra["primary_teacher"] = teacher
        student = serializer.save(**extra)
        prospect.delete()
        return Response({"id": str(student.pk)}, status=201)
