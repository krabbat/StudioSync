from django.core.exceptions import ValidationError as DjangoValidationError
from django.contrib.auth.password_validation import validate_password
from django.db import models, transaction

from rest_framework import filters, permissions, status, viewsets
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.core.models import Family, FamilyAccess, Student, Teacher, TeachingContract
from apps.core.tenancy import studio_for_request, studios_for_request
from apps.students.serializers import (
    StudentCreateUpdateSerializer,
    StudentDetailSerializer,
    StudentListSerializer,
    TeachingContractSerializer,
)
from apps.students.serializers_family import FamilySerializer
from apps.billing.models import StudentBillingProfile
from apps.billing.serializers import StudentBillingProfileSerializer


class StudentViewSet(viewsets.ModelViewSet):
    """
    API endpoints for managing students
    """

    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["user__first_name", "user__last_name", "instrument"]
    ordering_fields = ["user__last_name", "enrollment_date"]
    ordering = ["user__last_name"]

    def get_serializer_class(self):
        if self.action == "list":
            return StudentListSerializer
        if self.action in ["create", "update", "partial_update"]:
            return StudentCreateUpdateSerializer
        return StudentDetailSerializer

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        # Roll back user creation if the student profile or response serialization fails.
        return super().create(request, *args, **kwargs)

    def get_queryset(self):
        user = self.request.user
        queryset = Student.objects.select_related("user", "primary_teacher__user", "family").filter(
            user__role="student", studio__in=studios_for_request(self.request)
        )

        if self.action == "list":
            if self.request.query_params.get("include_inactive") != "true" or user.role not in ("admin", "teacher"):
                queryset = queryset.filter(is_active=True)
        if user.role == "admin":
            return queryset

        if user.role == "teacher" and hasattr(user, "teacher_profile"):
            return queryset.filter(primary_teacher=user.teacher_profile)

        # Guardians use the explicitly scoped family portal, never this management API.
        if user.role == "student" and hasattr(user, "student_profile"):
            return queryset.filter(id=user.student_profile.id)

        return queryset.none()

    def update(self, request, *args, **kwargs):
        # Students may edit only their own personal fields. They must never
        # change teacher assignment, enrollment data, activity or contract data.
        if request.user.role == "student":
            student = self.get_object()
            if student.user_id != request.user.id:
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied("Nur das eigene Profil darf bearbeitet werden.")
            personal_fields = {
                "first_name", "last_name", "email", "phone", "birth_date",
                "address_line1", "postal_code", "city",
                "emergency_contact_name", "emergency_contact_phone", "emergency_contact_first_name", "emergency_contact_last_name", "contact_email",
            }
            if set(request.data.keys()) - personal_fields:
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied("Dieses Feld kann nicht selbst bearbeitet werden.")
        elif request.user.role not in ("admin", "teacher"):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Keine Berechtigung zum Bearbeiten von Schülerdaten.")
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        if request.user.role != "admin":
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Nur Administratoren dürfen Schülerprofile löschen.")
        return super().destroy(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        if request.user.role == "student" and instance.user_id != request.user.id:
            serializer = StudentListSerializer(instance, context={"request": request})
            return Response(serializer.data)
        return super().retrieve(request, *args, **kwargs)


    @action(detail=True, methods=["get", "put"], url_path="billing-profile")
    def billing_profile(self, request, pk=None):
        """Administrators manage billing; pupils can read explicitly assigned own details."""
        student = self.get_object()
        profile = StudentBillingProfile.objects.filter(student=student).first()
        actor = request.user
        if actor.role != "admin":
            # Never grant access based on a pupil-editable contact address or date of birth.
            # The login address and billing recipient are assigned separately by the admin.
            family = student.family
            shared_billing = family and not family.individual_billing and not family.archived_at
            from apps.core.email_policy import is_placeholder_address
            if (request.method != "GET" or actor.role != "student" or actor.pk != student.user_id
                    or shared_billing or not profile or not profile.recipient_email
                    or is_placeholder_address(actor.email)
                    or profile.recipient_email.strip().casefold() != actor.email.strip().casefold()
                    or not profile.recipient_name.strip()
                    or profile.recipient_name.strip().casefold() != actor.get_full_name().strip().casefold()):
                raise PermissionDenied("Rechnungsdaten sind nur für den hinterlegten Rechnungsempfänger verfügbar.")
        if request.method == "GET":
            # No implicit copying of the student's email into billing data.
            return Response(StudentBillingProfileSerializer(
                profile or StudentBillingProfile(student=student)
            ).data)

        serializer = StudentBillingProfileSerializer(instance=profile, data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            serializer.save(student=student)
        return Response(serializer.data)

    @action(detail=True, methods=["get", "put", "post"], url_path="block-billing")
    def block_billing(self, request, pk=None):
        if request.user.role != "admin":
            raise PermissionDenied("Nur Administratoren dürfen Blockabrechnungen verwalten.")
        from apps.billing.block_billing import block_status, save_plan, reset_block
        student = self.get_object()
        if request.method == "PUT":
            return Response(save_plan(student, request.data))
        if request.method == "POST":
            if request.data.get("action") != "reset":
                raise ValidationError("Unbekannte Aktion.")
            return Response(reset_block(student, request.user))
        return Response(block_status(student))

    @action(detail=True, methods=["get", "put", "patch"], url_path="contract")
    def contract(self, request, pk=None):
        """Financial contracts and the dates of former pupils are independent."""
        from rest_framework import serializers
        from apps.students.contract_dates import expired, today

        student = self.get_object()
        actor = request.user
        is_admin = actor.role == "admin"
        is_owner = actor.role == "student" and student.user_id == actor.id
        if not (is_admin or is_owner):
            raise PermissionDenied("Keine Berechtigung zum Zugriff auf diesen Vertrag.")

        def response(student, contract):
            historical = student.alumni_imports.exists()
            return Response({
                "contract": TeachingContractSerializer(contract).data if contract else None,
                "contract_start_date": contract.contract_start_date if contract else (
                    student.enrollment_date if historical else None),
                "contract_end_date": student.contract_end_date,
                "has_alumni_history": historical,
                "enrollment_date": student.enrollment_date,
                "is_active": student.is_active,
            })

        if request.method == "GET":
            return response(student, TeachingContract.objects.filter(student=student).first())
        if not is_admin:
            raise PermissionDenied("Vertragsdaten dürfen nur Administratoren ändern.")

        with transaction.atomic():
            student = Student.objects.select_for_update().get(pk=student.pk)
            contract = TeachingContract.objects.select_for_update().filter(student=student).first()
            end = student.contract_end_date
            if "contract_end_date" in request.data:
                end = serializers.DateField(allow_null=True).run_validation(request.data["contract_end_date"])
            if request.method == "PATCH":
                # Historic date-only records must not create artificial fees or quotas.
                if contract or not student.alumni_imports.exists():
                    raise ValidationError("Bitte den vollständigen Vertrag bearbeiten.")
                if set(request.data) - {"contract_start_date", "contract_end_date"}:
                    raise ValidationError("Nur Beginn und Ende des Unterrichts bearbeiten.")
                start = serializers.DateField().run_validation(
                    request.data.get("contract_start_date", student.enrollment_date))
                if start > today():
                    raise ValidationError({"contract_start_date": "Historischer Beginn liegt in der Zukunft."})
            else:
                serializer = TeachingContractSerializer(instance=contract, data=request.data)
                serializer.is_valid(raise_exception=True)
                start = serializer.validated_data["contract_start_date"]
            if end is not None and end < start:
                raise ValidationError({"contract_end_date": "Vertragsende darf nicht vor dem Vertragsbeginn liegen."})
            fields = ["contract_end_date", "updated_at"]
            student.contract_end_date = end
            if request.method == "PATCH":
                student.enrollment_date = start
                fields.append("enrollment_date")
            if expired(end) and student.is_active:
                student.is_active = False
                fields.append("is_active")
            student.save(update_fields=fields)
            if request.method == "PUT":
                contract = serializer.save(student=student)
            return response(student, contract)

    @action(detail=True, methods=["get", "post"], url_path="contract-documents")
    def contract_documents(self, request, pk=None):
        """Generate or finalize a private document; never change tuition terms."""
        from apps.students import contract_documents as docs
        student = self.get_object()
        if request.method == "GET" and docs.is_student_reader(request, student):
            return Response(docs.student_document_list(student), headers={"Cache-Control": "private, no-store"})
        docs.require_owner(request, student)
        if request.method == "GET":
            response = Response(docs.document_list(student))
        elif request.data.get("action") == "preview":
            response = docs.preview(request, student)
        elif request.data.get("action") == "sign":
            response = docs.finalize(request, student)
        else:
            raise ValidationError("Unbekannte Vertragsaktion.")
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=True, methods=["get", "put"], url_path="contract-terms")
    def contract_terms(self, request, pk=None):
        """One approved AGB PDF per studio, with a copy in every signed archive."""
        from apps.students import contract_documents as docs
        from apps.core.models import StudioContractTerms
        from rest_framework.exceptions import NotFound
        student = self.get_object()
        if not (request.method == "GET" and docs.is_student_reader(request, student)):
            docs.require_owner(request, student)
        if request.method == "PUT":
            return docs.upload_terms(request, student)
        terms = StudioContractTerms.objects.filter(studio_id=student.studio_id).first()
        if not terms:
            raise NotFound("Keine AGB-PDF hinterlegt.")
        return docs.download_pdf(terms.pdf, "terms")

    @action(detail=True, methods=["get", "post"],
            url_path=r"contract-documents/(?P<document_id>[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/(?P<kind>contract|withdrawal|terms|send)")
    def contract_document(self, request, pk=None, document_id=None, kind=None):
        from apps.students import contract_documents as docs
        from apps.core.models import TeachingContractDocument
        from django.shortcuts import get_object_or_404
        student = self.get_object()
        student_reader = request.method == "GET" and docs.is_student_reader(request, student)
        if not student_reader:
            docs.require_owner(request, student)
        document = get_object_or_404(TeachingContractDocument, pk=document_id, student=student)
        if student_reader and (kind not in docs.PDF_FIELDS or not docs.student_document_visible(document)):
            raise PermissionDenied("Kein Zugriff auf dieses Vertragsdokument.")
        if request.method == "POST" and kind == "send":
            return docs.send_document(request, student, document)
        if request.method == "GET" and kind in docs.PDF_FIELDS:
            return docs.download_pdf(getattr(document, docs.PDF_FIELDS[kind]), kind)
        return Response({"detail": "Unbekannte Vertragsaktion."}, status=400)

    @action(detail=True, methods=["get", "put"], url_path="contract-travel")
    def contract_travel(self, request, pk=None):
        from apps.students.travel_contract import TravelContractSerializer, travel_contract_data
        from apps.billing.travel_billing import record_terms, duplicate_payers, sync_journeys, midnight
        from apps.core.models import Studio
        from django.utils import timezone

        student = self.get_object()
        actor = request.user
        is_admin = actor.role == "admin"
        is_owner = actor.role == "student" and student.user_id == actor.id
        if not (is_admin or is_owner):
            raise PermissionDenied()
        if request.method == "GET":
            contract = TeachingContract.objects.filter(student=student).first()
            return Response(travel_contract_data(contract, student) if contract else None)
        if not is_admin:
            raise PermissionDenied()
        with transaction.atomic():
            Studio.objects.select_for_update().get(pk=student.studio_id)
            student = Student.objects.select_for_update().get(pk=student.pk)
            contract = TeachingContract.objects.select_for_update().filter(student=student).first()
            if contract is None:
                raise ValidationError("Zuerst muss ein Vertrag hinterlegt sein.")
            serializer = TravelContractSerializer(contract, data=request.data)
            serializer.is_valid(raise_exception=True)
            from datetime import date
            effective = max(timezone.now(), midnight(max(contract.contract_start_date, date(contract.contract_year_start.year, 1, 1))))
            if serializer.validated_data["travel_enabled"] and duplicate_payers(student, effective):
                raise ValidationError({"code": "duplicate_travel_payer", "detail": "Am Unterrichtsort ist bereits ein Fahrtkostenvertrag aktiviert."})
            sync_journeys(student.studio_id, timezone.localdate())
            contract = serializer.save()
            record_terms(contract)
            return Response(travel_contract_data(contract, student))

    @action(detail=True, methods=["get", "post"], url_path="travel-account")
    def travel_account(self, request, pk=None):
        """Admin-only actual travel review and manual draft settlement."""
        from datetime import date
        from rest_framework import serializers
        from apps.core.models import Studio
        from apps.billing.payment_status import berlin_today
        from apps.billing.travel_billing import (
            account_payload, add_manual_journey, ledger_balance, set_journey, settle, sync_journeys,
        )
        if request.user.role != "admin":
            raise PermissionDenied()
        student = self.get_object()
        source = request.data if request.method == "POST" else request.query_params
        cutoff = serializers.DateField().run_validation(source.get("through", berlin_today().isoformat()))
        if cutoff > berlin_today():
            raise ValidationError({"through": "Stichtag darf nicht in der Zukunft liegen."})
        if request.method == "GET":
            return Response(account_payload(student, cutoff))
        with transaction.atomic():
            Studio.objects.select_for_update().get(pk=student.studio_id)
            student = Student.objects.select_for_update().get(pk=student.pk)
            sync_journeys(student.studio_id, cutoff)
            action_name = source.get("action")
            note = serializers.CharField(allow_blank=True, max_length=1000).run_validation(source.get("note", ""))
            invoice = None
            if action_name == "resolve":
                row_id = serializers.IntegerField(min_value=1).run_validation(source.get("id"))
                set_journey(student, row_id, source.get("state"), note)
            elif action_name == "add":
                day = serializers.DateField().run_validation(source.get("day"))
                if not date(cutoff.year, 1, 1) <= day <= cutoff:
                    raise ValidationError({"day": "Fahrt liegt außerhalb des ausgewählten Zeitraums."})
                token = serializers.UUIDField().run_validation(source["token"]) if source.get("token") else None
                add_manual_journey(student, day, note, token)
            elif action_name == "settle":
                if student.contract_end_date and cutoff.year == student.contract_end_date.year:
                    cutoff = min(cutoff, student.contract_end_date)
                if "expected_balance" in source:
                    expected = serializers.DecimalField(max_digits=10, decimal_places=2).run_validation(source["expected_balance"])
                    if expected != ledger_balance(student, cutoff)["balance"]:
                        raise ValidationError({"code": "travel_balance_changed"})
                invoice = settle(student, cutoff, "manual")
            elif action_name != "refresh":
                raise ValidationError({"action": "Unbekannte Aktion."})
            result = account_payload(student, cutoff)
            result["invoice"] = str(invoice.pk) if invoice else None
            result["invoice_number"] = invoice.invoice_number if invoice else None
            return Response(result)

    @action(detail=True, methods=["post"], url_path="lesson-history")
    @transaction.atomic
    def lesson_history(self, request, pk=None):
        """Set the lifetime total and optionally correct the original contract start."""
        if request.user.role != "admin":
            raise PermissionDenied("Nur Administratoren dürfen die Gesamtstundenzahl ändern.")
        from rest_framework import serializers
        from django.utils import timezone
        from apps.students.lesson_history import completed_lessons, history_response

        student = Student.objects.select_for_update().get(pk=self.get_object().pk)
        contract = TeachingContract.objects.select_for_update().filter(student=student).first()
        if not contract:
            raise ValidationError("Für die Gesamtstundenzahl ist ein Vertrag erforderlich.")
        total = serializers.IntegerField(min_value=0, max_value=999999).run_validation(
            request.data.get("shared_lessons_total")
        )
        start = contract.contract_start_date
        if "contract_start_date" in request.data:
            start = serializers.DateField().run_validation(request.data["contract_start_date"])
            if start > timezone.localdate():
                raise ValidationError({"contract_start_date": "Der erste Unterrichtstermin darf nicht in der Zukunft liegen."})
            if student.contract_end_date is not None and student.contract_end_date < start:
                raise ValidationError({"contract_start_date": "Vertragsbeginn liegt nach dem Vertragsende."})
            # Do not change the independently configured annual quota period.
            contract.contract_start_date = start
            contract.save(update_fields=["contract_start_date", "updated_at"])
        student.shared_lessons_delta = total - completed_lessons(student, start)
        student.save(update_fields=["shared_lessons_delta", "updated_at"])
        return Response(history_response(student))

    @action(detail=True, methods=["get", "post"], url_path="lesson-account")
    def lesson_account(self, request, pk=None):
        """Current or selected contract-year overview and administrator corrections."""
        from rest_framework.exceptions import PermissionDenied
        from apps.students.lesson_account import lesson_account_response, apply_lesson_account_change

        student = self.get_object()
        actor = request.user
        is_admin = actor.role == "admin"
        is_owner = actor.role == "student" and student.user_id == actor.id

        if not (is_admin or is_owner):
            raise PermissionDenied("Keine Berechtigung für diese Unterrichtsübersicht.")
        if request.method == "POST":
            if not is_admin:
                raise PermissionDenied("Nur Administratoren dürfen Unterrichtskonten ändern.")
            apply_lesson_account_change(student, actor, request.data)

        result = lesson_account_response(
            student,
            request.data.get("year_start") if request.method == "POST" else request.query_params.get("year_start"),
        )
        if not is_admin:
            result.pop("quota_reason", None)
            for key in ("entries", "adjustments", "manual_absences"):
                for row in result.get(key, []):
                    row.pop("reason", None)
                    row.pop("comment", None)
        return Response(result)

    @action(detail=False, methods=["get"], url_path="instruments")
    def instruments(self, request):
        """Return sorted unique instrument list: studio curated list + instruments used by existing students."""
        # 1. Instruments already assigned to students
        student_instruments = (
            self.get_queryset()
            .exclude(instrument="")
            .exclude(instrument__isnull=True)
            .values_list("instrument", flat=True)
            .distinct()
        )

        # 2. Curated list stored in studio settings
        curated: list = []
        studio = studio_for_request(request)
        if studio and isinstance(studio.settings, dict):
            curated = studio.settings.get("instruments", [])

        merged = sorted(
            {i.strip().title() for i in list(student_instruments) + curated if i and i.strip()}
        )
        return Response(merged)

    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request):
        """Return aggregate stats for the students the current user can access."""
        qs = self.get_queryset()
        total = qs.count()
        active = qs.filter(is_active=True).count()
        unassigned = qs.filter(primary_teacher__isnull=True, is_active=True).count()
        from .prospects import prospects_for_request
        prospects = prospects_for_request(request)
        return Response(
            {
                "total_students": total,
                "active_students": active,
                "unassigned_students": unassigned,
                "inquiries": prospects.filter(status="inquiry").count(),
                "trial_students": prospects.filter(status="trial").count(),
            }
        )

    @action(detail=True, methods=["post"], url_path="set-login-email")
    @transaction.atomic
    def set_login_email(self, request, pk=None):
        """Change only the login identity of an existing enabled pupil account."""
        if request.user.role != "admin":
            raise PermissionDenied()
        student = self.get_object()
        from apps.core.international_email import InternationalEmailField
        from apps.core.email_policy import is_placeholder_address
        from apps.core.models import User
        from django.db import IntegrityError

        account = User.objects.select_for_update().get(pk=student.user_id)
        if not (account.is_active and account.is_approved and account.has_usable_password()):
            raise ValidationError({"code": "login_not_ready"})
        login = InternationalEmailField().run_validation(request.data.get("login_email", ""))
        if is_placeholder_address(login) or User.objects.filter(email__iexact=login).exclude(pk=account.pk).exists():
            raise ValidationError({"code": "email_unavailable"})
        account.email = login
        try:
            with transaction.atomic():
                account.save(update_fields=["email"])
        except IntegrityError:
            raise ValidationError({"code": "email_unavailable"})
        student.user = account
        return Response(StudentDetailSerializer(student, context=self.get_serializer_context()).data)

    @action(detail=True, methods=["post"], url_path="set-password")
    def set_password(self, request, pk=None):
        """Activate the existing pupil's account; never create another account."""
        if request.user.role != "admin":
            return Response({"detail": "Only administrators can set student passwords."},
                            status=status.HTTP_403_FORBIDDEN)
        student = self.get_object()
        password = request.data.get("password")
        if not isinstance(password, str) or not password:
            return Response({"password": ["A password is required."]},
                            status=status.HTTP_400_BAD_REQUEST)
        if password != request.data.get("confirm_password"):
            return Response({"confirm_password": ["Passwords do not match."]},
                            status=status.HTTP_400_BAD_REQUEST)
        from apps.core.international_email import InternationalEmailField
        from apps.core.models import User
        login = request.data.get("login_email") or student.user.email
        login = InternationalEmailField().run_validation(login)
        if login.casefold().endswith(".invalid") or User.objects.filter(email__iexact=login).exclude(pk=student.user_id).exists():
            raise ValidationError({"code":"email_unavailable"})
        try:
            validate_password(password, user=student.user)
        except DjangoValidationError as error:
            return Response({"password": error.messages}, status=status.HTTP_400_BAD_REQUEST)

        account = student.user
        if not account.is_active:
            return Response({"detail": "The student account is inactive."},
                            status=status.HTTP_400_BAD_REQUEST)
        account.email = login
        account.set_password(password)
        account.is_approved = True
        account.save(update_fields=["email","password", "is_approved"])
        return Response({"detail": "Student login is ready."})

    def perform_create(self, serializer):
        user = self.request.user
        if user.role != "admin":
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied("Only admins can create students.")
        studio = studio_for_request(self.request)
        if studio is None:
            from rest_framework.exceptions import ValidationError

            raise ValidationError("No studio is associated with this account.")
        # In individual-teacher mode, new students belong to the owner by default.
        # An explicit teacher choice (including null) always takes precedence.
        extra = {"studio": studio}
        if "primary_teacher" not in self.request.data and (studio.settings or {}).get("solo_teacher_mode"):
            owner_teacher = Teacher.objects.filter(
                studio=studio, user=studio.owner, is_active=True
            ).first()
            if owner_teacher:
                extra["primary_teacher"] = owner_teacher
        serializer.save(**extra)


