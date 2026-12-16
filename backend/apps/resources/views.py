"""Studio-scoped virtual folder and material library endpoints."""

from pathlib import Path

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import FileResponse, Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils.functional import cached_property
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import BasePermission, SAFE_METHODS
from rest_framework.response import Response

from apps.core.models import Studio
from apps.core.permissions import StaffWritePermission

from .access import (FolderAccess, material_studios, resources_outside_personal,
    resources_visible_to_student, family_material_members, family_material_resources, family_material_folder_ids)
from .models import MaterialPdfMark, MaterialPlayback, MaterialPracticePair, Resource, ResourceFolder
from .personal import provision_studio
from .operations import DeleteFields, TransferFields, delete_material, erase, subtree, transfer_material
from .practice import MarkBatchFields, PlaybackFields, PracticePairFields, is_material_format, material_file_version
from .serializers import ResourceFolderSerializer, ResourceSerializer
from .uploads import MAX_BATCH_BYTES, MAX_BATCH_FILES, validate_upload
from .thumbnails import ThumbnailBusy, ThumbnailUnsupported, get_thumbnail, source_info


def detect_resource_type(file):
    content_type = getattr(file, "content_type", "") or ""
    if content_type == "application/pdf" or Path(file.name).suffix.lower() == ".pdf":
        return "pdf"
    for prefix in ("audio", "video", "image"):
        if content_type.startswith(prefix + "/"):
            return prefix
    return "other"


def reject(code):
    raise ValidationError({"code": code})


class MaterialPagination(PageNumberPagination):
    page_size_query_param = "page_size"
    max_page_size = 200


class MaterialPermission(BasePermission):
    def has_permission(self, request, view):
        actor = request.user
        if not actor.is_authenticated:
            return False
        if request.method in SAFE_METHODS or actor.role in ("admin", "teacher"):
            return True
        if actor.role == "parent" or request.query_params.get("family") == "1":
            # These operations only write private, per-login playback settings.
            return view.action in {"playback", "practice_pair"}
        return actor.role == "student" and view.action in {
            "create", "partial_update", "destroy", "bulk_upload", "playback", "practice_pair", "pdf_marks", "markdown",
        }


class MaterialScope:
    @cached_property
    def family_mode(self):
        return self.request.user.role == "parent" or (
            self.request.user.role == "student" and self.request.query_params.get("family") == "1"
        )

    @cached_property
    def student(self):
        actor = self.request.user
        return getattr(actor, "student_profile", None) if actor.role == "student" and not self.family_mode else None

    @cached_property
    def studio(self):
        if self.family_mode:
            return Studio.objects.filter(pk__in=family_material_members(self.request).values("studio_id")).order_by("created_at").first()
        return material_studios(self.request).order_by("created_at").first()

    @cached_property
    def access(self):
        return FolderAccess(self.studio.pk, self.student.pk if self.student else None)

    def lock_studio(self):
        if not self.studio:
            raise PermissionDenied()
        Studio.objects.select_for_update().get(pk=self.studio.pk)
        self.__dict__.pop("access", None)

    def check_target(self, folder):
        target = folder.pk if folder else None
        zone, _, audience, _ = self.access.rule(target)
        actor = self.request.user
        if self.student:
            if not self.access.personal(target):
                raise PermissionDenied()
        elif actor.role == "admin" and zone in ("general", "personal"):
            return
        elif actor.role == "teacher" and zone == "general" and audience != "admin":
            return
        else:
            raise PermissionDenied()

    def check_same_boundary(self, source_id, target_id):
        source = self.access.rule(source_id)
        target = self.access.rule(target_id)
        # Different effective audiences or personal boundaries require the transfer endpoint.
        if source[:3] != target[:3] or (source[2] == "selected" and source[3] != target[3]):
            reject("use_transfer")


class PublicResourceViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ResourceSerializer
    permission_classes = [StaffWritePermission]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter, DjangoFilterBackend]
    filterset_fields = ["resource_type", "instrument", "category"]
    search_fields = ["title", "description", "tags", "composer"]
    ordering_fields = ["created_at", "title"]

    def get_queryset(self):
        studios = material_studios(self.request)
        user = self.request.user
        qs = Resource.objects.filter(is_public=True, studio__in=studios).select_related(
            "studio", "uploaded_by", "folder"
        )
        if user.role == "parent":
            return family_material_resources(Resource.objects.filter(is_public=True).select_related(
                "studio", "uploaded_by", "folder"), self.request)
        student = getattr(user, "student_profile", None) if user.role == "student" else None
        if student:
            return resources_visible_to_student(qs, student, allow_personal=False)
        allowed = Q(folder__isnull=True)
        for studio_id in studios.values_list("pk", flat=True):
            access = FolderAccess(studio_id)
            visible = access.general_folders(include_private=user.role == "admin")
            if user.role not in ("admin", "teacher"):
                visible = [pk for pk in visible if access.rule(pk)[2] == "legacy"]
            allowed |= Q(studio_id=studio_id, folder_id__in=visible)
        return qs.filter(allowed)


class ResourceFolderViewSet(MaterialScope, viewsets.ModelViewSet):
    serializer_class = ResourceFolderSerializer
    permission_classes = [MaterialPermission]
    pagination_class = MaterialPagination
    filter_backends = [filters.SearchFilter, DjangoFilterBackend]
    filterset_fields = ["parent"]
    search_fields = ["name"]

    @cached_property
    def visible_folder_ids(self):
        if self.family_mode:
            return family_material_folder_ids(self.request, self.studio.pk)
        resources = resources_visible_to_student(
            Resource.objects.all(), self.student, access=self.access
        )
        return self.access.student_folders(resources)

    def get_queryset(self):
        if not self.studio:
            return ResourceFolder.objects.none()
        folders = ResourceFolder.objects.filter(studio=self.studio)
        role = self.request.user.role
        if self.family_mode:
            return folders.filter(pk__in=self.visible_folder_ids)
        if role == "admin":
            return folders
        if role == "teacher":
            return folders.filter(pk__in=self.access.general_folders(include_private=False))
        if self.student:
            return folders.filter(pk__in=self.visible_folder_ids)
        return folders.none()

    @cached_property
    def deletable_folder_ids(self):
        return self.access.student_deletable_folders(self.request.user.pk)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if (self.student or self.family_mode) and self.studio:
            context["visible_folder_ids"] = self.visible_folder_ids
        return context

    def _grants(self, data, folder=None):
        if not {"audience", "shared_students"} & data.keys():
            return
        if self.request.user.role != "admin":
            raise PermissionDenied()
        target_id = folder.pk if folder else getattr(data.get("parent"), "pk", None)
        if self.access.rule(target_id)[0] != "general":
            raise PermissionDenied()
        audience = data.get("audience", folder.audience if folder else "inherit")
        pupils = data.get("shared_students")
        if data.get("audience") == "legacy":
            reject("invalid_audience")
        if audience == "selected":
            if pupils is None and folder and folder.shared_students.exists():
                return
            if not pupils:
                reject("select_students")
        elif pupils:
            reject("select_students")
        elif folder:
            data["shared_students"] = []

    @transaction.atomic
    def perform_create(self, serializer):
        self.lock_studio()
        actor = self.request.user
        data = serializer.validated_data
        self.check_target(data.get("parent"))
        self._grants(data)
        if actor.role == "admin" and not data.get("parent") and "audience" not in data:
            data["audience"] = "all"
        try:
            with transaction.atomic():
                serializer.save(created_by=actor, studio=self.studio)
        except IntegrityError:
            reject("name_conflict")

    @transaction.atomic
    def perform_update(self, serializer):
        self.lock_studio()
        folder = get_object_or_404(ResourceFolder, pk=serializer.instance.pk, studio=self.studio)
        if folder.kind != "normal":
            raise PermissionDenied()
        self.check_target(folder)
        serializer.instance = folder
        data = serializer.validated_data
        if self.student:
            if (folder.name == "Notizen" and folder.parent_id and folder.parent.kind == "personal") or set(self.request.data) - {"name"} or folder.created_by_id != self.request.user.pk:
                raise PermissionDenied()
        self._grants(data, folder)
        if "parent" in data:
            parent = data["parent"]
            self.check_target(parent)
            self.check_same_boundary(folder.parent_id, getattr(parent, "pk", None))
            ancestors = {folder.pk}
            pk = getattr(parent, "pk", None)
            while pk:
                if pk in ancestors:
                    reject("folder_cycle")
                ancestors.add(pk)
                row = self.access.rows.get(pk)
                if row is None:
                    reject("invalid_folder")
                pk = row.parent_id
        try:
            with transaction.atomic():
                serializer.save()
        except IntegrityError:
            reject("name_conflict")

    @transaction.atomic
    def perform_destroy(self, instance):
        self.lock_studio()
        folder = get_object_or_404(ResourceFolder, pk=instance.pk, studio=self.studio)
        if folder.kind != "normal":
            raise PermissionDenied()
        self.check_target(folder)
        if not self.student:
            if folder.children.exists() or folder.resources.exists():
                reject("nonempty_folder")
            folder.delete()
            return
        folders, resources = subtree(self, folder)
        actor_id = self.request.user.pk
        if (folder.name == "Notizen" and folder.parent_id and folder.parent.kind == "personal") or any(row.created_by_id != actor_id for row in folders) or any(
            row.category in ("studiosync_text_note", "studiosync_handwritten_note") or row.uploaded_by_id != actor_id or row.checkout_count for row in resources
        ):
            raise PermissionDenied()
        erase(folder, folders, resources)

    @action(detail=False, methods=["post"], url_path="provision-students")
    def provision_students(self, request):
        if request.user.role != "admin" or not self.studio:
            raise PermissionDenied()
        return Response({"created": provision_studio(self.studio)})


