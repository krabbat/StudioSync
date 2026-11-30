from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.mixins import ListModelMixin
from rest_framework.response import Response
from rest_framework.viewsets import GenericViewSet

from apps.core.models import APIKey, Studio
from apps.core.serializers import APIKeySerializer
from apps.core.permissions import AdminOnlyPermission


class APIKeyViewSet(ListModelMixin, GenericViewSet):
    serializer_class = APIKeySerializer
    permission_classes = [AdminOnlyPermission]

    def get_queryset(self):
        studio = Studio.objects.filter(owner=self.request.user).first()
        if not studio:
            return APIKey.objects.none()
        return APIKey.objects.filter(studio=studio)

    def create(self, request):
        return Response({"detail": "API-key authentication is disabled."}, status=status.HTTP_403_FORBIDDEN)

    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        api_key = self.get_object()
        api_key.is_active = False
        api_key.revoked_at = timezone.now()
        api_key.save(update_fields=["is_active", "revoked_at"])
        return Response({"status": "revoked"})
