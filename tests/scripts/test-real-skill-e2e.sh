#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../SDD_v4"

bin="$(pg_config --bindir)"
root="$(mktemp -d /tmp/sdd-real-skill-e2e.XXXXXXXX)"
port() { python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()'; }
pgport="$(port)"
uiport="$(port)"
backendport="$(port)"
manifest="$root/skill-versions.json"
mkdir -p ../artifact_session_agent/.playwright-artifacts
report="$(pwd)/../artifact_session_agent/.playwright-artifacts/real-skill-e2e-report-$(date +%Y%m%d-%H%M%S).json"
server_log="$(pwd)/../artifact_session_agent/.playwright-artifacts/real-skill-e2e-server-$(date +%Y%m%d-%H%M%S).log"
cleanup() {
  if [[ -f "$server_log" ]]; then cat "$server_log"; fi
  if [[ -f "$root/pgdata/postmaster.pid" ]]; then "$bin/pg_ctl" -D "$root/pgdata" -m fast -w stop >/dev/null; fi
  rm -rf -- "$root"
}
trap cleanup EXIT

browser_cache="$root/browsers"
mkdir -p "$browser_cache"
export SDD_REAL_E2E_BROWSERS_PATH="$browser_cache"
export SDD_E2E_TEST_BROWSER_PATH="$browser_cache"

unset PGSERVICE PGHOSTADDR PGOPTIONS PGDATABASE PGPASSWORD PGPORT PGUSER PGHOST
"$bin/initdb" -D "$root/pgdata" -A trust --no-locale -E UTF8 >/dev/null
"$bin/pg_ctl" -D "$root/pgdata" -l "$root/postgres.log" \
  -o "-h 127.0.0.1 -p $pgport -k $root" -w start >/dev/null
export PGHOST=127.0.0.1 PGPORT="$pgport" PGDATABASE=postgres PGUSER="$(id -un)"
for migration in skill_registry/migrations/00{1,2,3,4,5,6,7}-*.sql; do
  "$bin/psql" -X -v ON_ERROR_STOP=1 -q -f "$migration"
done
"$bin/psql" -X -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE ROLE sdd_skill_test LOGIN PASSWORD 'sdd-skill-test-only';
GRANT sdd_registry_delivery TO sdd_skill_test;
SQL
export SDD_REAL_SKILL_ADMIN_URL="postgresql://$PGUSER@127.0.0.1:$pgport/postgres"
export SDD_REAL_SKILL_SEED_MANIFEST="$manifest"
node --import tsx ../tests/e2e/seed-real-skill-registry.ts

export SDD_SKILL_DATABASE_URL="postgresql://sdd_skill_test:sdd-skill-test-only@127.0.0.1:$pgport/postgres"
export SDD_TEST_REAL_AGENTS=1
export SDD_SKILL_MODE=active
export SDD_SKILL_PROJECT='*'
export SDD_SKILL_PHASES=requirements,planning,execution,testing,documentation
export SDD_SKILL_TOKENIZER=fixture-v1
export SDD_E2E_UI_PORT="$uiport"
export SDD_E2E_BACKEND_PORT="$backendport"
export SDD_REAL_SKILL_REPORT="$report"
export SDD_E2E_SERVER_LOG="$server_log"
npx playwright test ../tests/e2e/skill-registry-harness.spec.ts
cat "$report"
