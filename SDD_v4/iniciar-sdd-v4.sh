#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

UI_URL="http://127.0.0.1:5173"
LOG_FILE="$PROJECT_DIR/.data/dev-server.log"
mkdir -p "$PROJECT_DIR/.data"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "No encuentro Node.js y npm. Instala Node.js 22 y vuelve a iniciar SDD v4."
  read -r -p "Pulsa Enter para cerrar..."
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [[ "$NODE_MAJOR" != "22" ]]; then
  echo "SDD v4 requiere Node.js 22; se encontró Node.js $(node --version)."
  read -r -p "Pulsa Enter para cerrar..."
  exit 1
fi

if [[ ! -x "$PROJECT_DIR/node_modules/.bin/concurrently" ]]; then
  echo "Instalando dependencias de SDD v4..."
  npm install
fi

if curl --silent --fail "$UI_URL" >/dev/null 2>&1; then
  echo "SDD v4 ya responde en $UI_URL. Abriendo Chrome..."
else
  echo "Iniciando backend (127.0.0.1:4123) e interfaz (127.0.0.1:5173)..."
  npm run dev >"$LOG_FILE" 2>&1 &
  SERVER_PID=$!
  trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT INT TERM

  READY=0
  for _ in {1..60}; do
    if curl --silent --fail "$UI_URL" >/dev/null 2>&1; then
      READY=1
      break
    fi
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      break
    fi
    sleep 1
  done

  if [[ "$READY" != "1" ]]; then
    echo "SDD v4 no pudo iniciar. Revisa el registro: $LOG_FILE"
    tail -n 30 "$LOG_FILE" 2>/dev/null || true
    read -r -p "Pulsa Enter para cerrar..."
    exit 1
  fi
fi

CHROME=""
for candidate in google-chrome-stable google-chrome chrome; do
  if command -v "$candidate" >/dev/null 2>&1; then
    CHROME="$(command -v "$candidate")"
    break
  fi
done

if [[ -n "$CHROME" ]]; then
  "$CHROME" "$UI_URL" >/dev/null 2>&1 &
else
  echo "No encuentro Google Chrome. Instálalo para abrir automáticamente $UI_URL."
  read -r -p "Pulsa Enter para cerrar..."
fi

if [[ -n "${SERVER_PID:-}" ]]; then
  wait "$SERVER_PID"
fi
