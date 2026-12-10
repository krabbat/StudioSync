"""
Resource models - Resource for file/media management
"""

import uuid

from django.db import models
from django.utils import timezone

from apps.core.models import Student, Studio, User
from apps.core.encrypted_fields import EncryptedSecretField


class ResourceFolder(models.Model):
    """
    A virtual folder for organising digital resources, like a Google Drive folder.
    Folders are scoped to a studio and support unlimited nesting via a self-referencing FK.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="resource_folders")
    parent = models.ForeignKey(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="children",
        help_text="Parent folder. Null means this is a root-level folder.",
    )
    name = models.CharField(max_length=320)
    kind = models.CharField(max_length=12, default="normal", choices=[
        ("normal", "Normal"), ("students", "Student folders"), ("personal", "Personal"),
    ])
    student = models.OneToOneField(
        Student, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="material_folder",
    )
    audience = models.CharField(max_length=12, default="inherit", choices=[
        ("inherit", "Inherited"), ("legacy", "Existing file permissions"),
        ("admin", "Administrators"), ("all", "All pupils"), ("selected", "Selected pupils"),
    ])
    shared_students = models.ManyToManyField(Student, blank=True, related_name="shared_material_folders")
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="created_folders"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "resource_folders"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["studio", "parent", "name"], condition=models.Q(kind="normal"),
                name="resource_normal_folder_name_unique",
            ),
            models.UniqueConstraint(
                fields=["studio"], condition=models.Q(kind="students"),
                name="resource_student_roster_unique",
            ),
        ]

    def __str__(self):
        return self.name


class Resource(models.Model):
    """
    Digital or physical resources (sheet music, recordings, instruments, etc.)
    """

    RESOURCE_TYPE_CHOICES = [
        ("pdf", "PDF Document"),
        ("audio", "Audio File"),
        ("video", "Video File"),
        ("image", "Image"),
        ("physical", "Physical Item"),
        ("link", "External Link"),
        ("sheet_music", "Sheet Music"),
        ("chord_chart", "Chord Chart"),
        ("tablature", "Tablature"),
        ("lyrics", "Lyrics"),
        ("other", "Other"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="resources")
    uploaded_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, related_name="uploaded_resources"
    )

    # Band association (optional - if set, resource belongs to specific band)
    band = models.ForeignKey(
        "core.Band",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="resources",
        help_text="If set, this resource belongs to a specific band/group",
    )

    # Resource details
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    resource_type = models.CharField(max_length=20, choices=RESOURCE_TYPE_CHOICES)

    # File information (for digital resources)
    file = models.FileField(
        upload_to="resources/%Y/%m/",
        null=True,
        blank=True,
        help_text="Upload files (up to 50 MB per file)",
    )
    file_size = models.BigIntegerField(
        null=True, blank=True
    )  # Automatically set if accessed via file property, but useful for caching
    mime_type = models.CharField(max_length=100, blank=True)

    # External link (for link type)
    external_url = models.URLField(blank=True)

    # Organization
    tags = models.JSONField(default=list, blank=True)
    category = models.CharField(max_length=100, blank=True)
    folder = models.ForeignKey(
        "ResourceFolder",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="resources",
        help_text="Virtual folder this resource belongs to. Null = root level.",
    )

    # Music-specific fields
    instrument = models.CharField(
        max_length=100, blank=True, help_text="Primary instrument (Piano, Guitar, Drums, etc.)"
    )
    composer = models.CharField(max_length=200, blank=True, help_text="Composer/Artist name")
    key_signature = models.CharField(
        max_length=20, blank=True, help_text="Musical key (C, G, Am, etc.)"
    )
    tempo = models.CharField(max_length=50, blank=True, help_text="Tempo marking or BPM")
    bpm = models.PositiveIntegerField(null=True, blank=True, help_text="Beats per minute (numeric)")
    capo = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Capo fret (0 = no capo)")
    chord_content = models.TextField(blank=True, help_text="ChordPro-format chord chart text")

    # Physical item tracking
    is_physical_item = models.BooleanField(default=False)
    quantity_total = models.IntegerField(default=1)
    quantity_available = models.IntegerField(default=1)

    # Checkout information
    is_lendable = models.BooleanField(default=False)
    checkout_duration_days = models.IntegerField(default=14)

    # Visibility
    inherits_folder_access = models.BooleanField(default=False)
    is_public = models.BooleanField(default=False)  # Visible to all students
    shared_with_students = models.ManyToManyField(
        Student, blank=True, related_name="shared_resources"
    )

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "resources"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["resource_type"]),
            models.Index(fields=["studio", "is_public"]),
            models.Index(fields=["band"]),
            models.Index(fields=["instrument"]),
            models.Index(fields=["resource_type", "instrument"]),
        ]

    def __str__(self):
        return self.title


class ResourceCheckout(models.Model):
    """
    Track checkout/lending of physical items
    """

    STATUS_CHOICES = [
        ("checked_out", "Checked Out"),
        ("returned", "Returned"),
        ("overdue", "Overdue"),
        ("lost", "Lost"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    resource = models.ForeignKey(Resource, on_delete=models.CASCADE, related_name="checkouts")
    student = models.ForeignKey(
        Student, on_delete=models.CASCADE, related_name="resource_checkouts"
    )

    # Checkout details
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="checked_out")
    checked_out_at = models.DateTimeField(default=timezone.now)
    due_date = models.DateField()
    returned_at = models.DateTimeField(null=True, blank=True)

    # Notes
    checkout_notes = models.TextField(blank=True)
    return_notes = models.TextField(blank=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "resource_checkouts"
        ordering = ["-checked_out_at"]

    def __str__(self):
        return f"{self.resource.title} - {self.student.user.get_full_name()}"

    @property
    def is_overdue(self):
        """Check if checkout is overdue"""
        if self.status == "returned":
            return False
        return timezone.now().date() > self.due_date




class MaterialPlayback(models.Model):
    """Last playback position for this account and stored file version."""

    user = models.ForeignKey(User, on_delete=models.CASCADE)
    resource = models.ForeignKey(Resource, on_delete=models.CASCADE)
    filename = models.CharField(max_length=1024)
    position = models.FloatField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "resource"], name="material_playback_owner_uniq"),
        ]


class MaterialPracticePair(models.Model):
    """An account's preferred audio for an independently accessible score."""

    user = models.ForeignKey(User, on_delete=models.CASCADE)
    pdf = models.ForeignKey(Resource, on_delete=models.CASCADE, related_name="+")
    audio = models.ForeignKey(Resource, on_delete=models.CASCADE, related_name="+")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "pdf"], name="material_practice_pair_owner_uniq"),
        ]