class ResourceViewSet(MaterialScope, viewsets.ModelViewSet):
    serializer_class = ResourceSerializer
    permission_classes = [MaterialPermission]
    pagination_class = MaterialPagination
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter, DjangoFilterBackend]
    filterset_fields = ["resource_type", "instrument", "category"]
    search_fields = ["title", "description", "tags", "composer"]
    ordering_fields = ["created_at", "title", "file_size", "resource_type"]

    def get_queryset(self):
        if not self.studio:
            return Resource.objects.none()
        actor = self.request.user
        qs = Resource.objects.filter(studio=self.studio).select_related("uploaded_by", "folder", "band")
        if self.family_mode:
            qs = family_material_resources(qs, self.request)
        elif self.student:
            own = resources_visible_to_student(qs, self.student, access=self.access)
            # Viewer requests do not carry the family list parameter.
            # Only safe object reads can use the additional grant.
            if (self.request.method in SAFE_METHODS and self.action != "list") or self.action in ("playback", "practice_pair"):
                qs = qs.filter(Q(pk__in=own.values("pk")) |
                    Q(pk__in=family_material_resources(qs, self.request).values("pk")))
            else:
                qs = own
        elif actor.role == "teacher":
            qs = resources_outside_personal(qs, self.access)
        elif actor.role != "admin":
            return qs.none()
        if self.action == "list":
            band = self.request.query_params.get("band")
            folder = self.request.query_params.get("folder")
            if band:
                qs = qs.filter(band_id=self.checked_uuid(band))
            elif self.request.query_params.get("include_bands") != "true" or actor.role != "admin":
                qs = qs.filter(band__isnull=True)
            if folder == "root":
                qs = qs.filter(folder__isnull=True)
            elif folder:
                qs = qs.filter(folder_id=self.checked_uuid(folder))
        return qs

    @action(detail=True, methods=["get", "patch"], url_path="markdown")
    @transaction.atomic
    def markdown(self, request, pk=None):
        from apps.lessons import text_notes
        if request.method == "PATCH":
            self.lock_studio()
        resource = self.get_object()
        if request.method == "PATCH":
            resource = get_object_or_404(Resource.objects.select_for_update(), pk=resource.pk, studio=self.studio)
        if not resource.file or Path(resource.file.name).suffix.lower() != ".md":
            raise Http404
        can_edit = False
        if request.user.role in ("admin", "teacher", "student"):
            try:
                self.check_target(resource.folder)
                can_edit = not self.student or (resource.uploaded_by_id == request.user.pk and resource.category not in ("studiosync_text_note", "studiosync_handwritten_note"))
            except PermissionDenied:
                pass
        if request.method == "PATCH" and not can_edit:
            raise PermissionDenied()
        content = text_notes.read_markdown(resource)
        if request.method == "PATCH":
            serializer = text_notes.TextNoteInput(data={**request.data, "id": str(resource.pk)})
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data
            if content != data["markdown"]:
                if text_notes.version_for(resource, content) != data["version"]:
                    return Response({"code": "note_conflict"}, status=409)
                content = data["markdown"]
                if resource.category == text_notes.CATEGORY:
                    resource.title = text_notes.note_title(resource, content, resource.created_at)
                text_notes.replace_markdown(resource, content)
        return Response({**text_notes.metadata(resource, content), "markdown": content, "can_edit": can_edit})

    @action(detail=True, methods=["get"], url_path="thumbnail")
    def thumbnail(self, request, pk=None):
        # get_object applies the exact same studio/role/student grants as original media.
        resource = self.get_object()
        try:
            _, version = source_info(resource)
            etag = '"' + str(resource.pk) + "-" + version + '"'
            if request.headers.get("If-None-Match") == etag:
                response = HttpResponse(status=304)
            else:
                path, rendered_version = get_thumbnail(resource)
                if version != rendered_version:
                    raise ThumbnailBusy()
                response = FileResponse(path.open("rb"), content_type="image/png")
            response["ETag"] = etag
        except ThumbnailUnsupported:
            response = HttpResponse(status=415)
        except (ThumbnailBusy, OSError):
            response = HttpResponse(status=202)
            response["Retry-After"] = "2"
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Authorization"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "sandbox; default-src 'none'"
        return response

    @action(detail=True, methods=["get", "put"])
    @transaction.atomic
    def playback(self, request, pk=None):
        if request.method == "PUT":
            self.lock_studio()
        resource = self.get_object()
        if not is_material_format(resource, "audio"):
            raise Http404
        key = {"user": request.user, "resource": resource}
        filename = resource.file.name
        if request.method == "PUT":
            fields = PlaybackFields(data=request.data)
            fields.is_valid(raise_exception=True)
            defaults = {"filename": filename, **fields.validated_data}
            entry, _ = MaterialPlayback.objects.update_or_create(**key, defaults=defaults)
        else:
            entry = MaterialPlayback.objects.filter(**key, filename=filename).first()
        return Response({"position": entry.position if entry else 0})

    @action(detail=True, methods=["get", "put", "delete"], url_path="practice-pair")
    @transaction.atomic
    def practice_pair(self, request, pk=None):
        if request.method != "GET":
            self.lock_studio()
        resource = self.get_object()
        if is_material_format(resource, "audio"):
            if request.method != "GET":
                raise Http404
            # Recheck access to both endpoints, including historic associations.
            score_ids = MaterialPracticePair.objects.filter(user=request.user, audio=resource).order_by("-pk").values_list("pdf_id", flat=True)
            visible = self.get_queryset()
            for score_id in score_ids:
                score = visible.filter(pk=score_id).first()
                if score and is_material_format(score, "score"):
                    return Response({"pdf": self.get_serializer(score).data})
            return Response({"pdf": None})
        pdf = resource
        if not is_material_format(pdf, "score"):
            raise Http404
        key = {"user": request.user, "pdf": pdf}
        if request.method == "DELETE":
            MaterialPracticePair.objects.filter(**key).delete()
            return Response(status=204)
        if request.method == "PUT":
            fields = PracticePairFields(data=request.data)
            fields.is_valid(raise_exception=True)
            audio = get_object_or_404(self.get_queryset(), pk=fields.validated_data["audio"])
            if not is_material_format(audio, "audio"):
                raise Http404
            # Refresh the row so the newest explicit preference is the reverse lookup.
            # Keep other scores' forward pairings intact.
            MaterialPracticePair.objects.filter(**key).delete()
            MaterialPracticePair.objects.create(**key, audio=audio)
        else:
            audio_id = MaterialPracticePair.objects.filter(**key).values_list("audio_id", flat=True).first()
            audio = self.get_queryset().filter(pk=audio_id).first() if audio_id else None
        return Response({"audio": self.get_serializer(audio).data if audio and is_material_format(audio, "audio") else None})

    @action(detail=True, methods=["get", "patch"], url_path="pdf-marks")
    @transaction.atomic
    def pdf_marks(self, request, pk=None):
        if request.method == "PATCH":
            self.lock_studio()
        resource = self.get_object()
        zone, student_id, _, _ = self.access.rule(resource.folder_id)
        if zone != "personal" or not student_id or not is_material_format(resource, "pdf"):
            raise Http404
        version = material_file_version(resource)
        marks = MaterialPdfMark.objects.filter(resource=resource, student_id=student_id, version=version)
        staff = request.user.role in ("admin", "teacher")
        if request.method == "PATCH":
            batch = MarkBatchFields(data=request.data)
            batch.is_valid(raise_exception=True)
            data = batch.validated_data
            if data["version"] != version:
                return Response({"code": "material_changed"}, status=409)
            upsert = {item["id"]: item for item in data["upsert"]}
            existing = MaterialPdfMark.objects.in_bulk([*upsert, *data["remove"]])
            for mark in existing.values():
                if (
                    mark.resource_id != resource.pk or mark.version != version or mark.student_id != student_id
                    or (not staff and mark.author_id != request.user.pk)
                ):
                    raise PermissionDenied()
            for item in upsert.values():
                mark_id = item["id"]
                drawing = {key: value for key, value in item.items() if key not in {"id", "page"}}
                mark = existing.get(mark_id)
                if mark:
                    mark.page = item["page"]
                    mark.drawing = drawing
                    mark.save(update_fields=["page", "drawing"])
                else:
                    MaterialPdfMark.objects.create(
                        id=mark_id, resource=resource, student_id=student_id, version=version,
                        author=request.user, page=item["page"], drawing=drawing,
                    )
            marks.filter(pk__in=data["remove"]).delete()
            return Response(status=204)
        result = [
            {"id": mark.pk, "page": mark.page, **mark.drawing, "can_edit": staff or mark.author_id == request.user.pk}
            for mark in marks.order_by("pk")
        ]
        return Response({"version": version, "marks": result})

    @staticmethod
    def checked_uuid(value):
        try:
            return ResourceFolder._meta.pk.to_python(value)
        except DjangoValidationError:
            reject("invalid_folder")

    def _defaults(self, folder):
        folder_id = folder.pk if folder else None
        zone, _, _, _ = self.access.rule(folder_id)
        return {
            "studio": self.studio,
            "uploaded_by": self.request.user,
            "inherits_folder_access": zone == "general" and (
                folder is not None or self.request.user.role == "admin"
            ),
        }

    @transaction.atomic
    def perform_create(self, serializer):
        self.lock_studio()
        data = serializer.validated_data
        folder = data.get("folder")
        self.check_target(folder)
        if self.student and (set(self.request.data) - {"title", "file", "folder"} or not data.get("file")):
            raise PermissionDenied()
        kwargs = self._defaults(folder)
        if self.student:
            kwargs.update(resource_type=detect_resource_type(data["file"]), is_public=False)
        if "is_public" in data or data.get("band"):
            kwargs["inherits_folder_access"] = False
        serializer.save(**kwargs)

    @transaction.atomic
    def perform_update(self, serializer):
        self.lock_studio()
        resource = get_object_or_404(Resource, pk=serializer.instance.pk, studio=self.studio)
        serializer.instance = resource
        self.check_target(resource.folder)
        if self.student:
            if resource.category in ("studiosync_text_note", "studiosync_handwritten_note") or set(self.request.data) - {"title"} or resource.uploaded_by_id != self.request.user.pk:
                raise PermissionDenied()
        if "folder" in serializer.validated_data:
            folder = serializer.validated_data["folder"]
            self.check_target(folder)
            self.check_same_boundary(resource.folder_id, getattr(folder, "pk", None))
        kwargs = {"inherits_folder_access": False} if "is_public" in serializer.validated_data else {}
        serializer.save(**kwargs)

    @transaction.atomic
    def perform_destroy(self, instance):
        self.lock_studio()
        instance = get_object_or_404(Resource, pk=instance.pk, studio=self.studio)
        self.check_target(instance.folder)
        if self.student:
            if instance.category in ("studiosync_text_note", "studiosync_handwritten_note") or instance.uploaded_by_id != self.request.user.pk or instance.checkouts.exists():
                raise PermissionDenied()
        instance.delete()

    @action(detail=False, methods=["post"], url_path="transfer")
    def transfer(self, request):
        if request.user.role != "admin":
            raise PermissionDenied()
        payload = TransferFields(data=request.data)
        payload.is_valid(raise_exception=True)
        return Response(transfer_material(self, payload.validated_data))

    @action(detail=False, methods=["post"], url_path="delete-entry")
    def delete_entry(self, request):
        if request.user.role != "admin":
            raise PermissionDenied()
        payload = DeleteFields(data=request.data)
        payload.is_valid(raise_exception=True)
        delete_material(self, payload.validated_data)
        return Response(status=204)

    @action(detail=False, methods=["post"], url_path="bulk-upload", parser_classes=[MultiPartParser, FormParser])
    def bulk_upload(self, request):
        files = request.FILES.getlist("files")
        if not files or len(files) > MAX_BATCH_FILES or sum(file.size for file in files) > MAX_BATCH_BYTES:
            reject("upload_batch")
        if self.student and set(request.data) - {"files", "folder"}:
            raise PermissionDenied()
        if not self.studio:
            raise PermissionDenied()
        folder_id = self.checked_uuid(request.data.get("folder")) if request.data.get("folder") else None
        # Check the target before touching storage, then recheck under the write lock.
        folder = get_object_or_404(ResourceFolder, pk=folder_id, studio=self.studio) if folder_id else None
        self.check_target(folder)
        created, errors = [], []
        for file in files:
            resource = None
            try:
                validate_upload(file)
                with transaction.atomic():
                    self.lock_studio()
                    folder = get_object_or_404(ResourceFolder, pk=folder_id, studio=self.studio) if folder_id else None
                    self.check_target(folder)
                    resource = Resource(
                        title=Path(file.name).stem[:200].strip() or file.name[:200],
                        resource_type=request.data.get("resource_type") or detect_resource_type(file),
                        description=request.data.get("description", ""),
                        category=request.data.get("category", ""),
                        folder=folder, file=file, file_size=file.size,
                        mime_type=getattr(file, "content_type", ""),
                        **self._defaults(folder),
                    )
                    resource.full_clean(exclude=["studio", "uploaded_by"])
                    resource.save()
                created.append(resource)
            except ValidationError as exc:
                errors.append({"file": file.name, "code": str(exc.detail.get("code", "invalid_upload"))})
            except (DjangoValidationError, IntegrityError, OSError):
                if resource and resource.file._committed:
                    resource.file.delete(save=False)
                errors.append({"file": file.name, "code": "invalid_upload"})
        data = self.get_serializer(created, many=True).data
        return Response({"created": data, "errors": errors}, status=201 if created else 400)
