#!/usr/bin/env python3
"""Local HTTP server and API proxy for the live TSA exam site monitor."""

from __future__ import annotations

import argparse
import glob
import json
import os
import threading
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
API_BASE = "https://api-hust.khaothi.online/my/apiv1"
KEYCLOAK_TOKEN_URL = (
    "https://keycloak.khaothi.online/realms/xcbt-my-hust/protocol/openid-connect/token"
)
KEYCLOAK_CLIENT_ID = "xcbt-student-portal"
DEFAULT_PORT = 8765


def extract_tokens_from_har(har_path: str) -> dict[str, str | None]:
    """Return latest access_token and refresh_token found in a HAR file (never reads credentials)."""
    if not os.path.isfile(har_path):
        return {"access_token": None, "refresh_token": None}

    with open(har_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    access_token: str | None = None
    refresh_token: str | None = None

    for entry in data.get("log", {}).get("entries", []):
        url = entry.get("request", {}).get("url", "")
        if "openid-connect/token" in url:
            resp_text = entry.get("response", {}).get("content", {}).get("text", "")
            if resp_text:
                try:
                    tok = json.loads(resp_text)
                    if tok.get("access_token"):
                        access_token = tok["access_token"].strip()
                    if tok.get("refresh_token"):
                        refresh_token = tok["refresh_token"].strip()
                except Exception:
                    pass

        for header in entry.get("request", {}).get("headers", []):
            if header.get("name", "").lower() == "authorization":
                val = header.get("value", "").strip()
                if val.lower().startswith("bearer "):
                    val = val[7:].strip()
                if val and not access_token:
                    access_token = val

    return {"access_token": access_token, "refresh_token": refresh_token}


def find_latest_har_tokens(base_dir: str) -> dict[str, str | None]:
    """Scan *.har files in base_dir (newest first) and return the first valid token set."""
    har_files = sorted(
        glob.glob(os.path.join(base_dir, "*.har")),
        key=os.path.getmtime,
        reverse=True,
    )
    for path in har_files:
        try:
            tokens = extract_tokens_from_har(path)
            if tokens["access_token"] or tokens["refresh_token"]:
                return {
                    "access_token": tokens["access_token"],
                    "refresh_token": tokens["refresh_token"],
                    "source": os.path.basename(path),
                }
        except Exception:
            continue
    return {"access_token": None, "refresh_token": None, "source": None}


def forward_request(
    url: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
    timeout: int = 12,
) -> tuple[int, bytes, str]:
    """Forward an HTTP request upstream and return (status_code, raw_bytes, content_type)."""
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype = resp.headers.get("Content-Type", "application/json; charset=utf-8")
            return resp.status, resp.read(), ctype
    except urllib.error.HTTPError as exc:
        ctype = exc.headers.get("Content-Type", "application/json; charset=utf-8")
        return exc.code, exc.read(), ctype
    except Exception as exc:
        payload = json.dumps(
            {"code": 502, "message": f"Upstream connection error: {exc}"},
            ensure_ascii=False,
        ).encode("utf-8")
        return 502, payload, "application/json; charset=utf-8"


class MonitorHandler(BaseHTTPRequestHandler):
    """Serve static frontend assets and proxy TSA/Keycloak endpoints."""

    server_version = "TSAMonitor/1.0"

    def log_message(self, format: str, *args: object) -> None:
        # Keep console output clean unless debugging is needed.
        pass

    STATIC_ASSETS = {
        "/": ("index.html", "text/html; charset=utf-8"),
        "/index.html": ("index.html", "text/html; charset=utf-8"),
        "/monitor": ("monitor.html", "text/html; charset=utf-8"),
        "/monitor.html": ("monitor.html", "text/html; charset=utf-8"),
        "/login": ("login.html", "text/html; charset=utf-8"),
        "/login.html": ("login.html", "text/html; charset=utf-8"),
        "/favicon.ico": ("favicon.ico", "image/x-icon"),
        "/bg.js": ("bg.js", "application/javascript; charset=utf-8"),
        "/boot.js": ("boot.js", "application/javascript; charset=utf-8"),
        "/app.js": ("app.js", "application/javascript; charset=utf-8"),
        "/login.js": ("login.js", "application/javascript; charset=utf-8"),
        "/landing.js": ("landing.js", "application/javascript; charset=utf-8"),
    }

    def _send_bytes(self, status: int, content_type: str, data: bytes, send_body: bool = True) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        if send_body:
            self.wfile.write(data)

    def _send_json(self, status: int, payload: object) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, "application/json; charset=utf-8", raw)

    def _proxy_tsa_get(self, path_and_query: str) -> None:
        auth = self.headers.get("Authorization", "").strip()
        if not auth:
            self._send_json(
                HTTPStatus.UNAUTHORIZED,
                {"code": 401, "message": "Missing Authorization header"},
            )
            return
        if not auth.lower().startswith("bearer "):
            auth = f"Bearer {auth}"

        upstream_headers = {
            "Accept": "application/json, text/plain, */*",
            "Authorization": auth,
            "Origin": "https://tsa.hust.edu.vn",
            "Referer": "https://tsa.hust.edu.vn/",
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
        }
        status, body, ctype = forward_request(
            f"{API_BASE}{path_and_query}", method="GET", headers=upstream_headers
        )
        self._send_bytes(status, ctype, body)

    def _serve_static(self, filename: str, content_type: str, send_body: bool = True) -> None:
        file_path = os.path.join(BASE_DIR, filename)
        if not os.path.isfile(file_path):
            self._send_json(404, {"error": f"{filename} not found"})
            return
        with open(file_path, "rb") as f:
            self._send_bytes(200, content_type, f.read(), send_body=send_body)

    def do_HEAD(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        asset = self.STATIC_ASSETS.get(parsed.path)
        if asset:
            self._serve_static(asset[0], asset[1], send_body=False)
            return
        self._send_bytes(404, "application/json; charset=utf-8", b"", send_body=False)

    def _read_json_body(self) -> dict | None:
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw_body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            data = json.loads(raw_body.decode("utf-8"))
            return data if isinstance(data, dict) else None
        except Exception:
            return None

    def _post_keycloak(self, fields: dict[str, str]) -> None:
        form = urllib.parse.urlencode(fields).encode("utf-8")
        status, body, ctype = forward_request(
            KEYCLOAK_TOKEN_URL,
            method="POST",
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Origin": "https://tsa.hust.edu.vn",
                "Referer": "https://tsa.hust.edu.vn/",
            },
            body=form,
        )
        self._send_bytes(status, ctype, body)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path in self.STATIC_ASSETS:
            filename, ctype = self.STATIC_ASSETS[path]
            self._serve_static(filename, ctype)
            return

        if path == "/api/har-token":
            try:
                res = find_latest_har_tokens(BASE_DIR)
                token = res["access_token"]
                self._send_json(
                    200,
                    {
                        "token": token,
                        "access_token": token,
                        "refresh_token": res["refresh_token"],
                        "source": res["source"],
                        "found": bool(token or res["refresh_token"]),
                    },
                )
            except Exception as exc:
                self._send_json(
                    500,
                    {
                        "token": None,
                        "access_token": None,
                        "refresh_token": None,
                        "found": False,
                        "error": str(exc),
                    },
                )
            return

        if path == "/api/exams":
            get_all = query.get("getAllExam", ["false"])[0]
            safe_val = "true" if get_all.lower() == "true" else "false"
            self._proxy_tsa_get(f"/exams/list?getAllExam={safe_val}")
            return

        if path == "/api/test-sites":
            exam_id = query.get("exam_id", [""])[0].strip()
            if not exam_id.isdigit():
                self._send_json(400, {"code": 400, "message": "Invalid exam_id"})
                return
            self._proxy_tsa_get(f"/exam-plan/get-test-sites?exam_id={exam_id}")
            return

        if path == "/api/exam-plan-detail":
            exam_plan_id = query.get("exam_plan_id", [""])[0].strip()
            if not exam_plan_id.isdigit():
                self._send_json(400, {"code": 400, "message": "Invalid exam_plan_id"})
                return
            self._proxy_tsa_get(
                f"/exam-plan/get-exam-plan-detail?exam_plan_id={exam_plan_id}"
            )
            return

        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path not in ("/api/refresh", "/api/login"):
            self._send_json(404, {"error": "Not found"})
            return

        payload = self._read_json_body()
        if payload is None:
            self._send_json(400, {"error": "Invalid JSON body"})
            return

        if parsed.path == "/api/login":
            username = str(payload.get("username", "")).strip()
            password = str(payload.get("password", ""))
            if not username or not password:
                self._send_json(400, {"error": "Vui lòng nhập đầy đủ email và mật khẩu."})
                return
            self._post_keycloak(
                {
                    "grant_type": "password",
                    "client_id": KEYCLOAK_CLIENT_ID,
                    "username": username,
                    "password": password,
                }
            )
            return

        refresh_token = str(payload.get("refresh_token", "")).strip()
        if not refresh_token:
            self._send_json(400, {"error": "Missing refresh_token"})
            return

        self._post_keycloak(
            {
                "grant_type": "refresh_token",
                "client_id": KEYCLOAK_CLIENT_ID,
                "refresh_token": refresh_token,
            }
        )


class LocalHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer that fails cleanly if the port is already bound on Windows."""

    allow_reuse_address = False


def main() -> None:
    parser = argparse.ArgumentParser(description="TSA Live Exam Site Monitor Server")
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("PORT", DEFAULT_PORT)),
        help="Local port to listen on (default: 8765)",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not automatically open the browser",
    )
    args = parser.parse_args()

    server = None
    actual_port = args.port
    for candidate in range(args.port, args.port + 11):
        try:
            server = LocalHTTPServer(("127.0.0.1", candidate), MonitorHandler)
            actual_port = candidate
            break
        except OSError:
            if candidate == args.port + 10:
                raise

    url = f"http://127.0.0.1:{actual_port}"
    print(f"TSA Live Monitor đang chạy tại: {url}")
    print("Nhấn Ctrl+C để dừng server.")

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã dừng server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
