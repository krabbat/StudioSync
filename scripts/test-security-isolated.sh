#!/usr/bin/env bash
# Tests run against disposable PostgreSQL and Redis, NEVER the production volumes.
set -euo pipefail
cd "$(dirname "$0")/.."
name="studiosync-security-test-$$"
net="$name-net"
pg="$name-db"
redis="$name-redis"
test_password=$(openssl rand -hex 24)
cleanup() {
    docker rm -f "$pg" "$redis" >/dev/null 2>&1 || true
    docker network rm "$net" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create --internal "$net" >/dev/null
docker run --rm -d --name "$pg" --network "$net" --network-alias db -e POSTGRES_USER=test_user -e POSTGRES_PASSWORD="$test_password" -e POSTGRES_DB=studiosync_test postgres:16-alpine >/dev/null
docker run --rm -d --name "$redis" --network "$net" --network-alias redis redis:alpine >/dev/null
for i in {1..45}; do
    if docker exec "$pg" pg_isready -U test_user -d studiosync_test >/dev/null 2>&1; then break; fi
    sleep 1
done
docker exec "$pg" pg_isready -U test_user -d studiosync_test
docker run --rm --network "$net" \
    -e DATABASE_URL="postgresql://test_user:$test_password@db:5432/studiosync_test" \
    -e REDIS_URL=redis://redis:6379/0 -e SECRET_KEY=isolated-security-test-only-secret \
    -e DEBUG=False -e ALLOWED_HOSTS=testserver,localhost -e HA_ATTENDANCE_DIAGNOSTICS=0 \
    studiosync-backend python -m pytest -o addopts= -q \
      tests/api/test_musart_access_boundaries.py tests/api/test_authorization.py tests/api/test_family_billing_portal.py tests/api/test_encrypted_credentials_and_media.py tests/core/test_backup.py
