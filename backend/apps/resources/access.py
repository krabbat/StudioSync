"""Shared policy for the material library and downloads."""

from django.db.models import Q

from apps.core.tenancy import studios_for_request

from .models import Resource, ResourceFolder


def material_studios(request):
    studios = studios_for_request(request)
    user = request.user
    if user.role == "admin":
        return studios.filter(owner=user)
    if user.role in ("student", "teacher"):
        profile = getattr(user, user.role + "_profile", None)
        return studios.filter(pk=profile.studio_id) if profile else studios.none()
    return studios


class FolderAccess:
    """Resolve each folder's ancestry once and deny invalid paths."""

    def __init__(self, studio_id, student_id=None):
        self.studio_id = studio_id
        self.student_id = student_id
        folders = ResourceFolder.objects.filter(studio_id=studio_id)
        self.rows = {row.pk: row for row in folders.only(
            "id", "parent_id", "kind", "student_id", "audience", "created_by_id"
        )}
        self.selected = set(
            folders.filter(shared_students=student_id).values_list("pk", flat=True)
        ) if student_id else set()
        self.rules = {None: ("general", None, "legacy", None)}
        for folder_id in self.rows:
            self.rule(folder_id)

    def rule(self, folder_id):
        # Resolve leaf-to-root iteratively, so depth is independent of Python's call stack.
        pending = {}
        current = folder_id
        while current not in self.rules and current not in pending and current in self.rows:
            row = self.rows[current]
            pending[current] = row
            current = row.parent_id
        rule = self.rules.get(current, ("blocked", None, None, None))
        for pk, row in reversed(pending.items()):
            zone, owner, audience, grant = rule
            if row.kind == "students" and row.parent_id is None:
                rule = ("students", None, None, None)
            elif row.kind == "personal" and zone == "students":
                rule = ("personal", row.student_id, None, None)
            elif row.kind != "normal" or zone == "students":
                rule = ("blocked", None, None, None)
            elif zone == "general" and row.audience != "inherit":
                rule = ("general", None, row.audience, pk)
            self.rules[pk] = rule
        return self.rules.get(folder_id, ("blocked", None, None, None))

    def general_shared(self, folder_id):
        zone, _, audience, grant = self.rule(folder_id)
        return zone == "general" and (
            audience == "all" or (audience == "selected" and grant in self.selected)
        )

    def personal(self, folder_id):
        zone, owner, _, _ = self.rule(folder_id)
        return zone == "personal" and owner is not None and owner == self.student_id

    def student_folders(self, visible_resources):
        ids = {pk for pk in self.rows if self.personal(pk) or self.general_shared(pk)}
        frontier = list(visible_resources.exclude(folder=None).values_list("folder_id", flat=True))
        visited = set()
        while frontier:
            pk = frontier.pop()
            if pk in visited:
                continue
            visited.add(pk)
            zone, _, audience, _ = self.rule(pk)
            if zone == "general" and audience == "legacy":
                ids.add(pk)
                parent = self.rows[pk].parent_id
                if parent:
                    frontier.append(parent)
        return ids

    def student_deletable_folders(self, user_id):
        personal = [pk for pk in self.rows if self.personal(pk)]
        blocked = set(ResourceFolder.objects.filter(parent_id__in=personal).exclude(
            studio_id=self.studio_id, kind="normal", created_by_id=user_id,
        ).values_list("parent_id", flat=True))
        blocked.update(Resource.objects.filter(folder_id__in=personal).exclude(
            studio_id=self.studio_id, uploaded_by_id=user_id, checkouts__isnull=True,
        ).values_list("folder_id", flat=True))
        frontier = list(blocked)
        while frontier:
            parent = self.rows[frontier.pop()].parent_id
            if parent in self.rows and parent not in blocked:
                blocked.add(parent)
                frontier.append(parent)
        return {
            pk for pk in personal if self.rows[pk].kind == "normal" and pk not in blocked
            and self.rows[pk].created_by_id == user_id
        }

    def general_folders(self, *, include_private=True):
        return [
            pk for pk in self.rows if self.rule(pk)[0] == "general"
            and (include_private or self.rule(pk)[2] != "admin")
        ]


def resources_visible_to_student(queryset, student, *, allow_personal=True, allow_folder_grants=True, access=None):
    """Apply inherited, personal and legacy grants in one scoped queryset."""
    access = access or FolderAccess(student.studio_id, student.pk)
    shared = [pk for pk in access.rows if access.general_shared(pk)]
    legacy = [
        pk for pk in access.rows
        if access.rule(pk)[0] == "general" and access.rule(pk)[2] == "legacy"
    ]
    grants = Q(is_public=True) | Q(shared_with_students=student) | Q(
        band__in=student.bands.filter(studio_id=student.studio_id)
    )
    visible = (Q(folder__isnull=True) | Q(folder_id__in=legacy + shared)) & grants
    if allow_folder_grants:
        visible |= (Q(folder__isnull=True) | Q(folder_id__in=shared)) & Q(
            inherits_folder_access=True, band__isnull=True, shared_with_students__isnull=True,
        )
    if allow_personal:
        visible |= Q(folder_id__in=[pk for pk in access.rows if access.personal(pk)])
    return queryset.filter(studio_id=student.studio_id).filter(visible).distinct()


def resources_outside_personal(queryset, access):
    return queryset.filter(Q(folder__isnull=True) | Q(folder_id__in=access.general_folders(include_private=False)))


def family_material_members(request):
    """Only explicit, current grants; no access inferred from kinship."""
    from apps.core.views.family_access import portal_grants, allowed_students
    from apps.core.models import Student
    ids = set()
    for grant in portal_grants(request.user):
        ids.update(allowed_students(grant).values_list("pk", flat=True))
    pupils = Student.objects.filter(pk__in=ids)
    pinned = getattr(request, "studio", None)
    if pinned:
        pupils = pupils.filter(studio_id=pinned.pk)
    return pupils


def family_material_resources(queryset, request):
    # Apply the same general-library policy as the granted pupil, including
    # inherited folder access. Private pupil folders remain separate.
    ids = set()
    for student in family_material_members(request):
        ids.update(resources_visible_to_student(queryset, student,
            allow_personal=False, allow_folder_grants=True).values_list("pk", flat=True))
    return queryset.filter(pk__in=ids)


def family_material_folder_ids(request, studio_id):
    ids = set()
    for student in family_material_members(request).filter(studio_id=studio_id):
        access = FolderAccess(studio_id, student.pk)
        resources = resources_visible_to_student(Resource.objects.all(), student,
            access=access, allow_personal=False, allow_folder_grants=True)
        # Include shared folders (even empty ones), as in the pupil library.
        ids.update(pk for pk in access.rows if access.general_shared(pk))
        # Also expose paths to explicitly shared legacy files.
        for pk in resources.exclude(folder=None).values_list("folder_id", flat=True):
            visited = set()
            while pk and pk not in visited and access.rule(pk)[0] == "general" and access.rule(pk)[2] != "admin":
                visited.add(pk)
                ids.add(pk)
                pk = access.rows[pk].parent_id
    return ids
