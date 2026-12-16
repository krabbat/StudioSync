"""
Core models -User, Studio, Teacher, Student, Family
"""

import uuid
from decimal import Decimal

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone

from .validators import validate_avatar, validate_image
from .encrypted_fields import EncryptedPreferencesField


class UserManager(BaseUserManager):
    """Custom user manager for email-based authentication"""

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("Users must have an email address")
        email = self.normalize_email(email)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", "admin")
        extra_fields.setdefault("is_approved", True)
        return self.create_user(email, password, **extra_fields)

    def get_by_natural_key(self, email):
        return self.get(email=email)


class User(AbstractBaseUser, PermissionsMixin):
    """
    Custom user model with role-based access
    Roles: admin, teacher, student, parent
    """

    ROLE_CHOICES = [
        ("admin", "Admin"),
        ("teacher", "Teacher"),
        ("student", "Student"),
        ("parent", "Parent"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True, db_index=True)
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    phone = models.CharField(max_length=20, blank=True)
    role = models.CharField(max_length=10, choices=ROLE_CHOICES, default="student")
    timezone = models.CharField(max_length=50, default="UTC")
    avatar = models.FileField(
        upload_to="avatars/",
        blank=True,
        null=True,
        validators=[validate_avatar],
        help_text="Profile picture (max 5MB, JPG/PNG/GIF/WebP)",
    )

    # Private, per-account studio header; never changes the studio's shared image.
    personal_studio_cover = models.FileField(upload_to="personal_studio_covers/", blank=True)

    # Preferences stored as JSON
    preferences = EncryptedPreferencesField(default=dict, blank=True)

    # Flags
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    email_verified = models.BooleanField(default=False)
    is_approved = models.BooleanField(default=False)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    last_login = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["first_name", "last_name"]

    class Meta:
        db_table = "users"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.get_full_name()} ({self.email})"

    def get_full_name(self):
        return f"{self.first_name} {self.last_name}".strip()

    def get_short_name(self):
        return self.first_name

    @property
    def initials(self):
        return f"{self.first_name[0] if self.first_name else ''}{self.last_name[0] if self.last_name else ''}".upper()

    def natural_key(self):
        return (self.email,)
    natural_key.fget = lambda self: (self.email,)

    def wants_notification(self, notification_type_internal, channel="push"):
        """
        Check if user wants a specific notification type via a specific channel.
        channel: 'push', 'email', 'sms'
        """
        # Map internal types to UI preference keys
        TYPE_MAPPING = {
            "lesson_scheduled": "lesson_reminders",
            "lesson_reminder": "lesson_reminders",
            "lesson_cancelled": "lesson_reminders",
            "new_message": "new_messages",
            "payment_received": "payment_alerts",
            "payment_due": "payment_alerts",
            "new_student": "student_updates",
            "student_goal_reached": "student_updates",
        }
        
        pref_key = TYPE_MAPPING.get(notification_type_internal, notification_type_internal)
        notif_prefs = self.preferences.get("notifications", {})
        
        # Check channel master switch
        if channel == "push" and not notif_prefs.get("push_enabled", True):
            return False
        if channel == "email" and not notif_prefs.get("email_enabled", True):
            return False
        if channel == "sms" and not notif_prefs.get("sms_enabled", False):
            return False
            
        # Check specific type switch (default to True if not explicitly set)
        return notif_prefs.get(pref_key, True)


