"""Transactional admin operations on virtual material entries."""

import hashlib
import logging
from pathlib import PurePosixPath
from unicodedata import normalize

from django.core.files import File
from django.db import IntegrityError, transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from .models import Resource, ResourceFolder

LOG = logging.getLogger(__name__)
MAX_TREE_ROWS = 1000


class MaterialConflict(APIException):
    status_code = 409


class EntryFields(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["folder", "resource"])
    id = serializers.UUIDField()


class TransferFields(EntryFields):
    operation = serializers.ChoiceField(choices=["copy", "move"])
    target = serializers.UUIDField(allow_null=True)
    resolution = serializers.ChoiceField(choices=["overwrite", "rename", "skip"], required=False)
    new_name = serializers.CharField(max_length=320, required=False)
    conflict_token = serializers.CharField(max_length=64, required=False)
    confirm_publish = serializers.BooleanField(default=False)


class DeleteFields(EntryFields):
    confirmed = serializers.BooleanField()


def error(code):
    raise ValidationError({"code": code})


def entry(scope, kind, pk):
    model = ResourceFolder if kind == "folder" else Resource
    row = get_object_or_404(model, pk=pk, studio=scope.studio)
    if kind == "folder":
        if row.kind != "normal":
            raise PermissionDenied()
        scope.check_target(row)
    else:
        scope.check_target(row.folder)
    return row


def subtree(scope, folder):
    if folder is None:
        return [], []
    ids = {folder.pk}
    folders = [folder]
    frontier = [folder.pk]
    while frontier:
        children = list(ResourceFolder.objects.filter(parent_id__in=frontier).prefetch_related("shared_students")[:MAX_TREE_ROWS + 1])
        frontier = []
        for child in children:
            if child.pk in ids or child.studio_id != scope.studio.pk or child.kind != "normal":
                error("protected_tree")
            ids.add(child.pk)
            folders.append(child)
            frontier.append(child.pk)
        if len(ids) > MAX_TREE_ROWS:
            error("tree_limit")
    resources = list(Resource.objects.filter(folder_id__in=ids).annotate(
        checkout_count=Count("checkouts"),
    ).prefetch_related("shared_with_students")[:MAX_TREE_ROWS + 1])
    if len(resources) + len(folders) > MAX_TREE_ROWS:
        error("tree_limit")
    if any(row.studio_id != scope.studio.pk for row in resources):
        error("protected_tree")
    return folders, resources


def tree_for_entry(scope, row):
    if isinstance(row, ResourceFolder):
        return subtree(scope, row)
    row.checkout_count = row.checkouts.count()
    return [], [row]


def erase(row, folders, resources):
    if any(resource.checkout_count for resource in resources):
        error("has_checkouts")
    if folders:
        Resource.objects.filter(pk__in=[resource.pk for resource in resources]).delete()
        ResourceFolder.objects.filter(pk__in=[folder.pk for folder in folders]).delete()
    else:
        row.delete()


def delete_material(scope, data):
    if not data["confirmed"]:
        error("confirm_delete")
    with transaction.atomic():
        scope.lock_studio()
        row = entry(scope, data["kind"], data["id"])
        folders, resources = tree_for_entry(scope, row)
        erase(row, folders, resources)


def conflicts(scope, target, name, source, copy):
    folders = ResourceFolder.objects.filter(studio=scope.studio, parent=target)
    resources = Resource.objects.filter(studio=scope.studio, folder=target)
    if not copy:
        if isinstance(source, ResourceFolder):
            folders = folders.exclude(pk=source.pk)
        else:
            resources = resources.exclude(pk=source.pk)
    key = normalize("NFC", name).casefold()
    matches = []
    for queryset, field in ((folders, "name"), (resources, "title")):
        for pk, value in queryset.values_list("pk", field).iterator(chunk_size=200):
            if normalize("NFC", value).casefold() == key:
                matches.append(queryset.get(pk=pk))
                if len(matches) == 2:
                    return matches
    return matches


def conflict_token(folders, resources):
    state = sorted(f"{row.pk}:{row.updated_at.isoformat()}" for row in folders + resources)
    return hashlib.sha256("|".join(state).encode()).hexdigest()


def replacement(scope, matches, data, source):
    if not matches:
        return None
    if len(matches) == 1 and not (
        isinstance(matches[0], ResourceFolder) and matches[0].kind != "normal"
    ) and matches[0].pk != source.pk:
        candidate = matches[0]
        if isinstance(candidate, ResourceFolder) == isinstance(source, ResourceFolder):
            folders, resources = tree_for_entry(scope, candidate)
            token = conflict_token(folders, resources)
            if not any(row.checkout_count for row in resources) and source.pk not in {row.pk for row in folders}:
                if data.get("resolution") == "overwrite" and data.get("conflict_token") == token:
                    return candidate, folders, resources
                raise MaterialConflict({
                    "code": "name_conflict", "token": token,
                    "replace_tree": isinstance(candidate, ResourceFolder),
                })
    raise MaterialConflict({"code": "name_conflict"})


def remap_audience(source_zone, target_zone, resource, actor):
    if source_zone == target_zone == "general":
        return
    resource.uploaded_by = actor
    if target_zone == "personal" or source_zone == "personal":
        resource.is_public = False
        resource.inherits_folder_access = False


def eligible_personal_publication(source_rule, target_rule, resource, pupils):
    return (
        source_rule[0] == "personal" and target_rule[0] == "general"
        and target_rule[2] != "admin" and resource.band_id is None and not pupils
    )


