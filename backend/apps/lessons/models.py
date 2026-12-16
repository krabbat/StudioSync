"""
Lesson models - Lesson, LessonNote, RecurringPattern
"""

import uuid

from django.conf import settings
from django.db import models

from apps.core.models import Student, Studio, Teacher


class RecurringPattern(models.Model):
    """
    Defines recurring lesson schedules (weekly, bi-weekly, etc.)
    """

    FREQUENCY_CHOICES = [
        ("weekly", "Weekly"),
        ("biweekly", "Bi-weekly"),
        ("monthly", "Monthly"),
    ]

    DAY_CHOICES = [
        (0, "Monday"),
        (1, "Tuesday"),
        (2, "Wednesday"),
        (3, "Thursday"),
        (4, "Friday"),
        (5, "Saturday"),
        (6, "Sunday"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    teacher = models.ForeignKey(
        Teacher, on_delete=models.CASCADE, related_name="recurring_patterns"
    )
    student = models.ForeignKey(
        Student, on_delete=models.CASCADE, related_name="recurring_patterns"
    )

    # Pattern details
    frequency = models.CharField(max_length=20, choices=FREQUENCY_CHOICES, default="weekly")
    day_of_week = models.IntegerField(choices=DAY_CHOICES)
    time = models.TimeField()
    duration_minutes = models.IntegerField(default=60)

    # Date range
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)  # Null means ongoing

    # Flags
    is_active = models.BooleanField(default=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "recurring_patterns"
        ordering = ["day_of_week", "time"]

    def __str__(self):
        return f"{self.get_frequency_display()} - {self.student.user.get_full_name()} with {self.teacher.user.get_full_name()}"


class Lesson(models.Model):
    """
    Individual lesson instance
    """

    STATUS_CHOICES = [
        ("scheduled", "Scheduled"),
        ("in_progress", "In Progress"),
        ("completed", "Completed"),
        ("cancelled", "Cancelled"),
        ("no_show", "No Show"),
    ]

    LESSON_TYPE_CHOICES = [
        ("private", "Private Lesson"),
        ("group", "Group Lesson"),
        ("workshop", "Workshop"),
        ("recital", "Recital"),
        ("makeup", "Makeup Lesson"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="lessons")
    teacher = models.ForeignKey(Teacher, on_delete=models.CASCADE, related_name="lessons")
    student = models.ForeignKey(
        Student, on_delete=models.CASCADE, related_name="lessons", null=True, blank=True
    )
    band = models.ForeignKey(
        "core.Band", on_delete=models.CASCADE, related_name="lessons", null=True, blank=True
    )
    room = models.ForeignKey(
        "inventory.PracticeRoom",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="lessons",
    )

    teaching_family = models.ForeignKey("core.Family", null=True, blank=True,
        on_delete=models.PROTECT, related_name="group_lessons")
    teaching_group = models.ForeignKey("core.TeachingGroup", null=True, blank=True,
        on_delete=models.PROTECT, related_name="lessons")
    group_name_snapshot = models.CharField(max_length=200, blank=True)
    group_ha_zone = models.CharField(max_length=255, blank=True)

    # Lesson details
    lesson_type = models.CharField(max_length=20, choices=LESSON_TYPE_CHOICES, default="private")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="scheduled")

    # Scheduling
    scheduled_start = models.DateTimeField()
    scheduled_end = models.DateTimeField()
    actual_start = models.DateTimeField(null=True, blank=True)
    actual_end = models.DateTimeField(null=True, blank=True)

    # HA-derived evidence, separate from the teaching quota and manual entries.
    ha_attendance = models.JSONField(default=dict, blank=True)
    ha_finalized_at = models.DateTimeField(null=True, blank=True)
    ha_manual_override = models.BooleanField(default=False)
    ha_watch_active = models.BooleanField(default=False, db_index=True)


    # Recurring reference
    recurring_pattern = models.ForeignKey(
        RecurringPattern, on_delete=models.SET_NULL, null=True, blank=True, related_name="lessons"
    )

    # Lesson plan template reference
    lesson_plan = models.ForeignKey(
        "LessonPlan",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="lessons",
        help_text="Optional lesson plan template used for this lesson",
    )

    # One-off appointments for people who do not have a StudioSync student account.
    guest_name = models.CharField(max_length=200, blank=True)
    guest_address = models.CharField(max_length=500, blank=True)

    # Location
    location = models.CharField(max_length=200, blank=True)
    is_online = models.BooleanField(default=False)
    online_meeting_url = models.URLField(blank=True)

    # Billing
    rate = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    is_paid = models.BooleanField(default=False)

    # Notes (summary)
    summary = models.TextField(blank=True)

    # Cancellation
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        "core.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="cancelled_lessons",
    )
    cancellation_reason = models.TextField(blank=True)
    # Who cancelled this lesson; independent of the person recording the change.
    # Teacher cancellations never consume the 44-unit annual tuition quota.
    CANCELLATION_KIND_CHOICES = [
        ("student_cancelled", "Student cancellation – credited"),
        ("teacher_cancelled", "Teacher cancellation – not credited"),
        ("non_teaching_day", "Holiday – not credited"),
    ]
    cancellation_kind = models.CharField(
        max_length=20, choices=CANCELLATION_KIND_CHOICES, blank=True, default=""
    )

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "lessons"
        ordering = ["-scheduled_start"]
        indexes = [
            models.Index(fields=["scheduled_start"]),
            models.Index(fields=["teacher", "scheduled_start"]),
            models.Index(fields=["student", "scheduled_start"]),
            models.Index(fields=["status"]),
        ]

    def __str__(self):
        subject = (
            self.student.user.get_full_name()
            if self.student
            else (self.band.name if self.band else (self.guest_name or "Unknown"))
        )
        return f"{subject} - {self.scheduled_start.strftime('%Y-%m-%d %H:%M')}"

    @property
    def is_non_teaching_day(self):
        if self.status not in ("cancelled", "no_show"):
            return False
        if self.cancellation_kind:
            return self.cancellation_kind == "non_teaching_day"
        resolution = (self.ha_attendance or {}).get("absence_resolution") or {}
        return self.status == "no_show" and resolution.get("reason") == "non_teaching_day"

    @property
    def duration_minutes(self):
        """Calculate lesson duration in minutes"""
        delta = self.scheduled_end - self.scheduled_start
        return int(delta.total_seconds() / 60)


class LessonShiftMail(models.Model):
    """Durable, at-most-once SMTP attempt for a committed lesson change."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    lesson = models.ForeignKey(Lesson, on_delete=models.CASCADE, related_name="shift_mails")
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    address = models.CharField(max_length=254)
    subject = models.CharField(max_length=220)
    context = models.JSONField(default=dict)
    state = models.CharField(max_length=12, default="pending", db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)


class LessonParticipant(models.Model):
    """Snapshot of pupils booked for one shared appointment."""
    STATUS_CHOICES = [
        ("inherit", "Use appointment status"),
        ("completed", "Completed"),
        ("student_cancelled", "Student cancellation"),
        ("teacher_cancelled", "Teacher cancellation"),
        ("no_show", "No show"),
    ]
    lesson = models.ForeignKey(Lesson, on_delete=models.CASCADE, related_name="participants")
    student = models.ForeignKey("core.Student", on_delete=models.PROTECT, related_name="group_participations")
    name_snapshot = models.CharField(max_length=255)
    first_name_snapshot = models.CharField(max_length=150, blank=True)
    instrument_snapshot = models.CharField(max_length=100, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="inherit")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["lesson","student"], name="unique_lesson_participant")]
        ordering = ["name_snapshot", "id"]


class LessonNote(models.Model):
    """
    Detailed notes for a lesson with practice assignments
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    lesson = models.OneToOneField(Lesson, on_delete=models.CASCADE, related_name="note")
    teacher = models.ForeignKey(Teacher, on_delete=models.CASCADE, related_name="lesson_notes")

    # Content
    content = models.TextField()  # Rich text/Markdown
    practice_assignments = models.TextField(blank=True)
    homework = models.TextField(blank=True)

    # Repertoire worked on
    pieces_practiced = models.JSONField(default=list, blank=True)  # List of piece names

    # Progress tracking
    progress_rating = models.IntegerField(
        default=3,
        choices=[(i, str(i)) for i in range(1, 6)],
        help_text="1-5 rating of student progress",
    )
    strengths = models.TextField(blank=True)
    areas_for_improvement = models.TextField(blank=True)

    # Attachments (file paths in S3/MinIO)
    attachments = models.JSONField(default=list, blank=True)

    # Visibility
    visible_to_student = models.BooleanField(default=True)
    visible_to_parent = models.BooleanField(default=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "lesson_notes"
        ordering = ["-created_at"]

    def __str__(self):
        return f"Note for {self.lesson}"


class LessonBoardCategory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(Student, on_delete=models.CASCADE, related_name="board_categories")
    key = models.CharField(max_length=32, blank=True)
    name = models.CharField(max_length=100, blank=True)
    is_private = models.BooleanField(default=False)
    icon = models.CharField(max_length=24, default="folder")
    color = models.CharField(max_length=20, default="blue")
    position = models.PositiveIntegerField(default=0)
    width = models.PositiveSmallIntegerField(default=2)
    height = models.PositiveSmallIntegerField(default=2)
    hidden = models.BooleanField(default=False)
    collapsed = models.BooleanField(default=False)
    retired = models.BooleanField(default=False)

    class Meta:
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["student", "key"], condition=~models.Q(key=""), name="unique_board_category_key",
            ),
        ]


