#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Uso: $0 <nombre_base> <nombre_usuario>" >&2
  echo "La contraseña se solicita de forma interactiva." >&2
}

if [[ $# -ne 2 ]]; then
  usage
  exit 2
fi

db_name=$1
db_user=$2

# Restrict names so they can be safely quoted as PostgreSQL identifiers.
for identifier in "$db_name" "$db_user"; do
  if [[ ! "$identifier" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ]]; then
    echo "Error: usa nombres de hasta 63 caracteres: letras, números y guion bajo; no empieces por número." >&2
    exit 2
  fi
done

if [[ ! -t 0 ]]; then
  echo "Error: ejecuta el script desde una terminal para introducir la contraseña." >&2
  exit 2
fi

read -r -s -p "Contraseña para el usuario $db_user: " db_password
echo
if [[ -z "$db_password" ]]; then
  echo "Error: la contraseña no puede estar vacía." >&2
  exit 2
fi

export SDD_NEW_DB_PASSWORD="$db_password"
unset db_password

psql_args=(-X -v ON_ERROR_STOP=1 -d postgres)
# sudo changes the operating-system identity to root, which usually has no
# matching PostgreSQL role. Use the standard local administrator role then.
if [[ $(id -u) -eq 0 && -z "${PGUSER:-}" ]]; then
  psql_args+=(-U postgres)
fi

psql "${psql_args[@]}" \
  -v db_name="$db_name" -v db_user="$db_user" \
  -v db_password="$SDD_NEW_DB_PASSWORD" <<'SQL'
CREATE ROLE :"db_user" LOGIN PASSWORD :'db_password';
CREATE DATABASE :"db_name" OWNER :"db_user";
SQL

unset SDD_NEW_DB_PASSWORD
echo "Base de datos '$db_name' creada; '$db_user' es su propietario."
