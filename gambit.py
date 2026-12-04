"""Gambit: play chess against an engine written from scratch, in your browser.

python gambit.py               open http://127.0.0.1:8708
python gambit.py --selfcheck   run the engine's tests (perft move counts, notation, mates, search) through Node
The engine is static/engine.js; it runs in a Web Worker, so the server only hands out files.
"""
import argparse
import re
import shutil
import subprocess
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).parent
STATIC = ROOT / "static"
PORT = 8708
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        port = self.server.server_port
        if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return self.send(403, b"unexpected host", "text/plain")
        path = self.path.split("?")[0]
        if path == "/":
            return self.send(200, (STATIC / "index.html").read_bytes(), TYPES[".html"])
        m = re.fullmatch(r"/static/([a-z]+\.(?:css|js))", path)
        if m and (STATIC / m.group(1)).exists():
            return self.send(200, (STATIC / m.group(1)).read_bytes(), TYPES[Path(m.group(1)).suffix])
        self.send(404, b"not found", "text/plain")


def selfcheck():
    node = shutil.which("node")
    if not node:
        sys.exit("Node isn't installed, so the engine tests can't run here. The game itself only needs a browser.")
    r = subprocess.run([node, str(STATIC / "engine.js"), "--test"], capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stderr or r.stdout)
    print("selfcheck passed:", r.stdout.strip())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=PORT)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--selfcheck", action="store_true")
    a = ap.parse_args()
    if a.selfcheck:
        return selfcheck()
    url = f"http://127.0.0.1:{a.port}"
    print(f"Gambit on {url}  (Ctrl+C to stop)")
    if not a.no_browser:
        webbrowser.open(url)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
