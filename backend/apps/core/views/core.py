import csv

from django.db import models, transaction
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404

from rest_framework import filters, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import Band, Family, Student, Studio, Teacher, User
from apps.core.security import assert_public_host
from apps.core.permissions import StaffWritePermission, AdminOnlyPermission
from apps.core.tenancy import studio_for_request, studios_for_request
from apps.core.serializers import (
    BandSerializer,
    PublicTeacherSerializer,
    StudentSerializer,
    StudioSerializer,
    TeacherSerializer,
    UserSerializer,
)


class BandViewSet(viewsets.ModelViewSet):
    """API endpoint for managing bands/groups"""

    serializer_class = BandSerializer
    permission_classes = [StaffWritePermission]

    def get_queryset(self):
        user = self.request.user
        studios = studios_for_request(self.request)
        queryset = Band.objects.filter(studio__in=studios)
        if user.role == "student" and hasattr(user, "student_profile"):
            return queryset.filter(pk__in=user.student_profile.bands.all())
        if user.role in ("admin", "teacher"):
            return queryset
        if user.role == "parent":
            return Band.objects.none()
        return Band.objects.none()

    def perform_create(self, serializer):
        if self.request.user.role not in ("admin", "teacher"):
            raise PermissionDenied("Only admins and teachers can create bands.")
        studio = studio_for_request(self.request)
        if studio is None:
            raise PermissionDenied("No studio is associated with this account.")
        serializer.save(studio=studio)


