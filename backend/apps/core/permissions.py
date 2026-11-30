from rest_framework.permissions import BasePermission, SAFE_METHODS

class StaffWritePermission(BasePermission):
    """Pupils and guardians are read-only on shared management endpoints."""
    def has_permission(self, request, view):
        return request.user.is_authenticated and (
            request.method in SAFE_METHODS or request.user.role in ("admin", "teacher")
        )

class AdminOnlyPermission(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role == "admin"
