#!/usr/bin/env bash
# Use only on the hardened deployment. Secrets remain outside the repository.
set -euo pipefail
cd "$(dirname "$0")/.."
migration_file=/root/studiosync-secrets/migration.env
[[ $EUID == 0 && -r "$migration_file" ]] || { echo "Missing root-only migration credentials"; exit 1; }
unset STUDIO_APP_DATABASE_URL
docker compose --env-file .env --env-file "$migration_file" run --rm --no-deps backend python manage.py migrate "$@"