def copy_file(source, dest, written):
    if not source.file:
        return
    original = PurePosixPath(source.file.name).name
    with source.file.open("rb") as stream:
        dest.file.save(original, File(stream), save=False)
    written.append((dest.file.storage, dest.file.name))


def copy_entry(scope, folders, resources, target, name, source_rule, target_rule, written):
    actor = scope.request.user
    mapping = {}
    source_zone, target_zone = source_rule[0], target_rule[0]
    preserve_grants = source_zone == target_zone == "general"
    for index, row in enumerate(folders):
        copied = ResourceFolder.objects.create(
            studio=scope.studio, parent=target if index == 0 else mapping[row.parent_id],
            name=name if index == 0 else row.name, created_by=actor,
            audience=row.audience if preserve_grants else "inherit",
        )
        if preserve_grants:
            copied.shared_students.set(row.shared_students.all())
        mapping[row.pk] = copied

    for row in resources:
        columns = {
            field.attname: getattr(row, field.attname)
            for field in Resource._meta.concrete_fields
            if field.name not in {"id", "created_at", "updated_at", "file", "folder", "uploaded_by"}
        }
        dest = Resource(**columns, uploaded_by=actor, folder=mapping.get(row.folder_id, target))
        if not folders:
            dest.title = name
        remap_audience(source_zone, target_zone, dest, actor)
        pupils = list(row.shared_with_students.all())
        if eligible_personal_publication(source_rule, target_rule, row, pupils):
            dest.inherits_folder_access = target is None or target_rule[2] != "legacy"
            dest.is_public = target is not None and target_rule[2] == "legacy"
        copy_file(row, dest, written)
        dest.save()
        if pupils:
            dest.shared_with_students.set(pupils)


def move_entry(scope, source, folders, resources, target, name, source_rule, target_rule):
    actor = scope.request.user
    source_zone, target_zone = source_rule[0], target_rule[0]
    keep_ownership = source_rule[:2] == target_rule[:2]
    if folders:
        source.parent = target
        source.name = name
        source.save(update_fields=["parent", "name", "updated_at"])
        if not keep_ownership:
            ResourceFolder.objects.filter(pk__in=[folder.pk for folder in folders]).update(
                audience="inherit", created_by=actor,
            )
            for folder in folders:
                folder.shared_students.clear()
    else:
        source.folder = target
        source.title = name
        source.save(update_fields=["folder", "title", "updated_at"])

    if not keep_ownership:
        for resource in resources:
            resource.uploaded_by = actor
            remap_audience(source_zone, target_zone, resource, actor)
            if eligible_personal_publication(source_rule, target_rule, resource, list(resource.shared_with_students.all())):
                resource.inherits_folder_access = target is None or target_rule[2] != "legacy"
                resource.is_public = target is not None and target_rule[2] == "legacy"
            resource.save(update_fields=["uploaded_by", "is_public", "inherits_folder_access", "updated_at"])


def transfer_material(scope, data):
    written = []
    try:
        with transaction.atomic():
            scope.lock_studio()
            return _transfer(scope, data, written)
    except Exception as exc:
        # Files created by this request have separate names and are discarded on rollback.
        for storage, name in written:
            try:
                storage.delete(name)
            except OSError:
                LOG.warning("Could not discard a rolled-back material file")
        if isinstance(exc, OSError):
            error("storage_failure")
        if isinstance(exc, IntegrityError):
            raise MaterialConflict({"code": "name_conflict"}) from None
        raise


def _transfer(scope, data, written):
    source = entry(scope, data["kind"], data["id"])
    is_folder = isinstance(source, ResourceFolder)
    copy = data["operation"] == "copy"
    target = get_object_or_404(ResourceFolder, pk=data["target"], studio=scope.studio) if data["target"] else None
    scope.check_target(target)
    target_id = target.pk if target else None
    folders, resources = tree_for_entry(scope, source)
    if target_id in {row.pk for row in folders}:
        error("folder_cycle")
    if copy and any(row.is_physical_item or row.resource_type == "physical" or row.checkout_count for row in resources):
        error("physical_copy")
    old_parent = source.parent_id if is_folder else source.folder_id
    source_rule = scope.access.rule(source.pk if is_folder else old_parent)
    target_rule = scope.access.rule(target_id)
    if data.get("resolution") == "skip":
        return {"result": "skipped"}
    if (
        (copy or old_parent != target_id) and target_rule[0] == "general" and target_rule[2] != "admin"
        and (source_rule[:3] != target_rule[:3] or source_rule[2] == "selected" and source_rule[3] != target_rule[3])
        and not data["confirm_publish"]
    ):
        raise MaterialConflict({"code": "confirm_publish"})
    if source_rule[:2] != target_rule[:2] and any(row.checkout_count for row in resources):
        error("has_checkouts")
    old_name = source.name if is_folder else source.title
    name = data.get("new_name", old_name) if data.get("resolution") == "rename" else old_name
    if not name or len(name) > (320 if is_folder else 200):
        error("invalid_name")
    if not copy and old_parent == target_id and name == old_name:
        return {"result": "skipped"}
    replace = replacement(scope, conflicts(scope, target, name, source, copy), data, source)
    if replace:
        candidate, subfolders, subresources = replace
        erase(candidate, subfolders, subresources)
    if copy:
        copy_entry(scope, folders, resources, target, name, source_rule, target_rule, written)
    else:
        move_entry(scope, source, folders, resources, target, name, source_rule, target_rule)
    return {"result": "copied" if copy else "moved"}
