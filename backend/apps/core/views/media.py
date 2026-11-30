"""Authenticated downloads for private uploads.

Logos, covers, avatars, and band photos stay reachable without a session
because public studio pages render them. Everything else, including signed
documents and the resource library, requires a logged-in user.
"""

from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, JsonResponse

from rest_framework.permissions import AllowAny
from rest_framework.views import APIView
from django.db.models import Q
from apps.core.tenancy import studios_for_request
from apps.core.models import SignedDocument
from apps.resources.models import Resource

PUBLIC_PREFIXES = ("avatars/", "studio_logos/", "studio_covers/", "bands/")


class ProtectedMediaView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, path):
        relative = path.lstrip("/")
        if not relative or ".." in Path(relative).parts:
            raise Http404
        root = Path(settings.MEDIA_ROOT).resolve()
        full = (root / relative).resolve()
        if root not in full.parents and full != root:
            raise Http404
        if not full.is_file():
            raise Http404

        if relative.startswith(PUBLIC_PREFIXES):
            return FileResponse(full.open("rb"))

        user = request.user
        if not user.is_authenticated:
            return JsonResponse({"detail": "Authentication required."}, status=401)
        studios = studios_for_request(request)
        allowed = False
        if relative.startswith("resources/"):
            resources = Resource.objects.filter(file=relative, studio__in=studios)
            if user.role in ("admin", "teacher"):
                allowed = resources.exists()
            elif user.role == "student" and hasattr(user, "student_profile"):
                pupil = user.student_profile
                allowed = resources.filter(Q(is_public=True)|Q(shared_with_students=pupil)|Q(band__in=pupil.bands.all())).exists()
            # Parents use the dedicated authenticated family-portal download.
        elif relative.startswith("signatures/"):
            docs = SignedDocument.objects.filter(signature_image=relative, studio__in=studios)
            if user.role == "admin":
                allowed = docs.exists()
            elif user.role == "student":
                allowed = docs.filter(student__user=user, signer_user=user).exists()
        if not allowed:
            raise Http404
        response = FileResponse(full.open("rb"))
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "sandbox; default-src 'none'"
        return response
