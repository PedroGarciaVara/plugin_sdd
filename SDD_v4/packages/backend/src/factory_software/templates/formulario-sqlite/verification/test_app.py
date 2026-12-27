import http.client
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

import app


ROOT = Path(__file__).resolve().parent.parent


class AppTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db_path = str(Path(self.tmp.name) / "test.sqlite3")
        self.server = None
        self.start_server()
        self.addCleanup(self.stop_server)

    def start_server(self):
        self.server = app.create_server(0, self.db_path)
        self.thread = threading.Thread(target=self.server.serve_forever)
        self.thread.start()

    def stop_server(self):
        if self.server is not None:
            self.server.shutdown()
            self.thread.join()
            self.server.server_close()
            self.server = None

    def request(self, method, path, body=None):
        conn = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        try:
            conn.request(method, path, body, {"Content-Type": "application/json"})
            response = conn.getresponse()
            return response.status, response.getheader("Content-Type"), response.read()
        finally:
            conn.close()

    def json_request(self, method, path="/api/registros", body=None):
        status, content_type, response = self.request(method, path, body)
        self.assertEqual(content_type, "application/json")
        return status, json.loads(response)

    def post(self, value):
        return self.json_request("POST", body=json.dumps(value).encode("utf-8"))

    def test_create_list_trim_duplicates_and_order(self):
        self.assertEqual(self.json_request("GET"), (200, []))
        value = {"nombre": "  María  ", "email": "  maria@example.com  "}
        status, first = self.post(value)
        self.assertEqual(status, 201)
        self.assertEqual(first["nombre"], "María")
        self.assertEqual(first["email"], "maria@example.com")
        status, second = self.post(value)
        self.assertEqual(status, 201)
        self.assertIs(type(first["id"]), int)
        self.assertIs(type(second["id"]), int)
        self.assertGreater(second["id"], first["id"])
        self.assertEqual(self.json_request("GET"), (200, [first, second]))

    def test_invalid_inputs_never_change_records(self):
        _, record = self.post({"nombre": "Existente", "email": "x@y.z"})
        invalid = [
            b"", b"{", b"\xff", b"null", b"[]", b'"cadena"', b"42",
            b"{}", b'{"nombre":"A"}', b'{"email":"a@b.c"}',
            b'{"nombre":null,"email":"a@b.c"}',
            b'{"nombre":"A","email":42}',
        ]
        for nombre, email in [
            ("", "a@b.c"), ("  ", "a@b.c"), ("A", ""), ("A", "  "),
            ("A", "abc"), ("A", "a@@b.c"), ("A", "@b.c"),
            ("A", "a@"), ("A", "a@bc"), ("A", "a@.bc"),
            ("A", "a@bc."), ("A", "a b@c.d"), ("A", "a@b. c"),
            ("A", "a@b.\tc"),
        ]:
            invalid.append(json.dumps({"nombre": nombre, "email": email}).encode())
        for body in invalid:
            with self.subTest(body=body):
                status, result = self.json_request("POST", body=body)
                self.assertEqual(status, 400)
                self.assertTrue(result["error"])
                self.assertEqual(self.json_request("GET"), (200, [record]))

    def test_persistence_after_restart(self):
        _, record = self.post({"nombre": "Ana", "email": "ana@example.com"})
        self.stop_server()
        self.start_server()
        self.assertEqual(self.json_request("GET"), (200, [record]))

    def test_static_allowlist_and_internal_error(self):
        for path, content_type in [
            ("/", "text/html; charset=utf-8"),
            ("/app.js", "text/javascript; charset=utf-8"),
        ]:
            status, actual_type, body = self.request("GET", path)
            self.assertEqual((status, actual_type), (200, content_type))
            self.assertTrue(body)
        for path in ["/test.sqlite3", "/app.py", "/README.md", "/%2e%2e/app.py"]:
            self.assertEqual(self.json_request("GET", path)[0], 404)
        with sqlite3.connect(self.db_path) as db:
            db.execute("DROP TABLE registros")
        self.assertEqual(self.json_request("GET")[0], 500)
        self.assertEqual(self.post({"nombre": "A", "email": "a@b.c"})[0], 500)

    def test_malicious_name_is_returned_as_text(self):
        dangerous_name = "<img src=x onerror=alert(1)>"
        status, record = self.post({
            "nombre": dangerous_name,
            "email": "seguro@example.com",
        })
        self.assertEqual(status, 201)
        self.assertEqual(record["nombre"], dangerous_name)
        self.assertEqual(
            self.json_request("GET"),
            (200, [record]),
        )

        app_js = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertIn("item.textContent", app_js)
        self.assertNotIn("item.innerHTML", app_js)

    def test_default_configuration(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(app.configuration(), (8000, "registros.sqlite3"))

    def test_environment_configuration_in_running_server(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        db_path = str(Path(self.tmp.name) / "configured.sqlite3")
        env = os.environ.copy()
        env.update(PORT=str(port), DB_PATH=db_path, PYTHONDONTWRITEBYTECODE="1")
        process = subprocess.Popen(
            [sys.executable, "-B", str(ROOT / "app.py")],
            cwd=self.tmp.name, env=env, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            deadline = time.monotonic() + 5
            while True:
                try:
                    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
                    conn.request("GET", "/api/registros")
                    response = conn.getresponse()
                    self.assertEqual((response.status, response.read()), (200, b"[]"))
                    conn.close()
                    break
                except (ConnectionRefusedError, TimeoutError):
                    if process.poll() is not None or time.monotonic() >= deadline:
                        self.fail("El servidor configurado no arranco.")
                    time.sleep(0.05)
            self.assertTrue(Path(db_path).is_file())
            self.assertFalse((Path(self.tmp.name) / "registros.sqlite3").exists())
        finally:
            process.terminate()
            process.wait(timeout=5)


if __name__ == "__main__":
    unittest.main()
