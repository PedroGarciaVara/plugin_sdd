#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bin="$(pg_config --bindir)"
root="$(mktemp -d /tmp/sdd-registry.XXXXXXXX)"
cleanup() {
  if [[ -f "$root/data/postmaster.pid" ]]; then
    "$bin/pg_ctl" -D "$root/data" -m fast -w stop >/dev/null
  fi
  rm -rf -- "$root"
}
trap cleanup EXIT
unset PGSERVICE PGHOSTADDR PGOPTIONS PGDATABASE PGPASSWORD PGPORT PGUSER PGHOST
"$bin/initdb" -D "$root/data" -A trust --no-locale -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$root/data" -l "$root/server.log" -o "-c listen_addresses='' -k $root" -w start >/dev/null
export PGHOST="$root" PGDATABASE=postgres PGUSER="$(id -un)" PGPORT=5432
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -f packages/backend/src/skill-registry/001-registry.sql
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -f packages/backend/src/skill-registry/002-roles.sql
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -f packages/backend/src/skill-registry/003-document-role.sql
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -f packages/backend/src/skill-registry/004-search-metadata.sql
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -f packages/backend/src/skill-registry/005-outcomes.sql
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -f packages/backend/src/skill-registry/006-documentation-phase.sql
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -f packages/backend/src/skill-registry/007-context-selection-metadata.sql
node --import tsx --test tests/skill-registry/postgres.test.ts
"$bin/pg_dump" -n skill_registry -Fc -f "$root/registry.dump"
"$bin/createdb" registry_restore
"$bin/pg_restore" --exit-on-error -d registry_restore "$root/registry.dump"
for database in postgres registry_restore; do
  "$bin/psql" -XAt -v ON_ERROR_STOP=1 -d "$database" -c \
    "SELECT revision_id,version_id,body_digest,encode(sha256(convert_to(body,'UTF8')),'hex')
     FROM skill_registry.publication JOIN skill_registry.skill_version ON version_id=id
     ORDER BY revision_id,version_id" > "$root/$database.digests"
done
test -s "$root/postgres.digests"
cmp "$root/postgres.digests" "$root/registry_restore.digests"
"$bin/psql" -X -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE ROLE registry_rotation_test LOGIN PASSWORD 'first-fixture';
GRANT sdd_registry_reader TO registry_rotation_test;
SQL
sed -i '1i local all registry_rotation_test scram-sha-256' "$root/data/pg_hba.conf"
"$bin/pg_ctl" -D "$root/data" reload >/dev/null
PGPASSWORD=first-fixture "$bin/psql" -w -XAt -U registry_rotation_test -c 'SELECT count(*) FROM skill_registry.publication' >/dev/null
"$bin/psql" -X -v ON_ERROR_STOP=1 -q -c "ALTER ROLE registry_rotation_test PASSWORD 'second-fixture'"
if PGPASSWORD=first-fixture "$bin/psql" -w -XAt -U registry_rotation_test -c 'SELECT 1' >"$root/old-password.log" 2>&1; then
  exit 1
fi
PGPASSWORD=second-fixture "$bin/psql" -w -XAt -U registry_rotation_test -c 'SELECT count(*) FROM skill_registry.publication' >/dev/null
