# MUSart Teaching Library – pilot 0.1

German teaching content for practical evaluation. Twenty original structured records, 23 background sources. No student data or third-party files. The sources explain methodological background, not proven efficacy of individual exercises. The UI localisation and database models are unchanged. The source schema preserves metadata for future filtering and language support.

- `manifest.json`: version, count and explicit module list.
- `instruments/`, `general/`: stable source IDs; never recycle IDs or change the namespace.
- `sources.json`: references, limitations, and rights information; no remote fetching during import.
- `schema.json`: documented source record shape. The importer performs its own structural checks and uses the existing SharedBlockSerializer for API validation.
- `Pilotbausteine.md`: readable editorial pilot.

## Import

Use a database backup and a quiet period without concurrent manual block creation. The target database must already have lessons migration 0024. Do not apply migrations implicitly. Run the Django management command from the new backend image:

    python manage.py import_teaching_library --only-studio --expected-count 20

If multiple studios exist, replace --only-studio with --studio STUDIO_UUID. Preview prints target studio, source SHA-256 and number of new rows. Verify them. Then explicitly apply:

    python manage.py import_teaching_library --only-studio --expected-count 20 --expected-sha SHA_FROM_PREVIEW --expected-new NEW_FROM_PREVIEW --apply

Repeat with a fresh preview and --expected-new 0 for an unchanged library. A studio-scoped UUIDv5 ensures stable row identity. Existing UUIDs are always preserved, even if the user has edited them. Suspicious matching manual titles or contents block the entire operation; resolve manually, no auto-merge. The database transaction is atomic. No existing records, student profiles, materials, permissions, or link-library records are written. No files are downloaded. The command serializes concurrent imports by locking the studio row; manual creation via the UI does not share this lock. Without a persisted deletion ledger, manually deleted seeded blocks may be recreated by a later import; review the preview. No automatic import at startup or deployment.

Tests:

    python -m pytest -o addopts= -q tests/api/test_teaching_library_import.py

Run DB tests only in an isolated test database, not against production tables. Future releases add modules/records and update the manifest count; the current cumulative catalog is append-only at import. Changes to previously imported blocks are not silently applied. English content variants need a separate design decision.
