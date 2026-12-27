#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Uso:
  ./project_configuration/scaffold/create-project-structure.sh <directorio-padre> <nombre-proyecto>

Crea un proyecto en blanco con esta estructura:
  <directorio-padre>/
  ├── <nombre-proyecto>/          raíz de código y repositorio Git
  ├── tests/                      pruebas del proyecto
  └── artifact_session_agent/     planes, informes y TODO de agentes

El directorio padre debe no existir o estar vacío. No sobrescribe archivos.
EOF
}

if [[ $# -ne 2 || "$1" == "-h" || "$1" == "--help" ]]; then
  usage
  [[ $# -eq 2 ]] || exit 2
  exit 0
fi

parent=$1
project_name=$2

if [[ -z "$project_name" || "$project_name" == "." || "$project_name" == ".." || "$project_name" == */* ]]; then
  echo "Error: el nombre del proyecto debe ser un nombre de carpeta simple." >&2
  exit 2
fi

if [[ -e "$parent" && ! -d "$parent" ]]; then
  echo "Error: la ruta padre existe y no es un directorio: $parent" >&2
  exit 1
fi

if [[ -d "$parent" && -n "$(find "$parent" -mindepth 1 -maxdepth 1 -print -quit)" ]]; then
  echo "Error: el directorio padre ya existe y no está vacío: $parent" >&2
  exit 1
fi

mkdir -p "$parent"
mkdir "$parent/$project_name" "$parent/tests" "$parent/artifact_session_agent"
git -C "$parent/$project_name" init -q

cat <<EOF
Estructura creada en: $parent
Raíz para registrar en SDD_v4: $parent/$project_name
EOF
