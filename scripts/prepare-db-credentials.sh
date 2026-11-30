#!/usr/bin/env bash
# Run as root on the existing server AFTER creating the restricted roles.
# Never print credentials or put the migration password in the runtime .env.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[[ $EUID == 0 && -f .env ]] || { echo "Run as root with an existing .env"; exit 1; }
secret_dir=/root/studiosync-secrets
migration_file="$secret_dir/migration.env"
if grep -Eq '^[[:space:]]*STUDIO_APP_DATABASE_URL=' .env || [[ -e "$migration_file" ]]; then
    echo "Restricted credentials already configured or partially prepared; stopping."
    exit 1
fi
install -d -m 700 "$secret_dir"
chmod 600 .env
app_password=$(openssl rand -hex 32)
migration_password=$(openssl rand -hex 32)
{
    printf "BEGIN;\nSET LOCAL password_encryption = 'scram-sha-256';\n"
    printf "ALTER ROLE studio_app LOGIN PASSWORD '%s';\n" "$app_password"
    printf "ALTER ROLE studio_migrator LOGIN PASSWORD '%s';\n" "$migration_password"
    printf "GRANT UPDATE ON ALL SEQUENCES IN SCHEMA public TO studio_app;\n"
    printf "ALTER DEFAULT PRIVILEGES FOR ROLE studio_migrator IN SCHEMA public GRANT UPDATE ON SEQUENCES TO studio_app;\n"
    printf "COMMIT;\n"
} | docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U studio_user -d studiosync
printf 'STUDIO_APP_DATABASE_URL=postgresql://studio_migrator:%s@db:5432/studiosync\n' "$migration_password" > "$migration_file"
printf '\nSTUDIO_APP_DATABASE_URL=postgresql://studio_app:%s@db:5432/studiosync\n' "$app_password" >> .env
echo "Restricted login credentials configured. Existing containers unchanged."