class RepertoireCreator(models.Model):
    """Reusable musical name, isolated to one studio."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="repertoire_creators")
    kind = models.CharField(max_length=8, choices=[("person", "Person"), ("group", "Group")])
    first_name = models.CharField(max_length=100, blank=True)
    last_name = models.CharField(max_length=100, blank=True)
    group_name = models.CharField(max_length=200, blank=True)
    name_key = models.CharField(max_length=64)

    @property
    def display_name(self):
        return self.group_name if self.kind == "group" else " ".join(x for x in (self.first_name, self.last_name) if x)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["studio", "name_key"], name="unique_repertoire_creator_key")]
        ordering = ["last_name", "first_name", "group_name", "id"]


class RepertoireWork(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    creator = models.ForeignKey(RepertoireCreator, on_delete=models.CASCADE, related_name="works")
    title = models.CharField(max_length=200)
    title_key = models.CharField(max_length=64)
    section_template = models.JSONField(default=dict, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["creator", "title_key"], name="unique_repertoire_work_key")]
        ordering = ["title", "id"]


class StudentGoal(models.Model):
    """
    Individual goals for students
    """

    STATUS_CHOICES = [
        ("", "No status"),
        ("planned", "Planned"),
        ("active", "Active"),
        ("paused", "Paused"),
        ("achieved", "Achieved"),
        ("abandoned", "Abandoned"),
    ]
    PRIORITY_CHOICES = [("", "No priority"), ("low", "Low"), ("normal", "Normal"), ("high", "High")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(Student, on_delete=models.CASCADE, related_name="goals")
    teacher = models.ForeignKey(
        Teacher, on_delete=models.CASCADE, related_name="student_goals", null=True, blank=True
    )

    # Goal details
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="active", blank=True)

    # Timeline
    target_date = models.DateField(null=True, blank=True)
    achieved_date = models.DateField(null=True, blank=True)

    # Progress
    progress_percentage = models.IntegerField(default=0, null=True, blank=True, help_text="0-100")

    repertoire_work = models.ForeignKey(RepertoireWork, null=True, blank=True, on_delete=models.SET_NULL, related_name="board_entries")

    # Legacy goals retain their IDs and historical permissions.
    legacy = models.BooleanField(default=True)
    category = models.ForeignKey(
        LessonBoardCategory, null=True, blank=True, on_delete=models.SET_NULL, related_name="entries"
    )
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    is_private = models.BooleanField(default=False)
    archived = models.BooleanField(default=False)
    priority = models.CharField(max_length=8, choices=PRIORITY_CHOICES, blank=True, default="")
    materials = models.ManyToManyField("resources.Resource", related_name="board_entries", blank=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "student_goals"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.student.user.get_full_name()}: {self.title}"


class LessonBoardComment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    entry = models.ForeignKey(StudentGoal, on_delete=models.CASCADE, related_name="board_comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    text = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]


class LessonPlan(models.Model):
    """
    Reusable lesson plan template with resources
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)

    # Relationships
    created_by = models.ForeignKey(
        Teacher, on_delete=models.CASCADE, related_name="created_lesson_plans"
    )
    resources = models.ManyToManyField(
        "resources.Resource", related_name="lesson_plans", blank=True
    )

    # Content
    content = models.TextField(help_text="Markdown content describing the plan structure")

    # Metadata
    estimated_duration_minutes = models.IntegerField(default=30)
    tags = models.JSONField(default=list, blank=True)

    # Visibility
    is_public = models.BooleanField(default=False)  # Visible to other teachers in studio

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "lesson_plans"
        ordering = ["-created_at"]

    def __str__(self):
        return self.title