class Studio(models.Model):
    """
    Represents a music studio/school
    Supports multi-tenancy if needed
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    subdomain = models.SlugField(unique=True, blank=True, null=True)

    # Owner/admin
    owner = models.ForeignKey(User, on_delete=models.PROTECT, related_name="owned_studios")

    # Contact information
    email = models.EmailField()
    phone = models.CharField(max_length=20, blank=True)
    website = models.URLField(blank=True)

    # Address
    address_line1 = models.CharField(max_length=200, blank=True)
    address_line2 = models.CharField(max_length=200, blank=True)
    city = models.CharField(max_length=100, blank=True)
    state = models.CharField(max_length=100, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    country = models.CharField(max_length=100, default="US")

    # Settings
    timezone = models.CharField(max_length=50, default="UTC")
    currency = models.CharField(max_length=3, default="USD")
    settings = models.JSONField(default=dict, blank=True)

    # Visual Layout
    cover_image = models.ImageField(
        upload_to="studio_covers/",
        blank=True,
        null=True,
        validators=[validate_image],
        help_text="Studio cover image (max 5MB, JPG/PNG/GIF/WebP)",
    )
    logo = models.ImageField(
        upload_to="studio_logos/",
        blank=True,
        null=True,
        validators=[validate_image],
        help_text="Studio logo (max 5MB, JPG/PNG/GIF/WebP)",
    )
    layout_data = models.JSONField(default=dict, blank=True)

    # Flags
    is_active = models.BooleanField(default=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "studios"
        ordering = ["name"]

    def __str__(self):
        return self.name


    def natural_key(self):
        return (self.name,)
    natural_key.fget = lambda self: (self.name,)


class Teacher(models.Model):
    """
    Teacher profile linked to a User
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="teacher_profile")
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="teachers")

    # Professional info
    bio = models.TextField(blank=True)
    specialties = models.JSONField(default=list, blank=True)  # e.g., ["Piano", "Vocal"]
    instruments = models.JSONField(default=list, blank=True)

    # Rates and scheduling
    hourly_rate = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    availability = models.JSONField(default=dict, blank=True)  # Weekly schedule

    # Settings
    auto_accept_bookings = models.BooleanField(default=False)
    booking_buffer_minutes = models.IntegerField(default=0)  # Time between lessons

    # Flags
    is_active = models.BooleanField(default=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "teachers"
        ordering = ["user__last_name", "user__first_name"]

    def __str__(self):
        return f"{self.user.get_full_name()} - {self.studio.name}"


class Family(models.Model):
    """
    Represents a family unit (parents + children)
    Used for group billing and communication
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="families")

    # Parents
    primary_parent = models.ForeignKey(
        User, on_delete=models.PROTECT, null=True, blank=True, related_name="primary_parent_families"
    )
    secondary_parent = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="secondary_parent_families",
    )

    name = models.CharField(max_length=200, blank=True)
    address_line1 = models.CharField(max_length=255, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    city = models.CharField(max_length=100, blank=True)
    ha_zone_entity_id = models.CharField(max_length=255, blank=True)
    contacts = models.JSONField(default=list, blank=True)
    billing_recipient_name = models.CharField(max_length=200, blank=True)
    payment_method = models.CharField(max_length=20, default="bank_transfer", choices=[
        ("bank_transfer", "Banküberweisung"), ("paypal", "PayPal"), ("cash", "Barzahlung")
    ])

    # Shared info (can override individual student info)
    emergency_contact_name = models.CharField(max_length=200, blank=True)
    emergency_contact_phone = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)

    # Billing
    individual_billing = models.BooleanField(default=False)
    archived_at = models.DateTimeField(null=True, blank=True)
    billing_email = models.EmailField(blank=True)  # Defaults to primary_parent.email

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "families"
        verbose_name_plural = "Families"

    def __str__(self):
        return self.name or (f"Familie {self.primary_parent.last_name}" if self.primary_parent_id else "Familie")


class FamilyAccess(models.Model):
    """Explicit read-only access granted by a studio administrator."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    family = models.ForeignKey(Family, on_delete=models.CASCADE, related_name="access_grants")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="family_access_grants")
    students = models.ManyToManyField("Student", blank=True, related_name="family_access_grants")
    can_view_communication = models.BooleanField(default=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["family", "user"], name="unique_family_access_user")]


