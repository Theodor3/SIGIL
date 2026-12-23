"""Serve just the packaged Sigil table viewer on IPv4 loopback."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
from urllib.parse import urlsplit


HERE = Path(__file__).resolve().parent
DEFAULT = Path("C:/workspace/SigilLab/2026-12-22/Agent-Tools/perspective")
PACKAGES = {
    "client": (
        "dist/cdn/perspective.js",
        "dist/cdn/perspective-server.worker.js",
        "dist/wasm/perspective-js.wasm",
        "dist/wasm/perspective-migrate.wasm",
    ),
    "server": (
        "dist/wasm/perspective-server.wasm",
        "dist/wasm/perspective-server.memory64.wasm",
    ),
    "viewer": (
        "dist/cdn/perspective-viewer.js",
        "dist/css/pro-dark.css",
        "dist/wasm/perspective-viewer.wasm",
    ),
    "viewer-datagrid": ("dist/cdn/perspective-viewer-datagrid.js",),
    "viewer-charts": ("dist/cdn/perspective-viewer-charts.js",),
}
TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".json":"application/json",
         ".js": "text/javascript; charset=utf-8", ".wasm": "application/wasm"}
POLICY = (
    "default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; "
    "style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; "
    "connect-src 'self' blob:; img-src 'self' data: blob:; font-src 'self' data:; "
    "base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
)


def make_handler(root):
    routes = {"/" + name: root / name for name in ("index.html", "src.js", "runtime.js")}
    routes["/"] = routes["/index.html"]
    # Only the four published research examples are accessible. User-selected files stay in the browser.
    for key in ("history", "ranked", "options", "ivv"):
        routes[f"/examples/{key}.json"] = root / "examples" / f"{key}.json"
    for package, paths in PACKAGES.items():
        for item in paths:
            name = f"packages/{package}/{item}"
            routes["/" + name] = root / name

    class LocalHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.asset(True)

        def do_HEAD(self):
            self.asset(False)

        def asset(self, include_body):
            port = self.server.server_port
            hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
            if port == 80:
                hosts.update(("127.0.0.1", "localhost"))
            if self.headers.get("Host", "").lower() not in hosts:
                self.send_error(403)
                return
            path = routes.get(urlsplit(self.path).path)
            if path is None or not path.is_file() or not path.resolve().is_relative_to(root):
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", TYPES[path.suffix])
            self.send_header("Content-Length", str(path.stat().st_size))
            self.send_header("Content-Security-Policy", POLICY)
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if include_body:
                with path.open("rb") as stream:
                    shutil.copyfileobj(stream, self.wfile)

        def log_message(self, *args):
            pass

    return LocalHandler


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--bundle", type=Path,
                     default=HERE if (HERE / "packages").is_dir() else DEFAULT)
    cli.add_argument("--port", type=int, default=5178)
    cli.add_argument("--open", action="store_true", help="Open the viewer in the default browser")
    args = cli.parse_args()
    root = args.bundle.resolve()
    if not (root / "packages").is_dir():
        cli.error("Choose the folder made by install_offline.py with --bundle")
    with ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(root)) as server:
        if args.open:
            import webbrowser
            webbrowser.open(f"http://127.0.0.1:{server.server_port}/?table=ivv")
        print(f"Open http://127.0.0.1:{server.server_port}/   Ctrl+C stops the viewer.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