class FamilyViewSet(viewsets.ModelViewSet):
    """
    API endpoints for managing families
    """

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = FamilySerializer
    filter_backends = [filters.SearchFilter]
    search_fields = ["name", "primary_parent__last_name", "primary_parent__email", "students__user__last_name"]
    pagination_class = None

    def get_queryset(self):
        user = self.request.user
        queryset = Family.objects.select_related(
            "primary_parent", "secondary_parent"
        ).prefetch_related("students__user", "students__teaching_contract").filter(studio__in=studios_for_request(self.request)).order_by("name", "id")
        if user.role == "admin":
            return queryset.filter(archived_at__isnull=True)
        # Expanded profiles contain private billing and contact data. Only admins
        # may access this management API; existing account relationships remain intact.
        return queryset.none()

    def _require_manager(self):
        if self.request.user.role != "admin":
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied("Nur Administratoren dürfen Familien bearbeiten.")

    def create(self, request, *args, **kwargs):
        self._require_manager()
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        studio = studio_for_request(self.request)
        if studio is None:
            from rest_framework.exceptions import ValidationError

            raise ValidationError("No studio is associated with this account.")
        serializer.save(studio=studio)

    def update(self, request, *args, **kwargs):
        self._require_manager()
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        self._require_manager()
        return super().partial_update(request, *args, **kwargs)

    @action(detail=True, methods=["get"], url_path="available-students")
    def available_students(self, request, pk=None):
        self._require_manager()
        family = self.get_object()
        rows = Student.objects.filter(studio=family.studio, user__role="student",
            family__isnull=True).select_related("user").order_by("user__last_name", "user__first_name")
        return Response([{"id": str(s.pk), "name": s.user.get_full_name(), "instrument": s.instrument} for s in rows])

    @action(detail=True, methods=["get"], url_path="member-data")
    def member_data(self, request, pk=None):
        """Explicit import candidates from assigned students only."""
        self._require_manager()
        family = self.get_object()
        result = []
        for student in family.students.select_related("user", "billing_profile").filter(studio=family.studio):
            profile = getattr(student, "billing_profile", None)
            contacts = []
            if student.emergency_contact_name:
                contacts.append({"name": student.emergency_contact_name, "first_name": student.emergency_contact_first_name, "last_name": student.emergency_contact_last_name, "relation": "",
                    "phone": student.emergency_contact_phone, "email": ""})
            for guardian in student.additional_guardians:
                contacts.append({
                    "name": " ".join((guardian["first_name"], guardian["last_name"])),
                    "first_name": guardian["first_name"], "last_name": guardian["last_name"],
                    "relation": "", "phone": guardian["phone"], "email": guardian.get("email", ""),
                })
            billing = None
            if profile:
                billing = StudentBillingProfileSerializer(profile).data
            guardian_sources = []
            for index, contact in enumerate(contacts):
                email = contact["email"]
                if email.casefold().endswith(".invalid"):
                    email = ""
                guardian_sources.append({
                    "id": f"{student.pk}:guardian:{index}",
                    "name": contact["name"],
                    "billing": {
                        "recipient_name": contact["name"],
                        "recipient_email": email,
                        "payment_method": billing["payment_method"] if billing else "",
                    },
                })
            # A family member may also be a guardian. Export their own contact
            # details separately from the emergency contacts stored for them.
            email = (student.contact_email or "").strip()
            if email.casefold().endswith(".invalid"):
                email = ""
            person = {"name": student.user.get_full_name(),
                      "first_name": student.user.first_name, "last_name": student.user.last_name,
                      "relation": "", "email": email, "phone": student.user.phone or ""}
            result.append({"id": str(student.pk), "name": student.user.get_full_name(),
                           "person": person, "contacts": contacts, "billing": billing,
                           "guardian_sources": guardian_sources})
        return Response(result)

    @action(detail=True, methods=["put"], url_path="members")
    @transaction.atomic
    def members(self, request, pk=None):
        self._require_manager()
        family = Family.objects.select_for_update().get(pk=self.get_object().pk)
        ids = request.data.get("student_ids")
        if not isinstance(ids, list):
            raise ValidationError({"student_ids": "Bitte eine Schülerliste übermitteln."})
        from uuid import UUID
        try:
            ids = {UUID(str(value)) for value in ids}
        except (ValueError, TypeError):
            raise ValidationError({"student_ids": "Ungültige Schüler-ID."})
        rows = list(Student.objects.select_for_update().filter(
            models.Q(pk__in=ids) | models.Q(family=family),
            studio=family.studio, user__role="student"))
        selected = [s for s in rows if s.pk in ids]
        if len(selected) != len(ids) or any(s.family_id not in (None, family.pk) for s in selected):
            raise ValidationError({"student_ids": "Schüler gehört einem anderen Studio oder einer anderen Familie an."})
        removed = list(Student.objects.filter(family=family).exclude(pk__in=ids))
        for student in removed:
            for grant in FamilyAccess.objects.filter(family=family, students=student):
                grant.students.remove(student)
            FamilyAccess.objects.filter(family=family,user_id=student.user_id).delete()
        Student.objects.filter(family=family).exclude(pk__in=ids).update(family=None)
        Student.objects.filter(pk__in=ids, studio=family.studio).update(family=family)
        return Response(self.get_serializer(Family.objects.get(pk=family.pk)).data)

    @action(detail=True, methods=["post"], url_path="archive")
    @transaction.atomic
    def archive(self, request, pk=None):
        self._require_manager()
        from django.utils import timezone
        family = Family.objects.select_for_update().get(pk=self.get_object().pk)
        family.access_grants.all().delete()
        family.students.update(family=None)
        family.primary_parent = None
        family.secondary_parent = None
        family.archived_at = timezone.now()
        family.save(update_fields=["primary_parent","secondary_parent","archived_at","updated_at"])
        return Response(status=204)

    def destroy(self, request, *args, **kwargs):
        self._require_manager()
        raise ValidationError({"code":"archive_required"})