class TeachingGroup(models.Model):
    """Named roster independent of family, billing and individual contracts."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="teaching_groups")
    name = models.CharField(max_length=200)
    members = models.ManyToManyField("Student", blank=True, related_name="teaching_groups")
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name", "id"]

    def __str__(self):
        return self.name


class BandManager(models.Manager):
    def get_by_natural_key(self, studio_natural_key, name):
        studio = Studio.objects.get_by_natural_key(*studio_natural_key)
        return self.get(studio=studio, name=name)


class Band(models.Model):
    """
    Represents a band/group for billing purposes
    Can be used for actual bands or groups of students
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="bands")

    # Primary contact (usually band leader or manager)
    primary_contact = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="primary_contact_for_bands"
    )

    # Band name
    name = models.CharField(max_length=200, blank=True)

    # Genre
    genre = models.CharField(max_length=100, blank=True)

    # Visual identity
    photo = models.ImageField(
        upload_to="bands/",
        blank=True,
        null=True,
        validators=[validate_image],
        help_text="Band/group photo (max 5MB, JPG/PNG/GIF/WebP)",
    )

    # Billing information
    billing_email = models.EmailField()
    billing_phone = models.CharField(max_length=20, blank=True)

    # Calendar Integration
    ical_feed_url = models.URLField(
        blank=True, 
        help_text="Public or secret iCal (.ics) feed URL for auto-syncing external events"
    )
    last_calendar_sync = models.DateTimeField(null=True, blank=True)

    # Address
    address_line1 = models.CharField(max_length=200, blank=True)
    address_line2 = models.CharField(max_length=200, blank=True)
    city = models.CharField(max_length=100, blank=True)
    state = models.CharField(max_length=100, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    country = models.CharField(max_length=100, default="US")

    # Notes
    notes = models.TextField(blank=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = BandManager()

    class Meta:
        db_table = "bands"
        verbose_name_plural = "Bands"
        ordering = ["name", "primary_contact__last_name"]

    def __str__(self):
        if self.name:
            return self.name
        if self.primary_contact:
            return f"{self.primary_contact.get_full_name()} Band"
        return f"Band {self.id}"

    def natural_key(self):
        return (self.studio.natural_key(), self.name)
    natural_key.fget = lambda self: (self.studio.natural_key(), self.name)


class Student(models.Model):
    """
    Student profile linked to a User
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="student_profile")
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="students")
    family = models.ForeignKey(
        Family, on_delete=models.SET_NULL, null=True, blank=True, related_name="students"
    )
    bands = models.ManyToManyField(Band, blank=True, related_name="members")

    # Primary teacher (optional - students can have multiple teachers via lessons)
    primary_teacher = models.ForeignKey(
        Teacher, on_delete=models.SET_NULL, null=True, blank=True, related_name="primary_students"
    )

    # Musical information
    instrument = models.CharField(max_length=100, blank=True)
    instruments = models.JSONField(default=list, blank=True)

    goals_description = models.TextField(
        blank=True
    )  # Renamed to avoid conflict with StudentGoal.goals

    # Important dates
    enrollment_date = models.DateField(default=timezone.now)
    # Inclusive end of the tuition relationship, including archived pupils.
    contract_end_date = models.DateField(null=True, blank=True)
    birth_date = models.DateField(null=True, blank=True)

    # Lesson address (home tuition); stored on the student, not in a room record.
    address_line1 = models.CharField(max_length=200, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    city = models.CharField(max_length=100, blank=True)

    # Medical/emergency information
    emergency_contact_name = models.CharField(max_length=200, blank=True)
    emergency_contact_first_name = models.CharField(max_length=100, blank=True)
    emergency_contact_last_name = models.CharField(max_length=100, blank=True)
    additional_guardians = models.JSONField(default=list, blank=True)
    contact_email = models.EmailField(blank=True)
    emergency_contact_phone = models.CharField(max_length=20, blank=True)
    medical_notes = models.TextField(blank=True)

    # Progress tracking
    total_lessons = models.IntegerField(default=0)
    shared_lessons_delta = models.IntegerField(default=0)
    last_lesson_date = models.DateField(null=True, blank=True)

    # Notes
    notes = models.TextField(blank=True)

    # Flags
    is_active = models.BooleanField(default=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "students"
        ordering = ["user__last_name", "user__first_name"]

    def __str__(self):
        return f"{self.user.get_full_name()} - {self.instrument}"


class AlumniImport(models.Model):
    """Reviewed source batches, distinct from scheduled lessons and contracts."""
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="alumni_imports")
    student = models.ForeignKey(Student, on_delete=models.CASCADE, related_name="alumni_imports")
    source = models.CharField(max_length=64)
    title = models.CharField(max_length=500)
    slots = models.JSONField(default=list)
    first_date = models.DateField()
    last_date = models.DateField()
    lesson_count = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "alumni_imports"
        indexes = [models.Index(fields=["studio", "source"], name="alumni_studio_source_idx")]


class AlumniImportDraft(models.Model):
    """One private, resumable review workspace per studio owner."""
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="alumni_import_drafts")
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="alumni_import_drafts")
    state = models.JSONField(default=dict)
    revision = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "alumni_import_drafts"
        constraints = [models.UniqueConstraint(fields=["studio", "owner"], name="unique_alumni_import_draft")]


class StudentProspect(models.Model):
    """Pre-enrollment record; deliberately independent of User and Student."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="student_prospects")
    status = models.CharField(max_length=12, choices=[("inquiry", "Inquiry"), ("trial", "Trial")], default="inquiry")
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=40, blank=True)
    instrument = models.CharField(max_length=100, blank=True)
    address_line1 = models.CharField(max_length=200, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    city = models.CharField(max_length=100, blank=True)
    notes = models.TextField(blank=True)
    trial_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["last_name", "first_name", "id"]


class StudentMailAccess(models.Model):
    """Administrator-approved personal correspondence address, not self-editable."""
    student = models.OneToOneField(Student, on_delete=models.CASCADE, related_name="mail_access")
    address = models.CharField(max_length=254)
    approved_at = models.DateTimeField(auto_now=True)


class TeachingContract(models.Model):
    """Current individual tuition contract; independent of Stripe subscriptions."""

    PRICE_KIND_CHOICES = [
        ("standard", "Regulärer Monatsbeitrag"),
        ("individual", "Individuell vereinbarter Monatsbeitrag"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.OneToOneField(
        Student, on_delete=models.CASCADE, related_name="teaching_contract"
    )
    contract_start_date = models.DateField()
    # Effective date of a later written agreement; never changes the original start or quota.
    contract_adjustment_date = models.DateField(null=True, blank=True)
    contract_year_start = models.DateField()
    lesson_minutes = models.PositiveSmallIntegerField(
        choices=[(30, "30 Minuten"), (45, "45 Minuten"), (60, "60 Minuten")]
    )
    monthly_amount = models.DecimalField(
        max_digits=8, decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    price_kind = models.CharField(
        max_length=16, choices=PRICE_KIND_CHOICES, default="standard"
    )
    special_agreements = models.TextField(blank=True, default="")
    travel_enabled = models.BooleanField(default=False)
    travel_rate = models.DecimalField(max_digits=7, decimal_places=2, default=Decimal("0.30"),
        validators=[MinValueValidator(Decimal("0.00"))])
    travel_distance_km = models.DecimalField(max_digits=7, decimal_places=2, default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))])
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "teaching_contracts"

    def __str__(self):
        return f"Unterrichtsvertrag {self.student.user.get_full_name()}"



class TeachingYearAccount(models.Model):
    """One annual lesson quota for a student and an individual contract year."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(Student, on_delete=models.CASCADE, related_name="teaching_years")
    year_start = models.DateField()
    quota = models.PositiveSmallIntegerField(
        default=44, validators=[MinValueValidator(1)]
    )
    quota_reason = models.TextField(blank=True)
    # Manual historical lesson correction, separate from calendar events.
    # Also affects credited units by the same amount.
    manual_taught_delta = models.IntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "teaching_year_accounts"
        constraints = [
            models.UniqueConstraint(fields=["student", "year_start"], name="unique_teaching_year")
        ]


class TeachingLessonClassification(models.Model):
    """Manual classification only when a calendar lesson cannot safely be inferred."""

    KIND_CHOICES = [
        ("student_cancelled", "Schülerabsage – angerechnet"),
        ("teacher_cancelled", "Lehrerausfall – nicht angerechnet"),
        ("non_teaching_day", "Feiertag – nicht angerechnet"),
        ("makeup_credited", "Nachholstunde – angerechnet"),
        ("makeup_not_credited", "Nachholstunde – bereits angerechnet"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    year_account = models.ForeignKey(
        TeachingYearAccount, on_delete=models.CASCADE, related_name="classifications"
    )
    lesson = models.OneToOneField(
        "lessons.Lesson", on_delete=models.CASCADE, related_name="tuition_classification"
    )
    kind = models.CharField(max_length=25, choices=KIND_CHOICES)
    reason = models.TextField()
    updated_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "teaching_lesson_classifications"


class TeachingLessonAdjustment(models.Model):
    """Reasoned corrections / opening balances for lessons absent from the calendar."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    year_account = models.ForeignKey(
        TeachingYearAccount, on_delete=models.CASCADE, related_name="adjustments"
    )
    date = models.DateField()
    delivered_delta = models.SmallIntegerField(default=0)
    credited_delta = models.SmallIntegerField(default=0)
    reason = models.TextField()
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "teaching_lesson_adjustments"
        ordering = ["date", "created_at"]



class TeachingManualAbsence(models.Model):
    """A dated missed lesson not already represented by a calendar lesson."""

    KIND_CHOICES = [
        ("student_cancelled", "Schülerabsage – angerechnet"),
        ("teacher_cancelled", "Lehrerausfall – nicht angerechnet"),
        ("non_teaching_day", "Feiertag – nicht angerechnet"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    year_account = models.ForeignKey(
        TeachingYearAccount, on_delete=models.CASCADE, related_name="manual_absences"
    )
    date = models.DateField()
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    comment = models.TextField(blank=True, default="")
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "teaching_manual_absences"
        ordering = ["date", "created_at"]



class StudioContractTerms(models.Model):
    """The owner-approved, currently applicable AGB PDF for this studio."""
    studio = models.OneToOneField(Studio, on_delete=models.CASCADE, related_name="contract_terms")
    version = models.CharField(max_length=120)
    pdf = models.BinaryField()
    sha256 = models.CharField(max_length=64)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "studio_contract_terms"


class TeachingContractDocument(models.Model):
    """Private, immutable signed copies, independent of editable billing terms."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(Student, on_delete=models.CASCADE, related_name="contract_documents")
    created_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="created_contract_documents")
    snapshot = models.JSONField()
    contract_pdf = models.BinaryField()
    withdrawal_pdf = models.BinaryField()
    terms_pdf = models.BinaryField()
    contract_sha256 = models.CharField(max_length=64)
    withdrawal_sha256 = models.CharField(max_length=64)
    terms_sha256 = models.CharField(max_length=64)
    signed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "teaching_contract_documents"
        ordering = ["-signed_at", "-id"]


class SignedDocument(models.Model):
    """
    Stores digitally signed documents (waivers, policies, etc.)
    Includes audit trail for security/validity
    """

    DOCUMENT_TYPES = [
        ("liability_waiver", "Liability Waiver"),
        ("media_release", "Media Release"),
        ("policy_agreement", "Studio Policy Agreement"),
        ("other", "Other"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="signed_documents")

    # Signer links (can be Student or Family/Parent)
    student = models.ForeignKey(
        Student, on_delete=models.SET_NULL, null=True, blank=True, related_name="signed_documents"
    )
    family = models.ForeignKey(
        Family, on_delete=models.SET_NULL, null=True, blank=True, related_name="signed_documents"
    )
    signer_user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="signatures"
    )

    # Document details
    document_type = models.CharField(max_length=50, choices=DOCUMENT_TYPES)
    content_snapshot = models.TextField(help_text="Copy of the text agreed to")

    # Signature Data
    signature_image = models.FileField(upload_to="signatures/")

    # Audit Trail
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True)
    signed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "signed_documents"
        ordering = ["-signed_at"]

    def __str__(self):
        signer = self.signer_user.get_full_name() if self.signer_user else "Unknown"
        return f"{self.get_document_type_display()} - {signer}"


class SetupStatus(models.Model):
    """Tracks whether initial setup wizard has been completed"""

    is_completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    setup_version = models.CharField(max_length=10, default="1.0")

    # Store feature selections and other setup data
    features_enabled = models.JSONField(default=dict, blank=True)
    setup_data = models.JSONField(
        default=dict, blank=True, help_text="Additional setup configuration"
    )

    class Meta:
        db_table = "setup_status"
        verbose_name_plural = "Setup Status"

    def __str__(self):
        status = "Completed" if self.is_completed else "Pending"
        return f"Setup Status: {status}"

    @classmethod
    def is_setup_complete(cls):
        """Check if setup has been completed"""
        setup = cls.objects.first()
        return setup and setup.is_completed

    def mark_complete(self):
        """Mark setup as completed"""
        self.is_completed = True
        self.completed_at = timezone.now()
        self.save()


class APIKey(models.Model):
    """API key for authenticating external services (e.g. 317booking) against the StudioSync API."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="api_keys")
    created_by = models.ForeignKey(
        "User", on_delete=models.SET_NULL, null=True, blank=True, related_name="api_keys"
    )
    name = models.CharField(max_length=100)
    # First 16 chars of the full key (ss_ + 13 hex) — safe to display in the UI
    prefix = models.CharField(max_length=16, unique=True)
    # SHA-256 of the full key — never store plaintext
    key_hash = models.CharField(max_length=64)
    access = models.CharField(
        max_length=10,
        choices=[("full", "Full"), ("read", "Read")],
        default="full",
        help_text="Read keys cannot call unsafe methods.",
    )
    is_active = models.BooleanField(default=True)
    last_used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "api_keys"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.name} ({self.prefix}...)"


class MailFolderCache(models.Model):
    """Tenant-scoped IMAP folder snapshot; never stores login credentials."""

    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="mail_cache_folders")
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="mail_cache_folders")
    account_key = models.CharField(max_length=64)
    folder = models.CharField(max_length=16)
    uidvalidity = models.CharField(max_length=24, blank=True)
    server_total = models.PositiveIntegerField(default=0)
    requested_count = models.PositiveIntegerField(default=200)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    sync_started_at = models.DateTimeField(null=True, blank=True)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    sync_error = models.CharField(max_length=240, blank=True)

    class Meta:
        db_table = "mail_folder_cache"
        constraints = [
            models.UniqueConstraint(
                fields=["studio", "owner", "account_key", "folder"],
                name="unique_mail_cache_folder_account",
            ),
        ]


