#!/usr/bin/env bash
# Independent PostgreSQL and real MCP-SDD. Agent responses are replayed from the example.
set -euo pipefail
cd "$(dirname "$0")/../../SDD_v4"
export PATH="$(pg_config --bindir):$PATH"
export SDD_PYTHON_DOMAIN_PATH="$(realpath mcp_sdd/python)"
export PYTHONPATH="$SDD_PYTHON_DOMAIN_PATH${PYTHONPATH:+:$PYTHONPATH}"
export SDD_HOST_PYTHON="${SDD_HOST_PYTHON:-$HOME/.cache/sdd-v4/refinement/venv/bin/python}"
export PGHOST="$(mktemp -d /tmp/sdd-closure.XXXXXXXX)"
unset PGSERVICE PGHOSTADDR PGDATABASE PGUSER PGPORT
unset SDD_MCP_TEST_MODE
export SDD_AGENT_RUNTIME=fixture
export DATABASE_URL="postgresql+psycopg://mcp_sdd_runtime@/mcp_sdd?host=$PGHOST"
export MCP_SDD_HOST_DATABASE_URL="postgresql+psycopg://mcp_sdd_host@/mcp_sdd?host=$PGHOST"
export EMBEDDING_PROVIDER=local
mkdir -p ../artifact_session_agent/.data
export CLOSURE_ROOT="$(mktemp -d "$PWD/../artifact_session_agent/.data/closure-test.XXXXXXXX")"
export SDD_CREDENTIAL_DIR="$CLOSURE_ROOT/credentials" SDD_DATA_DIR="$CLOSURE_ROOT/state"
export SDD_PORT="${CLOSURE_API_PORT:-4383}" SDD_UI_PORT="${CLOSURE_UI_PORT:-5183}"
echo "Resultados en $CLOSURE_ROOT"
initdb -D "$PGHOST/db" -A trust --no-locale -E UTF8 >/dev/null
pg_ctl -D "$PGHOST/db" -l "$PGHOST/log" -o "-k $PGHOST -c listen_addresses=''" start
cleanup() {
  if [[ -n ${frontend:-} ]]; then kill "$frontend" 2>/dev/null || true; fi
  if [[ -n ${backend:-} ]]; then kill "$backend" 2>/dev/null || true; fi
  pg_ctl -D "$PGHOST/db" stop && rm -r -- "$PGHOST"
}
trap cleanup EXIT
psql -qX -v ON_ERROR_STOP=1 postgres <<'SQL'
CREATE ROLE mcp_sdd_host LOGIN;
CREATE ROLE mcp_sdd_runtime LOGIN;
CREATE DATABASE mcp_sdd;
SQL
(cd "$SDD_PYTHON_DOMAIN_PATH" && DATABASE_URL="postgresql+psycopg:///mcp_sdd?host=$PGHOST" "$SDD_HOST_PYTHON" -m alembic -c alembic.ini upgrade head) >"$CLOSURE_ROOT/migration.log" 2>&1
psql -qX -v ON_ERROR_STOP=1 mcp_sdd <<'SQL'
SELECT format('GRANT USAGE ON SCHEMA %I TO mcp_sdd_host,mcp_sdd_runtime;
 GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA %I TO mcp_sdd_host,mcp_sdd_runtime;
 GRANT USAGE ON ALL SEQUENCES IN SCHEMA %I TO mcp_sdd_host,mcp_sdd_runtime;',nspname,nspname,nspname)
 FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('information_schema','public') \gexec
REVOKE INSERT,UPDATE,DELETE ON core.human_validation_event,tasks.execution_run,verify.execution_receipt,
 verify.final_candidate,verify.test_preparation,verify.test_preparation_evidence FROM mcp_sdd_runtime;
SQL
if [[ ${1:-} == --scope ]]; then
  createdb mcp_sdd_test_scope -T mcp_sdd
  export EMBEDDING_PROVIDER=local
  export DATABASE_URL="${DATABASE_URL/\/mcp_sdd\?/\/mcp_sdd_test_scope?}"
  export MCP_SDD_TEST_DATABASE_URL="${MCP_SDD_HOST_DATABASE_URL/\/mcp_sdd\?/\/mcp_sdd_test_scope?}"
  export MCP_SDD_HOST_DATABASE_URL="$MCP_SDD_TEST_DATABASE_URL"
  export PYTHONPATH="$SDD_PYTHON_DOMAIN_PATH:${MCP_SDD_REPO_PATH:-../../mcp_sdd}/tests:${MCP_SDD_REPO_PATH:-../../mcp_sdd}:${PYTHONPATH:-}"
  "$SDD_HOST_PYTHON" -B -m pytest -q -o "markers=postgres_integration: disposable database" -p no:cacheprovider ../tests/copilot-turns/integration_scope.py
  exit
fi
wait_local() {
  for i in {1..100}; do
    kill -0 "$1" || return 1
    if curl --silent --fail "$2" >/dev/null; then
      sleep 0.3
      kill -0 "$1" && return 0
    fi
    sleep 0.2
  done
  return 1
}
server=packages/backend/src/server.ts
if [[ ${1:-} == --refinement ]]; then server=../tests/closure/refinement-server.ts; fi
node --import tsx "$server" >"$CLOSURE_ROOT/backend.log" 2>&1 &
backend=$!
wait_local "$backend" "http://127.0.0.1:$SDD_PORT/api/health"
if [[ ${1:-} == --refinement ]]; then
  node ../tests/closure/refinement-api.mjs >"$CLOSURE_ROOT/refinement.jsonl"
  cat "$CLOSURE_ROOT/refinement.jsonl"
  export RF16_BROWSER=1
else
node ../tests/scripts/test-form-api.mjs >"$CLOSURE_ROOT/form.json"
node ../tests/closure/api.mjs >"$CLOSURE_ROOT/api.jsonl"
fi
echo "API OK"
(cd packages/frontend && exec node ../../node_modules/vite/bin/vite.js) >"$CLOSURE_ROOT/vite.log" 2>&1 &
frontend=$!
wait_local "$frontend" "http://127.0.0.1:$SDD_UI_PORT/"
node ../tests/closure/browser.mjs >"$CLOSURE_ROOT/browser.jsonl"
echo "Playwright OK"
