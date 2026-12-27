import json
import os
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import sqlite3
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent


def configuration():
    return int(os.environ.get("PORT", "8000")), os.environ.get(
        "DB_PATH", "registros.sqlite3"
    )


def valid_email(email):
    if email.count("@") != 1 or any(char.isspace() for char in email):
        return False
    local, domain = email.split("@")
    return bool(local and domain and re.search(r"[^.]\.[^.]", domain))


class Handler(BaseHTTPRequestHandler):
    def json_response(self, status, value):
        body = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        assets = {"/": ("index.html", "text/html; charset=utf-8"),
                  "/app.js": ("app.js", "text/javascript; charset=utf-8")}
        if path in assets:
            filename, content_type = assets[path]
            try:
                body = (ROOT / filename).read_bytes()
            except OSError:
                self.json_response(500, {"error": "No se pudo cargar el recurso."})
                return
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif path == "/api/registros":
            try:
                with closing(sqlite3.connect(self.server.db_path)) as db:
                    rows = db.execute(
                        "SELECT id, nombre, email FROM registros ORDER BY id ASC"
                    ).fetchall()
            except sqlite3.Error:
                self.json_response(500, {"error": "No se pudieron cargar los registros."})
                return
            self.json_response(200, [
                {"id": row[0], "nombre": row[1], "email": row[2]} for row in rows
            ])
        else:
            self.json_response(404, {"error": "Ruta no encontrada."})

    def do_POST(self):
        if urlsplit(self.path).path != "/api/registros":
            self.json_response(404, {"error": "Ruta no encontrada."})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0:
                raise ValueError("Contenido ausente")
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            self.json_response(400, {"error": "Se requiere un objeto JSON UTF-8 valido."})
            return
        if not isinstance(payload, dict):
            self.json_response(400, {"error": "Se requiere un objeto JSON."})
            return
        nombre, email = payload.get("nombre"), payload.get("email")
        if not isinstance(nombre, str) or not isinstance(email, str):
            self.json_response(400, {"error": "Nombre y email deben ser cadenas."})
            return
        nombre, email = nombre.strip(), email.strip()
        if not nombre or not email or not valid_email(email):
            self.json_response(400, {"error": "Nombre o email no valido."})
            return
        try:
            with closing(sqlite3.connect(self.server.db_path)) as db:
                with db:
                    cursor = db.execute(
                        "INSERT INTO registros (nombre, email) VALUES (?, ?)",
                        (nombre, email),
                    )
                    record_id = cursor.lastrowid
        except sqlite3.Error:
            self.json_response(500, {"error": "No se pudo guardar el registro."})
            return
        self.json_response(201, {"id": record_id, "nombre": nombre, "email": email})


def create_server(port, db_path):
    with closing(sqlite3.connect(db_path)) as db:
        with db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS registros "
                "(id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, email TEXT NOT NULL)"
            )
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.db_path = db_path
    return server


def main():
    port, db_path = configuration()
    with create_server(port, db_path) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