class MaterialPdfMark(models.Model):
    """One editable mark over a single page of a personal score."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    resource = models.ForeignKey(Resource, on_delete=models.CASCADE)
    student = models.ForeignKey(Student, on_delete=models.CASCADE)
    author = models.ForeignKey(User, on_delete=models.CASCADE)
    version = models.CharField(max_length=64)
    page = models.PositiveIntegerField()
    drawing = models.JSONField()

    class Meta:
        indexes = [models.Index(fields=["resource", "student", "version"])]


class LinkMediaStorage(models.Model):
    """The first storage adapter is SFTP with a separately protected HTTPS gateway."""
    studio = models.OneToOneField(Studio, on_delete=models.CASCADE, related_name="link_media_storage")
    name = models.CharField(max_length=100)
    host = models.CharField(max_length=253)
    port = models.PositiveIntegerField(default=23)
    username = models.CharField(max_length=200)
    password = EncryptedSecretField(blank=True)
    fingerprint = models.CharField(max_length=80)
    root = models.CharField(max_length=500)
    gateway = models.URLField(max_length=500)
    gateway_secret = EncryptedSecretField(blank=True)
    quota_gb = models.PositiveIntegerField(default=40)
    revision = models.UUIDField(default=uuid.uuid4, editable=False)


class LinkLibraryCategory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE)
    label = models.CharField(max_length=120)
    parent_key = models.CharField(max_length=160, blank=True)


class LinkLibraryEntry(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE)
    kind = models.CharField(max_length=10, choices=[("link", "Link"), ("video", "Video")])
    title = models.CharField(max_length=300)
    category_key = models.CharField(max_length=160, blank=True)
    original_url = models.URLField(max_length=2048, blank=True)
    tags = models.JSONField(default=list, blank=True)
    note = models.TextField(blank=True)
    media_path = models.CharField(max_length=1000, blank=True)
    size_bytes = models.PositiveBigIntegerField(default=0)
    duration = models.FloatField(null=True, blank=True)
    width = models.PositiveIntegerField(null=True, blank=True)
    height = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["studio", "media_path"], condition=models.Q(kind="video"), name="unique_library_video_path"),
            models.UniqueConstraint(fields=["studio", "original_url"], condition=models.Q(kind="link"), name="unique_library_external_url"),
        ]