class UserViewSet(viewsets.ModelViewSet):
    """
    API endpoint for users to view/update their own profile
    """

    serializer_class = UserSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["email", "first_name", "last_name", "role"]
    ordering_fields = ["created_at", "last_name"]
    ordering = ["-created_at"]

    def get_queryset(self):
        user = self.request.user
        studios = studios_for_request(self.request)
        queryset = User.objects.filter(
            models.Q(id=user.id)
            | models.Q(owned_studios__in=studios)
            | models.Q(teacher_profile__studio__in=studios)
            | models.Q(student_profile__studio__in=studios)
            | models.Q(primary_parent_families__studio__in=studios)
            | models.Q(secondary_parent_families__studio__in=studios)
        ).distinct()

        if user.role not in ("admin", "teacher"):
            queryset = queryset.filter(id=user.id)

        # Apply Manual Role Filter
        role = self.request.query_params.get("role")
        if role and role != "all":
            queryset = queryset.filter(role=role)

        return queryset

    def _require_self_or_admin(self, target):
        actor = self.request.user
        if target.pk == actor.pk:
            return
        if actor.role != "admin":
            raise PermissionDenied("You can only edit your own account.")
        if not studios_for_request(self.request).filter(
            models.Q(owner=target)
            | models.Q(teachers__user=target)
            | models.Q(students__user=target)
            | models.Q(families__primary_parent=target)
            | models.Q(families__secondary_parent=target)
        ).exists() and target.pk != actor.pk:
            raise PermissionDenied("That account is not in your studio.")

    def update(self, request, *args, **kwargs):
        self._require_self_or_admin(self.get_object())
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        self._require_self_or_admin(self.get_object())
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        target = self.get_object()
        if request.user.role != "admin" or target.pk == request.user.pk:
            raise PermissionDenied("Only an admin can delete another account.")
        self._require_self_or_admin(target)
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["post"])
    def assign_to_band(self, request, pk=None):
        """Assign a student user to a band"""
        if request.user.role not in ("admin", "teacher"):
            raise PermissionDenied("Only admins and teachers can assign bands.")
        user = self.get_object()
        if user.role != "student" or not hasattr(user, "student_profile"):
            return Response(
                {"detail": "Only students can be assigned to bands"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        band_id = request.data.get("band_id")
        if not band_id:
            return Response(
                {"band_id": ["This field is required."]}, status=status.HTTP_400_BAD_REQUEST
            )

        band = get_object_or_404(Band, id=band_id, studio__in=studios_for_request(request))
        if user.student_profile.studio_id != band.studio_id:
            return Response(
                {"detail": "That band is not in this student's studio."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user.student_profile.bands.add(band)

        return Response({"detail": f"Assigned to {band.name}"})

    @action(detail=True, methods=["post"])
    def remove_from_band(self, request, pk=None):
        """Remove a student user from a band"""
        if request.user.role not in ("admin", "teacher"):
            raise PermissionDenied("Only admins and teachers can change bands.")
        user = self.get_object()
        if user.role != "student" or not hasattr(user, "student_profile"):
            return Response(
                {"detail": "Only students are in bands"}, status=status.HTTP_400_BAD_REQUEST
            )

        band_id = request.data.get("band_id")
        band = get_object_or_404(Band, id=band_id, studio__in=studios_for_request(request))
        user.student_profile.bands.remove(band)

        return Response({"detail": f"Removed from {band.name}"})

    @action(detail=True, methods=["post"])
    def link_family(self, request, pk=None):
        """Link a parent to a student (creates a Family if needed)"""
        if request.user.role != "admin":
            raise PermissionDenied("Only administrators can link families.")
        target_user = self.get_object()  # The student
        parent_id = request.data.get("parent_id")

        if not parent_id:
            return Response(
                {"parent_id": ["This field is required."]}, status=status.HTTP_400_BAD_REQUEST
            )

        parent = get_object_or_404(
            self.get_queryset(), id=parent_id, role="parent"
        )

        if target_user.role != "student" or not hasattr(target_user, "student_profile"):
            return Response(
                {"detail": "Relationships must target a student profile"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check if family already exists for this parent
        family, created = Family.objects.get_or_create(
            primary_parent=parent,
            studio=target_user.student_profile.studio,
            defaults={"billing_email": parent.email},
        )

        target_user.student_profile.family = family
        target_user.student_profile.save()

        return Response({"detail": "Family link created successfully"})

    @action(detail=False, methods=["get", "put", "patch"])
    def me(self, request):
        """Get or update current user"""
        user = request.user
        if request.method == "GET":
            serializer = self.get_serializer(user)
            return Response(serializer.data)

        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=user.pk)
            serializer = self.get_serializer(user, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
            return Response(serializer.data)

    @action(detail=False, methods=["patch"], url_path="personal-studio-cover")
    def personal_studio_cover(self, request):
        """Upload only the authenticated learner or guardian's own cover."""
        from apps.core.personal_cover import normalize_cover

        from apps.core.views.family_access import portal_grants
        if not ((request.user.role == "student" and hasattr(request.user, "student_profile"))
                or (request.user.role == "parent" and portal_grants(request.user).exists())):
            raise PermissionDenied("Only students and authorized family accounts can change their personal studio cover.")
        image = normalize_cover(request.FILES.get("cover_image"))
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            old_name = user.personal_studio_cover.name
            storage = user.personal_studio_cover.storage
            from uuid import uuid4
            user.personal_studio_cover.save(f"{user.pk}/{uuid4().hex}.jpg", image, save=False)
            try:
                user.save(update_fields=["personal_studio_cover"])
            except Exception:
                storage.delete(user.personal_studio_cover.name)
                raise
            if old_name and old_name.startswith(f"personal_studio_covers/{user.pk}/"):
                transaction.on_commit(lambda: storage.delete(old_name), robust=True)
        return Response(self.get_serializer(user).data)

    @action(detail=False, methods=["post"])
    def remove_avatar(self, request):
        """Dedicated action to clear user avatar"""
        user = request.user
        if user.avatar:
            user.avatar = None
            user.save()
        return Response({"detail": "Avatar removed", "avatar": None})

    @action(detail=False, methods=["post"])
    def change_password(self, request):
        """Allow user to change their password"""
        user = request.user
        current_password = request.data.get("current_password")
        new_password = request.data.get("new_password")

        if not current_password or not new_password:
            return Response(
                {"detail": "Both current and new passwords are required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        if not user.check_password(current_password):
            return Response(
                {"detail": "Current password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST
            )

        from apps.auth.two_factor import verify_step_up
        if not verify_step_up(user, request.data.get("otp")):
            return Response({"detail": "Sicherheitscode ungültig oder fehlt."}, status=400)
        user.set_password(new_password)
        user.save()
        from apps.core.security import revoke_user_tokens
        revoke_user_tokens(user)
        return Response({"detail": "Password updated successfully."})

    def create(self, request):
        """Create a new user (Admin only)"""
        # Only admins can create users
        if not request.user.role == "admin":
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        data = request.data
        email = data.get("email")
        role = data.get("role", "student")
        if role == "student":
            return Response(
                {"detail": "Student accounts are created together with student profiles. Set their password in the student profile."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        first_name = data.get("first_name", "")
        last_name = data.get("last_name", "")

        if not email:
            return Response(
                {"email": ["This field is required."]}, status=status.HTTP_400_BAD_REQUEST
            )

        if User.objects.filter(email=email).exists():
            return Response(
                {"email": ["User with this email already exists."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Create user with a generated temporary password
        from django.utils.crypto import get_random_string
        temp_password = get_random_string(length=12)

        user = User.objects.create_user(
            email=email,
            password=temp_password,
            role=role,
            first_name=first_name,
            last_name=last_name,
            is_active=True,
            is_approved=True,  # Users created by admins are approved by default
        )

        try:
            from apps.core.email_utils import send_welcome_email

            send_welcome_email(user.email, user.first_name, temp_password, request=request)
        except Exception as e:
            # Don't fail registration if email fails
            print(f"Failed to trigger welcome email: {e}")

        # Auto-create profile based on role
        try:
            # Find admin's studio (or fallback)
            from apps.core.models import Student, Teacher

            studio = studio_for_request(request)

            if studio:
                if role == "student":
                    Student.objects.create(
                        user=user, studio=studio, instrument="Piano"
                    )  # Default instrument
                elif role == "teacher":
                    Teacher.objects.create(user=user, studio=studio)
        except Exception as e:
            print(f"Error creating profile: {e}")
            # Don't fail the user creation, but log it

        serializer = self.get_serializer(user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def test_imap_connection(self, request):
        """Check admin IMAP settings without retrieving or changing emails."""
        if request.user.role != "admin":
            raise PermissionDenied("Nur Administratoren dürfen IMAP-Einstellungen testen.")

        from apps.core.imap_service import ImapSetupError, check_imap_connection

        prefs = request.user.preferences if isinstance(request.user.preferences, dict) else {}
        saved = prefs.get("technical") if isinstance(prefs.get("technical"), dict) else {}
        payload = request.data if isinstance(request.data, dict) else {}
        config = {
            key: payload.get(key) or saved.get(key)
            for key in ("imap_host", "imap_port", "imap_username", "imap_security", "imap_password")
        }
        try:
            check_imap_connection(config)
        except ImapSetupError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"detail": "IMAP-Verbindung erfolgreich. Postfach-Anmeldung bestätigt."})

    @action(detail=False, methods=["post"])
    def send_test_email(self, request):
        """Send a test email using provided SMTP settings"""
        if request.user.role != "admin":
            raise PermissionDenied("Only admins can send a test email.")
        import traceback

        from django.core.mail import get_connection
        from apps.core.email_policy import is_placeholder_address
        if is_placeholder_address(request.user.email):
            return Response({"detail": "Internal placeholder email address."}, status=status.HTTP_400_BAD_REQUEST)

        print("=" * 60)
        print("Send Test Email Request Started")

        # The browser receives only smtp_password_set, never the password.
        # Use the stored secret when testing an unchanged mailbox configuration.
        prefs = request.user.preferences if isinstance(request.user.preferences, dict) else {}
        saved = prefs.get("technical") if isinstance(prefs.get("technical"), dict) else {}
        smtp_host = request.data.get("smtp_host") or saved.get("smtp_host")
        smtp_port = request.data.get("smtp_port") or saved.get("smtp_port")
        smtp_username = request.data.get("smtp_username") or saved.get("smtp_username")
        smtp_password = request.data.get("smtp_password") or saved.get("smtp_password")
        smtp_use_tls = request.data.get("smtp_use_tls", saved.get("smtp_use_tls", True))
        smtp_from_email = request.data.get("smtp_from_email") or saved.get("smtp_from_email")
        studio = studio_for_request(request)
        if studio is None:
            return Response({"detail": "Kein Studio für diesen Zugang hinterlegt."}, status=status.HTTP_400_BAD_REQUEST)
        smtp_from_name = studio.name

        print(f"SMTP Host: {smtp_host}")
        print(f"SMTP Port: {smtp_port}")
        print(f"SMTP Username: {smtp_username}")
        print(f"SMTP Password: {'*' * len(smtp_password) if smtp_password else 'None'}")
        print(f"SMTP Use TLS: {smtp_use_tls}")
        print(f"SMTP From Email: {smtp_from_email}")
        print(f"SMTP From Name: {smtp_from_name}")

        if not all([smtp_host, smtp_port, smtp_username, smtp_password, smtp_from_email]):
            print("ERROR: Missing required SMTP configuration")
            return Response(
                {"detail": "Missing SMTP configurations"}, status=status.HTTP_400_BAD_REQUEST
            )

        try:
            assert_public_host(str(smtp_host), int(smtp_port))
        except (ValueError, TypeError):
            return Response(
                {"detail": "That SMTP host is not allowed."}, status=status.HTTP_400_BAD_REQUEST
            )

        try:
            # Determine security settings
            use_tls = smtp_use_tls
            use_ssl = False

            # Heuristic: Port 465 is usually SSL/TLS (implicit), 587 is STARTTLS
            if str(smtp_port) == "465":
                use_tls = False
                use_ssl = True
                print("Port 465 detected - using SSL mode")
            elif str(smtp_port) == "587":
                use_tls = True
                use_ssl = False
                print("Port 587 detected - using STARTTLS mode")

            print(f"Final security settings: use_tls={use_tls}, use_ssl={use_ssl}")

            # Create a temporary connection with the provided settings
            print("Creating SMTP connection...")
            connection = get_connection(
                backend="django.core.mail.backends.smtp.EmailBackend",
                host=smtp_host,
                port=int(smtp_port),
                username=smtp_username,
                password=smtp_password,
                use_tls=use_tls,
                use_ssl=use_ssl,
                timeout=10,
            )

            # Test connection by opening it
            print("Testing SMTP connection...")
            try:
                connection.open()
                print("✅ SMTP connection successful!")
                connection.close()
            except Exception as conn_error:
                print(f"❌ SMTP connection failed: {conn_error}")
                print(f"Connection error traceback:\n{traceback.format_exc()}")
                return Response(
                    {"detail": "SMTP connection failed."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            # Use the email utility to send a nice HTML test email
            from django.core.mail import EmailMultiAlternatives
            from email.utils import formataddr

            subject = f"Test Email from {smtp_from_name}"
            text_content = f"""This is a test email from {smtp_from_name}.

If you're receiving this, your email configuration is working correctly!

Best regards,
The {smtp_from_name} Team
"""

            html_content = f"""
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            line-height: 1.6;
            color: #333;
            max-width: 600px;
            margin: 40px auto;
            padding: 20px;
        }}
        .container {{
            background: white;
            border-radius: 12px;
            padding: 40px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
        }}
        .header {{
            text-align: center;
            margin-bottom: 30px;
        }}
        .success {{
            background: #d4edda;
            border: 2px solid #28a745;
            color: #155724;
            padding: 20px;
            border-radius: 8px;
            text-align: center;
            font-weight: 600;
        }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>✅ Test Email Successful!</h1>
        </div>
        <div class="success">
            Your email configuration is working correctly!
        </div>
        <p style="margin-top: 30px; text-align: center; color: #666;">
            This is a test email from <strong>{smtp_from_name}</strong>
        </p>
    </div>
</body>
</html>
"""

            print(f"Sending test email to {request.user.email}...")
            email = EmailMultiAlternatives(
                subject=subject,
                body=text_content,
                from_email=formataddr((smtp_from_name, smtp_from_email)),
                to=[request.user.email],
                connection=connection,
            )
            email.attach_alternative(html_content, "text/html")
            if email.send() != 1:
                raise RuntimeError("SMTP did not accept the message")

            print(f"✅ Test email sent successfully to {request.user.email}")
            print("=" * 60)
            return Response({"detail": f"Test email sent successfully to {request.user.email}"})
        except Exception as e:
            # Print stack trace for debugging if needed, but return error to user
            print(f"❌ Failed to send test email: {e}")
            print(f"Error type: {type(e).__name__}")
            print(f"Full traceback:\n{traceback.format_exc()}")
            print("=" * 60)
            return Response(
                {"detail": "Failed to send email."},
                status=status.HTTP_400_BAD_REQUEST,
            )

    @action(detail=False, methods=["get"])
    def list_all(self, request):
        """List all users associated with admin's studio"""
        if request.user.role != "admin":
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)

        studio = studio_for_request(request)

        if not studio:
            all_users = User.objects.filter(id=request.user.id)
        else:
            # Get users from all profiles linked to this studio
            # Teachers
            teacher_users = User.objects.filter(teacher_profile__studio=studio)
            # Students
            student_users = User.objects.filter(student_profile__studio=studio)
            # Parents (via Families)
            parent_users = User.objects.filter(
                primary_parent_families__studio=studio
            ) | User.objects.filter(secondary_parent_families__studio=studio)
            all_users = (teacher_users | student_users | parent_users).distinct()

        serializer = self.get_serializer(all_users, many=True)
        return Response(serializer.data)


class StudioViewSet(viewsets.ModelViewSet):
    """
    API endpoint for managing studio settings
    Only admins can update studio settings
    """

    serializer_class = StudioSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_queryset(self):
        if self.request.user.role == "parent":
            from apps.core.views.family_access import portal_grants
            qs = Studio.objects.filter(pk__in=portal_grants(self.request.user).values("family__studio_id"))
            pinned = getattr(self.request, "studio", None)
            return qs.filter(pk=pinned.pk) if pinned else qs
        return studios_for_request(self.request)

    def _require_owner(self, studio):
        user = self.request.user
        if user.role != "admin" or studio.owner_id != user.id:
            raise PermissionDenied("Only the studio owner can change studio settings.")

    def perform_create(self, serializer):
        if self.request.user.role != "admin":
            raise PermissionDenied("Only admins can create a studio.")
        serializer.save(owner=self.request.user)

    def update(self, request, *args, **kwargs):
        self._require_owner(self.get_object())
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        self._require_owner(self.get_object())
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        self._require_owner(self.get_object())
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=["get", "put", "patch", "post"])
    def current(self, request):
        """Get, update or create the current context studio"""
        # For MVP, assuming 1 studio per admin
        studio = Studio.objects.filter(owner=request.user).first()

        if request.method == "GET":
            if not studio:
                return Response(
                    {"detail": "No studio found for this user"}, status=status.HTTP_404_NOT_FOUND
                )
            serializer = self.get_serializer(studio)
            return Response(serializer.data)

        # Check permissions for update/create
        if request.user.role != "admin":
            return Response(
                {"detail": "Only admins can manage studio settings"},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not studio:
            # Handle creation via POST/PUT/PATCH if it doesn't exist
            serializer = self.get_serializer(data=request.data)
            if serializer.is_valid():
                serializer.save(owner=request.user)
                return Response(serializer.data, status=status.HTTP_201_CREATED)
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        # Update existing studio
        serializer = self.get_serializer(studio, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    @action(
        detail=False,
        methods=["get"],
        permission_classes=[permissions.AllowAny],
        url_path="by-subdomain/(?P<subdomain>[^/.]+)",
    )
    def by_subdomain(self, request, subdomain=None):
        """Fetch public studio info by subdomain"""
        studio = get_object_or_404(Studio, subdomain=subdomain, is_active=True)
        serializer = self.get_serializer(studio)
        # Filter out sensitive info if necessary, but for now StudioSerializer is okay
        return Response(serializer.data)

    @action(
        detail=False,
        methods=["get"],
        permission_classes=[permissions.AllowAny],
        url_path="by-subdomain/(?P<subdomain>[^/.]+)/teachers",
    )
    def teachers(self, request, subdomain=None):
        """Fetch public teachers list for a studio"""
        studio = get_object_or_404(Studio, subdomain=subdomain, is_active=True)
        teachers = Teacher.objects.filter(studio=studio, is_active=True)
        serializer = PublicTeacherSerializer(teachers, many=True, context={"request": request})
        return Response(serializer.data)


class TeacherViewSet(viewsets.ModelViewSet):
    """
    API endpoint for Admin teacher management
    """

    serializer_class = TeacherSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.request.user.role in ("admin", "teacher"):
            return TeacherSerializer
        return PublicTeacherSerializer

    @action(detail=False, methods=["post"], url_path="solo-mode")
    def solo_mode(self, request):
        """Let the studio owner teach under their existing admin login.

        Enabling may create an owner-linked teacher profile or explicitly claim
        an existing profile. It never deletes accounts or reassigns lessons.
        """
        from django.db import transaction

        studio = studio_for_request(request)
        if request.user.role != "admin" or studio is None or studio.owner_id != request.user.id:
            raise PermissionDenied("Only the studio owner can configure individual teaching.")

        enabled = request.data.get("enabled")
        if not isinstance(enabled, bool):
            return Response({"enabled": ["Expected true or false."]}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            owner_teacher = Teacher.objects.filter(user=request.user).first()
            if owner_teacher is not None and owner_teacher.studio_id != studio.id:
                return Response(
                    {"detail": "Your account already has a teacher profile in another studio."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if enabled:
                existing_teacher_id = request.data.get("teacher_id")
                if existing_teacher_id:
                    candidate = get_object_or_404(
                        Teacher.objects.select_related("user"), pk=existing_teacher_id, studio=studio
                    )
                    if owner_teacher is not None and owner_teacher.pk != candidate.pk:
                        return Response(
                            {"detail": "Your account already has a different teacher profile."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    if candidate.user_id != request.user.pk:
                        # Reassigning another person's teacher record is prohibited.
                        own_name = request.user.get_full_name().strip().casefold()
                        candidate_name = candidate.user.get_full_name().strip().casefold()
                        if not own_name or own_name != candidate_name:
                            return Response(
                                {"detail": "Only a teacher profile bearing your own name can be taken over."},
                                status=status.HTTP_400_BAD_REQUEST,
                            )
                        candidate.user = request.user
                        candidate.save(update_fields=["user"])
                    owner_teacher = candidate
                elif owner_teacher is None:
                    owner_teacher = Teacher.objects.create(user=request.user, studio=studio)

            studio_settings = dict(studio.settings or {})
            studio_settings["solo_teacher_mode"] = enabled
            studio.settings = studio_settings
            studio.save(update_fields=["settings"])

        return Response({
            "solo_teacher_mode": enabled,
            "teacher_id": str(owner_teacher.pk) if owner_teacher else None,
        })

    def get_queryset(self):
        return Teacher.objects.filter(studio__in=studios_for_request(self.request)).select_related(
            "user", "studio"
        )

    def _require_manager(self):
        if self.request.user.role not in ("admin", "teacher"):
            raise PermissionDenied("Only admins and teachers can change instructor records.")

    def create(self, request, *args, **kwargs):
        self._require_manager()
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        self._require_manager()
        teacher = self.get_object()
        if request.user.role == "teacher" and teacher.user_id != request.user.id:
            raise PermissionDenied("Teachers can only edit their own profile.")
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        self._require_manager()
        teacher = self.get_object()
        if request.user.role == "teacher" and teacher.user_id != request.user.id:
            raise PermissionDenied("Teachers can only edit their own profile.")
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        if request.user.role != "admin":
            raise PermissionDenied("Only admins can delete instructor records.")
        return super().destroy(request, *args, **kwargs)


class StudentViewSet(viewsets.ModelViewSet):
    """
    API endpoint for Admin student management
    """

    serializer_class = StudentSerializer
    permission_classes = [AdminOnlyPermission]

    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["user__email", "user__first_name", "user__last_name", "instrument"]
    ordering_fields = ["user__last_name", "created_at"]
    ordering = ["user__last_name"]

    def get_queryset(self):
        user = self.request.user
        queryset = Student.objects.filter(studio__in=studios_for_request(self.request))
        if user.role == "teacher":
            queryset = queryset.filter(user__role="student")
        elif user.role == "student" and hasattr(user, "student_profile"):
            queryset = queryset.filter(id=user.student_profile.id)
        elif user.role == "parent":
            queryset = queryset.filter(
                models.Q(family__primary_parent=user) | models.Q(family__secondary_parent=user)
            )
        elif user.role != "admin":
            queryset = Student.objects.none()

        # Lists used by operational selectors exclude inactive pupils by default.
        if self.action == "list" and (self.request.query_params.get("include_inactive") != "true" or user.role not in ("admin", "teacher")):
            queryset = queryset.filter(is_active=True)
        # Apply Manual Filters
        instrument = self.request.query_params.get("instrument")
        if instrument and instrument != "all":
            queryset = queryset.filter(instrument__iexact=instrument)

        teacher_id = self.request.query_params.get("teacher_id")
        if teacher_id:
            queryset = queryset.filter(primary_teacher_id=teacher_id)

        return queryset

    @action(detail=False, methods=["get"])
    def stats(self, request):
        """Get roster metrics for the current user's scope"""
        queryset = self.get_queryset()

        total_students = queryset.count()
        active_students = queryset.filter(is_active=True).count()
        unassigned_students = queryset.filter(primary_teacher__isnull=True).count()

        return Response(
            {
                "total_students": total_students,
                "active_students": active_students,
                "unassigned_students": unassigned_students,
            }
        )


class ReportsExportView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _get_report_data(self, report_type, user):  # noqa: C901
        """Return (headers, rows, records) for any report type.

        headers  – list of column names (for CSV)
        rows     – list of lists (for CSV)
        records  – list of dicts (for JSON / Excel)
        """
        headers, rows, records = [], [], []

        # Robust Studio Lookup
        from apps.core.models import Studio

        studios = studios_for_request(self.request) if user.role == "admin" else Studio.objects.none()
        studio = studios.first()

        if report_type == "financial":
            headers = ["date", "description", "category", "amount", "status"]
            from apps.billing.models import Invoice

            if studio:
                try:
                    invoices = Invoice.objects.filter(studio=studio).select_related(
                        "student__user", "band"
                    )
                    for inv in invoices:
                        bill_to = (
                            inv.student.user.get_full_name()
                            if inv.student
                            else (inv.band.name if inv.band else "Unknown")
                        )
                        row = [
                            str(inv.created_at.date()),
                            f"Invoice {inv.invoice_number} - {bill_to}",
                            "Tuition" if inv.student else "Band/Group",
                            str(inv.total_amount),
                            inv.status.title(),
                        ]
                        rows.append(row)
                        records.append(dict(zip(headers, row)))
                except Exception as e:
                    rows.append(["Error generating report", str(e)])

        elif report_type == "students":
            headers = ["name", "email", "instrument", "status", "phone", "enrollment_date"]
            from apps.core.models import Student

            if studio:
                students = Student.objects.filter(studio=studio).select_related("user")
                for s in students:
                    row = [
                        s.user.get_full_name(),
                        s.user.email,
                        s.instrument or "",
                        "Active" if s.is_active else "Inactive",
                        s.user.phone or "",
                        str(s.enrollment_date) if s.enrollment_date else "",
                    ]
                    rows.append(row)
                    records.append(dict(zip(headers, row)))

        elif report_type == "teachers":
            headers = ["name", "email", "specialties", "hourly_rate", "status"]
            from apps.core.models import Teacher

            if studio:
                teachers = Teacher.objects.filter(studio=studio).select_related("user")
                for t in teachers:
                    row = [
                        t.user.get_full_name(),
                        t.user.email,
                        ", ".join(t.specialties) if t.specialties else "",
                        str(t.hourly_rate) if t.hourly_rate else "",
                        "Active" if t.is_active else "Inactive",
                    ]
                    rows.append(row)
                    records.append(dict(zip(headers, row)))

        elif report_type == "users":
            headers = ["name", "email", "role", "date_joined", "last_login"]
            from django.db.models import Q

            if studio:
                target_users = User.objects.filter(
                    Q(student_profile__studio=studio)
                    | Q(teacher_profile__studio=studio)
                    | Q(id=user.id)
                ).distinct()
                for u in target_users:
                    row = [
                        u.get_full_name(),
                        u.email,
                        u.role.title(),
                        str(u.created_at.date()),
                        str(u.last_login.date()) if u.last_login else "Never",
                    ]
                    rows.append(row)
                    records.append(dict(zip(headers, row)))

        elif report_type == "attendance":
            headers = ["student", "total", "attended", "cancelled", "percentage"]
            from django.db.models import Count, Q

            if studio:
                # Group by student and count lesson statuses
                from apps.core.models import Student

                student_stats = (
                    Student.objects.filter(studio=studio)
                    .annotate(
                        total_count=Count("lessons"),
                        attended_count=Count("lessons", filter=Q(lessons__status="completed")),
                        cancelled_count=Count("lessons", filter=Q(lessons__status="cancelled")),
                    )
                    .select_related("user")
                )

                for s in student_stats:
                    percentage = (
                        f"{(s.attended_count / s.total_count * 100):.1f}%"
                        if s.total_count > 0
                        else "0.0%"
                    )
                    row = [
                        s.user.get_full_name(),
                        s.total_count,
                        s.attended_count,
                        s.cancelled_count,
                        percentage,
                    ]
                    rows.append(row)
                    records.append(dict(zip(headers, row)))

        elif report_type == "student-progress":
            headers = ["student", "goal", "status", "progress", "target_date"]
            from apps.lessons.models import StudentGoal

            legacy_goals = StudentGoal.objects.filter(legacy=True, is_private=False)
            goals = legacy_goals.none()
            if studio:
                goals = legacy_goals.filter(student__studio=studio).select_related(
                    "student__user"
                )
            elif hasattr(user, "teacher_profile"):
                goals = legacy_goals.filter(teacher=user.teacher_profile).select_related(
                    "student__user"
                )

            for goal in goals:
                st_name = goal.student.user.get_full_name() if goal.student else "Unknown"
                row = [
                    st_name,
                    goal.title,
                    goal.status.title(),
                    f"{goal.progress_percentage}%",
                    str(goal.target_date) if goal.target_date else "",
                ]
                rows.append(row)
                records.append(dict(zip(headers, row)))

        return headers, rows, records

    def get(self, request):
        report_type = request.query_params.get("type", "")
        export_format = request.query_params.get("format", "csv").lower()
        user = request.user

        headers, rows, records = self._get_report_data(report_type, user)

        if export_format == "json":
            return JsonResponse(records, safe=False)

        # Default: CSV
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = f'attachment; filename="{report_type}_report.csv"'
        writer = csv.writer(response)
        if headers:
            # Write a human-friendly header row (Title Case)
            writer.writerow([h.replace("_", " ").title() for h in headers])
        if rows:
            writer.writerows(rows)
        elif not headers:
            writer.writerow(["Error", "Invalid report type"])
        return response
