#!/usr/bin/env bash
# Root-only, encrypted disaster recovery bundle. Never write plaintext database
# dumps or configuration archives to disk. Do not pass passwords as arguments.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[[ $EUID == 0 ]] || { echo "Run as root."; exit 1; }
for cmd in docker gpg tar sha256sum git openssl; do
    command -v "$cmd" >/dev/null || { echo "Missing command: $cmd"; exit 1; }
done
mode=${1:-}
case "$mode" in create|create-verify|archive-legacy) ;; verify) [[ $# == 2 ]] || exit 2 ;; *) echo "Usage: bash scripts/secure-backup.sh create | create-verify | verify PATH | archive-legacy"; exit 2 ;; esac
base=/root/studiosync-backups
install -d -m 700 "$base" /root/.gnupg
stage=
restore_id=
running=()
cleanup() {
    rc=$?
    trap - EXIT
    if [[ -n "$restore_id" ]]; then docker rm -f -v "$restore_id" >/dev/null 2>&1 || true; fi
    if [[ -n "$stage" ]]; then rm -rf -- "$stage"; fi
    if (( ${#running[@]} )); then
        docker compose start "${running[@]}" || rc=1
    fi
    unset password confirmation
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

IFS= read -r -s -p "Backup-Passphrase (nicht SECRET_KEY): " password </dev/tty
echo
[[ -n "$password" ]] || { echo "Empty passphrase."; exit 1; }
if [[ "$mode" == create || "$mode" == create-verify || "$mode" == archive-legacy ]]; then
    [[ ${#password} -ge 20 ]] || { echo "Mindestens 20 Zeichen verwenden."; exit 1; }
    IFS= read -r -s -p "Passphrase wiederholen: " confirmation </dev/tty
    echo
    [[ "$password" == "$confirmation" ]] || { echo "Passphrases differ."; exit 1; }
    unset confirmation
fi
enc() {
    gpg --no-options --batch --pinentry-mode loopback --no-symkey-cache --passphrase-fd 3 \
        --symmetric --cipher-algo AES256 --compress-algo none --output "$1" 3<<<"$password"
}
dec() {
    gpg --no-options --batch --pinentry-mode loopback --no-symkey-cache --passphrase-fd 3 \
        --decrypt "$1" 3<<<"$password"
}
db() {
    docker compose exec -T db sh -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec "$@"' sh "$@"
}
if [[ "$mode" == create || "$mode" == create-verify ]]; then
    [[ -r .env && -r /root/studiosync-secrets/migration.env ]] || { echo "Missing recovery configuration."; exit 1; }
    backend_id=$(docker compose ps -aq backend)
    [[ -n "$backend_id" ]] || { echo "Backend container missing."; exit 1; }
    stage=$(mktemp -d "$base/.staging.XXXXXXXX")
    stamp=$(date -u +%Y%m%dT%H%M%SZ)
    bundle="$base/studiosync-$stamp.tar"
    [[ ! -e "$bundle" ]] || exit 1
    running_services=$(docker compose ps --status running --services)
    while IFS= read -r service; do
        case "$service" in frontend|backend|q_cluster) running+=("$service");; esac
    done <<< "$running_services"
    if (( ${#running[@]} )); then docker compose stop "${running[@]}"; fi
    db pg_dump -w -U studio_user -d studiosync -Fc | enc "$stage/database.gpg"
    db pg_dumpall -w -U studio_user --globals-only | enc "$stage/roles.gpg"
    db sh -c 'p=$(psql -X -w -U studio_user -d studiosync -Atc "SHOW hba_file"); cat "$p"' | enc "$stage/pg_hba.gpg"
    # Same named volumes, mounted read-only. No database or network access.
    docker run --rm --network none --volumes-from "$backend_id":ro postgres:16-alpine \
        tar -C /app -cf - media ha-diagnostics | enc "$stage/media.gpg"
    files=(opt/studiosync/.env root/studiosync-secrets/migration.env)
    for path in /opt/studiosync/docker-compose*.yml /opt/studiosync/docker-compose*.yaml; do
        [[ ! -f "$path" ]] || files+=("${path#/}")
    done
    tar -C / -cf - "${files[@]}" | enc "$stage/config.gpg"
    # Verify decryption and format before publishing the finished bundle.
    dec "$stage/database.gpg" | docker compose exec -T db pg_restore --exit-on-error --file=/dev/null
    dec "$stage/roles.gpg" >/dev/null
    dec "$stage/pg_hba.gpg" >/dev/null
    dec "$stage/media.gpg" | tar -tf - >/dev/null
    dec "$stage/config.gpg" | tar -tf - >/dev/null
    printf 'format=studiosync-secure-v1\nutc=%s\ncommit=%s\npostgres=16\n' "$stamp" "$(git rev-parse HEAD)" > "$stage/manifest.txt"
    (cd "$stage"; sha256sum database.gpg roles.gpg pg_hba.gpg media.gpg config.gpg manifest.txt > SHA256SUMS)
    tar -C "$stage" -cf "$stage/bundle.tar" database.gpg roles.gpg pg_hba.gpg media.gpg config.gpg manifest.txt SHA256SUMS
    mv -- "$stage/bundle.tar" "$bundle"
    chmod 600 "$bundle"
    if (( ${#running[@]} )); then
        docker compose start "${running[@]}"
        running=()
    fi
    echo "BACKUP OK: $bundle"
    rm -rf -- "$stage"; stage=
    if [[ "$mode" == create ]]; then exit 0; fi
elif [[ "$mode" == verify ]]; then
    bundle=$(realpath -- "$2")
fi
if [[ "$mode" == verify || "$mode" == create-verify ]]; then
    [[ -f "$bundle" ]] || exit 1
    stage=$(mktemp -d "$base/.verify.XXXXXXXX")
    for member in database.gpg roles.gpg pg_hba.gpg media.gpg config.gpg manifest.txt SHA256SUMS; do
        tar -xOf "$bundle" "$member" > "$stage/$member"
    done
    (cd "$stage"; sha256sum database.gpg roles.gpg pg_hba.gpg media.gpg config.gpg manifest.txt | cmp - SHA256SUMS)
    if ! dec "$stage/config.gpg" >/dev/null; then
        echo "Entschluesselung fehlgeschlagen. Passphrase oder verschluesselte Datei stimmt nicht. Keine Wiederherstellung ausgefuehrt." >&2
        exit 1
    fi
    dec "$stage/config.gpg" | tar -tf - >/dev/null
    dec "$stage/pg_hba.gpg" >/dev/null
    # A disposable database, no production volumes, no external connectivity.
    restore_id="studiosync-restore-test-$(openssl rand -hex 8)"
    docker run --rm -d --name "$restore_id" --network none \
        -e POSTGRES_USER=restore_admin -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" \
        -e POSTGRES_DB=postgres postgres:16-alpine >/dev/null
    for i in {1..60}; do
        if docker exec "$restore_id" pg_isready -U restore_admin -d postgres >/dev/null 2>&1; then
            # Wait for the final TCP listener, not the init-only Unix socket.
            if docker exec "$restore_id" pg_isready -h 127.0.0.1 -U restore_admin -d postgres >/dev/null 2>&1; then break; fi
        fi
        sleep 1
    done
    docker exec "$restore_id" pg_isready -h 127.0.0.1 -U restore_admin -d postgres
    dec "$stage/roles.gpg" | docker exec -i "$restore_id" psql -X -v ON_ERROR_STOP=1 -U restore_admin -d postgres >/dev/null
    dec "$stage/database.gpg" | docker exec -i "$restore_id" pg_restore --exit-on-error --create -U restore_admin -d postgres
    docker exec "$restore_id" psql -X -v ON_ERROR_STOP=1 -U restore_admin -d studiosync -c \
        "SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM students) AS students, (SELECT count(*) FROM lessons) AS lessons, (SELECT count(*) FROM invoices) AS invoices;"
    docker exec "$restore_id" mkdir -p /tmp/restored-media
    dec "$stage/media.gpg" | docker exec -i "$restore_id" tar -C /tmp/restored-media -xf -
    docker exec "$restore_id" sh -c 'test -d /tmp/restored-media/media && test -d /tmp/restored-media/ha-diagnostics && find /tmp/restored-media/media -type f | wc -l'
    echo "RESTORE TEST OK (database, roles, media; production unchanged)"
elif [[ "$mode" == archive-legacy ]]; then
    # Only operate on known old root-owned dumps. Keep originals until the
    # encrypted copy has been independently decrypted and compared.
    shopt -s nullglob
    for original in /root/studiosync-security-backup/*.dump; do
        [[ -f "$original" && ! -L "$original" ]] || continue
        target="$base/legacy-$(basename "$original").gpg"
        if [[ ! -e "$target" ]]; then
            stage=$(mktemp -d "$base/.legacy.XXXXXXXX")
            enc "$stage/copy.gpg" < "$original"
            actual=$(dec "$stage/copy.gpg" | sha256sum)
            expected=$(sha256sum < "$original")
            [[ "$actual" == "$expected" ]] || { echo "Verification failed."; exit 1; }
            mv -- "$stage/copy.gpg" "$target"
            rm -rf -- "$stage"; stage=
        else
            actual=$(dec "$target" | sha256sum)
            expected=$(sha256sum < "$original")
            [[ "$actual" == "$expected" ]] || { echo "Existing encrypted copy differs."; exit 1; }
        fi
        echo "Encrypted and verified: $target"
        read -rp "Unverschluesseltes Original $original entfernen? [ja/NEIN] " answer
        if [[ "$answer" == ja ]]; then rm -- "$original"; fi
    done
else
    echo "Usage: bash scripts/secure-backup.sh create | create-verify | verify PATH | archive-legacy"
    exit 2
fi