class ExternalCalendarFeed(models.Model):
    """
    A user's subscription to an external iCal feed URL.
    Events are fetched and cached in ExternalCalendarEvent.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        "core.User",
        on_delete=models.CASCADE,
        related_name="external_calendar_feeds",
    )

    # Display settings
    name = models.CharField(max_length=200, help_text="Display name for this calendar")
    color = models.CharField(
        max_length=7,
        default="#6366f1",
        help_text="Hex color code for the calendar overlay (e.g. #6366f1)",
    )
    is_enabled = models.BooleanField(
        default=True, help_text="When disabled, events are hidden from the schedule"
    )

    # The iCal feed URL (webcal:// will be stored as https://)
    url = models.URLField(max_length=2000, help_text="iCal (.ics) feed URL")

    # Sync metadata
    last_synced_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(
        blank=True, help_text="Last fetch error message, if any"
    )

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "external_calendar_feeds"
        ordering = ["name"]

    def __str__(self):
        return f"{self.user.email} — {self.name}"


class ExternalCalendarEvent(models.Model):
    """
    A single event fetched and cached from an ExternalCalendarFeed.
    Deduplicated by (feed, uid) — the iCal UID field.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    feed = models.ForeignKey(
        ExternalCalendarFeed,
        on_delete=models.CASCADE,
        related_name="events",
    )

    # iCal UID — used for deduplication on re-sync
    uid = models.CharField(max_length=500)

    # Event fields
    title = models.CharField(max_length=500, blank=True)
    description = models.TextField(blank=True)
    location = models.CharField(max_length=500, blank=True)
    start_dt = models.DateTimeField()
    end_dt = models.DateTimeField()

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "external_calendar_events"
        ordering = ["start_dt"]
        unique_together = [("feed", "uid")]
        indexes = [
            models.Index(fields=["feed", "start_dt"]),
            models.Index(fields=["start_dt", "end_dt"]),
        ]

    def __str__(self):
        return f"{self.title} ({self.start_dt:%Y-%m-%d %H:%M})"