class MailMessageCache(models.Model):
    """Header + optionally fetched text for one immutable IMAP UID generation."""

    folder_cache = models.ForeignKey(
        MailFolderCache, on_delete=models.CASCADE, related_name="messages"
    )
    uid = models.BigIntegerField()
    sender_name = models.CharField(max_length=320, blank=True)
    email = models.CharField(max_length=320, blank=True)
    subject = models.TextField(blank=True)
    date = models.CharField(max_length=64, blank=True)
    unread = models.BooleanField(default=True)
    starred = models.BooleanField(default=False)
    answered = models.BooleanField(default=False)
    has_attachment = models.BooleanField(default=False)
    size = models.BigIntegerField(null=True, blank=True)
    preview = models.TextField(blank=True)
    contact_addresses = models.JSONField(default=list, blank=True)
    # None = automatic matching; [] = explicitly unassigned.
    manual_student_ids = models.JSONField(null=True, blank=True, default=None)
    attachments = models.JSONField(default=list, blank=True)
    body = models.TextField(blank=True)
    body_loaded = models.BooleanField(default=False)

    class Meta:
        db_table = "mail_message_cache"
        constraints = [
            models.UniqueConstraint(
                fields=["folder_cache", "uid"],
                name="unique_mail_cache_message_uid",
            ),
        ]
        indexes = [
            models.Index(
                fields=["folder_cache", "-uid"],
                name="mail_cache_folder_uid_desc",
            ),
        ]


