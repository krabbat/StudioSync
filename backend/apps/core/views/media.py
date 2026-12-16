"""Object-scoped downloads. Only studio logos and covers are public."""

from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, JsonResponse

from rest_framework.permissions import AllowAny
from rest_framework.views import APIView
from django.db.models import Q
from apps.core.tenancy import studios_for_request
from apps.core.models import SignedDocument, User, Band
from apps.resources.access import (FolderAccess, material_studios, resources_outside_personal,
    resources_visible_to_student, family_material_resources)
from apps.resources.models import Resource

PUBLIC_PREFIXES = ("studio_logos/", "studio_covers/")
IMAGE_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp"}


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
            if full.suffix.lower() not in IMAGE_TYPES:
                raise Http404
            response = FileResponse(full.open("rb"), content_type=IMAGE_TYPES[full.suffix.lower()])
            response["X-Content-Type-Options"] = "nosniff"
            return response

        user = request.user
        if not user.is_authenticated:
            return JsonResponse({"detail": "Authentication required."}, status=401)
        studios = studios_for_request(request)
        allowed = False
        if relative.startswith("personal_studio_covers/"):
            allowed = User.objects.filter(pk=user.pk, personal_studio_cover=relative).exists()
        elif relative.startswith("avatars/"):
            owners = User.objects.filter(avatar=relative)
            allowed = owners.filter(pk=user.pk).exists()
            if not allowed and user.role == "admin":
                allowed = owners.filter(
                    Q(student_profile__studio__in=studios)|Q(teacher_profile__studio__in=studios)|
                    Q(primary_parent_families__studio__in=studios)|Q(secondary_parent_families__studio__in=studios)|
                    Q(family_access_grants__family__studio__in=studios)
                ).exists()
            elif not allowed and user.role == "teacher" and hasattr(user, "teacher_profile"):
                allowed = owners.filter(student_profile__primary_teacher=user.teacher_profile).exists()
            if not allowed and user.role in ("student", "teacher"):
                allowed = owners.filter(teacher_profile__studio__in=studios, teacher_profile__is_active=True).exists()
            if not allowed and user.role in ("student", "parent"):
                from apps.core.views.family_access import portal_grants, allowed_students
                allowed = any(allowed_students(grant).filter(user__in=owners).exists()
                              for grant in portal_grants(user))
        elif relative.startswith("bands/"):
            bands = Band.objects.filter(photo=relative, studio__in=studios)
            if user.role in ("admin", "teacher"):
                allowed = bands.exists()
            elif user.role == "student":
                allowed = bands.filter(members__user=user).exists()
        elif relative.startswith("resources/"):
            studios = material_studios(request)
            resources = Resource.objects.filter(file=relative, studio__in=studios)
            if user.role == "admin":
                allowed = resources.exists()
            elif user.role == "teacher":
                allowed = any(
                    resources_outside_personal(
                        resources.filter(studio_id=studio_id), FolderAccess(studio_id)
                    ).exists()
                    for studio_id in studios.values_list("pk", flat=True)
                )
            elif user.role == "student" and hasattr(user, "student_profile"):
                allowed = resources_visible_to_student(resources, user.student_profile).exists()
            if not allowed and user.role in ("student", "parent"):
                allowed = family_material_resources(Resource.objects.filter(file=relative), request).exists()
        elif relative.startswith("signatures/"):
            docs = SignedDocument.objects.filter(signature_image=relative, studio__in=studios)
            if user.role == "admin":
                allowed = docs.exists()
            elif user.role == "student":
                allowed = docs.filter(student__user=user, signer_user=user).exists()
        if not allowed:
            raise Http404
        if relative.startswith(("avatars/", "bands/", "personal_studio_covers/")):
            if full.suffix.lower() not in IMAGE_TYPES:
                raise Http404
            response = FileResponse(full.open("rb"), content_type=IMAGE_TYPES[full.suffix.lower()])
        elif relative.startswith("resources/") and full.suffix.lower() in {".xml", ".musicxml", ".mxl", ".notion"}:
            # Score documents are downloads, never active same-origin XML pages.
            response = FileResponse(full.open("rb"), as_attachment=True, content_type="application/octet-stream")
        else:
            response = FileResponse(full.open("rb"))
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "sandbox; default-src 'none'"
        return response
