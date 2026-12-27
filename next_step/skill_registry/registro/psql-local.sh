#!/usr/bin/env bash
# Ejecutar como proceso independiente para aislar las variables de PostgreSQL.
set -eu
config="$(dirname -- "${BASH_SOURCE[0]}")/.env"
if [[ ! -r "$config" ]]; then
  echo 'Falta el archivo local .env junto a psql-local.sh' >&2
  exit 1
fi
set -a
source "$config"
set +a
: "${PGUSER:?Falta PGUSER}" "${PGPASSWORD:?Falta PGPASSWORD}"
: "${PGHOST:?Falta PGHOST}" "${PGPORT:?Falta PGPORT}" "${PGDATABASE:?Falta PGDATABASE}"
unset PGHOSTADDR PGSERVICE
exec psql -X -w -v ON_ERROR_STOP=1 "$@"