class MailDraft(models.Model):
    """Owner-private, device-independent message draft, not an IMAP UID."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="mail_drafts")
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="mail_drafts")
    account_key = models.CharField(max_length=64)
    recipient = models.CharField(max_length=320, blank=True)
    additional_recipient = models.CharField(max_length=320, blank=True)
    student_ids = models.JSONField(default=list, blank=True)
    resource_ids = models.JSONField(default=list, blank=True)
    subject = models.CharField(max_length=220, blank=True)
    body = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "mail_drafts"
        ordering = ["-updated_at"]


class MailDraftAttachment(models.Model):
    """Bounded private attachment in PostgreSQL; never exposed via MEDIA_URL."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    draft = models.ForeignKey(
        MailDraft, on_delete=models.CASCADE, related_name="local_attachments"
    )
    filename = models.CharField(max_length=200)
    content_type = models.CharField(max_length=150, default="application/octet-stream")
    payload = models.BinaryField()

    class Meta:
        db_table = "mail_draft_attachments"


class TwoFactorSettings(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="two_factor_settings")
    enabled = models.BooleanField(default=False)
    secret = models.TextField(blank=True)
    pending_secret = models.TextField(blank=True)
    pending_until = models.DateTimeField(null=True, blank=True)
    version = models.UUIDField(default=uuid.uuid4)
    last_counter = models.BigIntegerField(default=-1)
    recovery_hashes = models.JSONField(default=list, blank=True)
    failures = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)