class ICloudCalendarSeries(models.Model):
    """One iCloud VEVENT resource (master and any recurrence overrides).

    UID, calendar URL and originating user identify the remote resource; never
    use the event title or time as an identity when updating or deleting.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        "core.User", on_delete=models.CASCADE, related_name="icloud_series"
    )
    studio = models.ForeignKey(
        Studio, on_delete=models.CASCADE, related_name="icloud_series"
    )
    calendar_url = models.URLField(max_length=2000)
    uid = models.CharField(max_length=500)
    remote_url = models.URLField(max_length=2000, blank=True)
    ical_data = models.TextField(blank=True)
    remote_hash = models.CharField(max_length=64, blank=True)
    group_booking = models.JSONField(default=dict, blank=True)
    title = models.CharField(max_length=500, blank=True)
    location = models.CharField(max_length=500, blank=True)
    student = models.ForeignKey(
        Student, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="icloud_series"
    )
    teacher = models.ForeignKey(
        Teacher, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="icloud_series"
    )
    last_error = models.TextField(blank=True)
    dismissed_notice = models.CharField(max_length=64, blank=True, default="")
    last_synced_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "icloud_calendar_series"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "calendar_url", "uid"],
                name="unique_icloud_series_owner_calendar_uid"
            )
        ]


class ICloudCalendarOccurrence(models.Model):
    """One occurrence of an iCloud series linked to one StudioSync lesson."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    series = models.ForeignKey(
        ICloudCalendarSeries, on_delete=models.CASCADE,
        related_name="occurrences"
    )
    recurrence_id = models.CharField(max_length=64)
    lesson = models.OneToOneField(
        Lesson, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="icloud_occurrence"
    )
    # Fingerprint of the lesson state at the last successful sync.
    synced_signature = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "icloud_calendar_occurrences"
        constraints = [
            models.UniqueConstraint(
                fields=["series", "recurrence_id"],
                name="unique_icloud_series_occurrence"
            )
        ]

class TeachingConceptProfile(models.Model):
    """Versioned pedagogical workspace, separate from legacy board data."""
    student = models.OneToOneField(Student, on_delete=models.CASCADE, related_name="teaching_concept")
    state = models.JSONField(default=dict, blank=True)
    revision = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)


class TeachingConceptBlock(models.Model):
    """Reusable studio-owned teaching block, independent of individual results."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    studio = models.ForeignKey(Studio, on_delete=models.CASCADE, related_name="teaching_concept_blocks")
    title = models.CharField(max_length=200)
    instructions = models.TextField(blank=True)
    minutes = models.PositiveSmallIntegerField(default=5)
    topics = models.JSONField(default=list)
    instruments = models.JSONField(default=list, blank=True)
    learning_goal = models.TextField(blank=True, default="")
    external_links = models.JSONField(default=list, blank=True)
    materials = models.ManyToManyField("resources.Resource", blank=True, related_name="+")
    library_links = models.ManyToManyField("resources.LinkLibraryEntry", blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["title", "id"]



class TeachingNoteContribution(models.Model):
    """The pupil's independently editable layer; the original resource is never
    rewritten by a pupil. The author label survives account changes."""
    resource = models.OneToOneField("resources.Resource", on_delete=models.CASCADE, related_name="teaching_contribution")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    author_name = models.CharField(max_length=300)
    content = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
