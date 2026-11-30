"""Legacy browser backup/import is disabled on the hardened deployment."""
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.core.permissions import AdminOnlyPermission


@api_view(["GET"])
@permission_classes([AdminOnlyPermission])
def export_system(request):
    return Response(
        {"detail": "Datensicherungen werden verschlüsselt auf dem Server erstellt."},
        status=status.HTTP_403_FORBIDDEN,
    )


@api_view(["POST"])
@permission_classes([AdminOnlyPermission])
def import_system(request):
    return Response(
        {"detail": "Wiederherstellung nur über den administrativen Serverzugang."},
        status=status.HTTP_403_FORBIDDEN,
    )