class PortalMail(models.Model):
    """Private studio-internal letter; drafts and queued letters belong to the sender."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE)
    sender = models.ForeignKey(User, on_delete=models.CASCADE, related_name="portal_mail_sent")
    recipient = models.ForeignKey(User, on_delete=models.CASCADE, null=True, blank=True, related_name="portal_mail_received")
    subject = models.CharField(max_length=220, blank=True)
    body = models.TextField(blank=True)
    status = models.CharField(max_length=12, default="draft", choices=[("draft","Draft"),("queued","Queued"),("sent","Sent")])
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "portal_mail"


class PortalMailAttachment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    message = models.ForeignKey(PortalMail, on_delete=models.CASCADE, related_name="files")
    filename = models.CharField(max_length=200)
    payload = models.BinaryField()
    size = models.PositiveIntegerField()

    class Meta:
        db_table = "portal_mail_attachment"


class PortalMailState(models.Model):
    """Per-login state; never changes the studio's IMAP folders or flags."""
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    reference = models.CharField(max_length=80)
    folder = models.CharField(max_length=12, blank=True, default="")
    read = models.BooleanField(default=False)

    class Meta:
        db_table = "portal_mail_state"
        constraints = [models.UniqueConstraint(fields=["user","reference"], name="unique_portal_mail_state")]
