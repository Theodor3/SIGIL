"""FINOS-only adapter on an internal Compose network. No published host port."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

from finos import catalogs, json_bytes


DESKS, CATALOGS = catalogs([Path(f"/data/{key}.json") for key in (
    "ivv-openbb", "options", "ranked", "history"
)])


class Tables(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.headers.get_all("Host") != ["sigil-desks:5050"]:
            self.send_error(403)
            return
        path, _, query = self.path.partition("?")
        mime = "application/json"
        if path in CATALOGS:
            body = CATALOGS[path]
        elif path in DESKS:
            try:
                params = parse_qs(query, max_num_fields=16)
            except ValueError:
                self.send_error(400)
                return
            desk = DESKS[path]
            if params.get("raw", [""])[0].lower() in ("true", "1"):
                body = json_bytes(desk.rows)
            else:
                mime = "text/html"
                body = desk.render(params.get("theme", ["dark"])[0] == "light")
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    with ThreadingHTTPServer(("0.0.0.0", 5050), Tables) as server:
        server.serve_forever()
