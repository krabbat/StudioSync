"""Preview or append the reviewed MUSart catalog; never edit existing rows."""
from uuid import UUID

from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError, connection, transaction
from django.db.migrations.recorder import MigrationRecorder

from apps.core.models import Studio
from apps.lessons.models import TeachingConceptBlock
from apps.lessons.teaching_concept_serializers import SharedBlockSerializer
from apps.lessons.teaching_library import (
    LIBRARY_ROOT, PAYLOAD_FIELDS, LibraryError, content_key, load_library, normalized, stable_id,
)


class Command(BaseCommand):
    help = "Preview or append MUSart teaching blocks; existing rows are never modified."

    def add_arguments(self, parser):
        target = parser.add_mutually_exclusive_group(required=True)
        target.add_argument("--studio", type=UUID, help="Explicit studio UUID")
        target.add_argument("--only-studio", action="store_true",
                            help="Use the studio only if exactly one exists in the database")
        parser.add_argument("--expected-count", type=int, required=True)
        parser.add_argument("--expected-sha", help="SHA-256 printed by preview; required for apply")
        parser.add_argument("--expected-new", type=int, help="New row count printed by preview; required for apply")
        parser.add_argument("--apply", action="store_true", help="Insert new rows after all checks")

    def handle(self, *args, **options):
        try:
            manifest, records, sha = load_library(LIBRARY_ROOT)
        except LibraryError as exc:
            raise CommandError(str(exc)) from exc

        if options["expected_count"] != len(records) or not records:
            raise CommandError(f"Expected {options['expected_count']} records, found {len(records)}; no changes.")
        self.stdout.write(f"Library {manifest['version']}: {len(records)} records; SHA-256 {sha}")

        if options["apply"] and (options["expected_sha"] is None or options["expected_new"] is None):
            raise CommandError("Apply requires --expected-sha and --expected-new from preview.")
        if options["expected_sha"] is not None and options["expected_sha"] != sha:
            raise CommandError("Package checksum mismatch; no changes.")

        # Use the same input validation as the existing shared block API.
        validated = []
        for sid, payload in records:
            serializer = SharedBlockSerializer(data=payload)
            if not serializer.is_valid():
                raise CommandError(f"{sid}: {serializer.errors}; no changes.")
            validated.append((sid, dict(serializer.validated_data)))
        if ("lessons", "0024_teaching_block_library") not in MigrationRecorder(connection).applied_migrations():
            raise CommandError("Migration lessons.0024_teaching_block_library is not applied; no changes.")

        try:
            with transaction.atomic():
                self.import_records(options, validated)
        except IntegrityError as exc:
            raise CommandError("Database conflict; import transaction rolled back.") from exc

    def import_records(self, options, records):
        studios = Studio.objects.all()
        if options["apply"]:
            # Serializes this command's concurrent imports for the same studio.
            studios = studios.select_for_update()
        if options["only_studio"]:
            candidates = list(studios.order_by("pk")[:2])
            if len(candidates) != 1:
                raise CommandError("Expected exactly one studio; specify --studio UUID instead.")
            studio = candidates[0]
        else:
            try:
                studio = studios.get(pk=options["studio"])
            except Studio.DoesNotExist as exc:
                raise CommandError("Target studio does not exist.") from exc
        if not studio.is_active:
            raise CommandError("Target studio is inactive; no changes.")
        self.stdout.write(f"Studio: {studio.name} ({studio.pk})")

        rows = list(TeachingConceptBlock.objects.filter(studio=studio))
        by_id = {row.pk: row for row in rows}
        by_title, by_content = {}, {}
        for row in rows:
            data = {field: getattr(row, field) for field in PAYLOAD_FIELDS}
            by_title.setdefault(normalized(row.title), []).append(row.pk)
            key = content_key(data)
            if all(key):
                by_content.setdefault(key, []).append(row.pk)
        target_ids = {stable_id(studio.pk, sid) for sid, _ in records}
        # Never adopt a UUID belonging to another studio.
        if TeachingConceptBlock.objects.filter(pk__in=target_ids).exclude(studio=studio).exists():
            raise CommandError("Stable UUID already belongs to a different studio; no changes.")

        pending, conflicts = [], []
        unchanged = preserved = 0
        for sid, payload in records:
            pk = stable_id(studio.pk, sid)
            if pk in by_id:
                existing = by_id[pk]
                if all(getattr(existing, field) == payload[field] for field in PAYLOAD_FIELDS):
                    unchanged += 1
                else:
                    preserved += 1
                    self.stdout.write(f"PRESERVED {sid}: {existing.title} (existing row differs)")
                continue
            title = normalized(payload["title"])
            key = content_key(payload)
            matches = set(by_title.get(title, [])) | set(by_content.get(key, []))
            if matches:
                conflicts.append(sid)
                self.stdout.write(f"CONFLICT {sid}: {payload['title']} (existing title or content)")
                continue
            pending.append((pk, payload))
        self.stdout.write(f"New: {len(pending)}; unchanged: {unchanged}; preserved: {preserved}; conflicts: {len(conflicts)}")
        if conflicts:
            raise CommandError("Resolve conflicts before importing; no changes.")
        if options["expected_new"] is not None and len(pending) != options["expected_new"]:
            raise CommandError("New row count differs from preview; no changes.")
        if options["apply"]:
            TeachingConceptBlock.objects.bulk_create([
                TeachingConceptBlock(id=pk, studio=studio, **payload) for pk, payload in pending
            ])
            self.stdout.write(self.style.SUCCESS(f"Applied: {len(pending)} new rows; no existing rows updated or deleted."))
        else:
            self.stdout.write(self.style.SUCCESS("Preview only; no database changes."))
