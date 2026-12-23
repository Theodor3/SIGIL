"""Local FINOS Workspace backend for explicitly selected Sigil desk exports."""

import argparse
from dataclasses import dataclass
from html import escape
from http.server import BaseHTTPRequestHandler
import json
import math
from pathlib import Path
import re
from socketserver import ThreadingTCPServer
from urllib.parse import parse_qs


KINDS = ("factors", "holdings", "options", "sites")
BUDGET = 32 * 1024 * 1024


def json_bytes(value) -> bytes:
    return json.dumps(value, allow_nan=False, separators=(",", ":")).encode("ascii")


@dataclass(frozen=True)
class Desk:
    kind: str
    title: str
    description: str
    columns: list[str]
    rows: list[dict]

    @classmethod
    def from_bytes(cls, body: bytes):
        data = json.loads(body)
        if not isinstance(data, dict) or data.get("schema") != "sigil.desk.v1":
            raise ValueError("Select a sigil.desk.v1 export.")
        if data.get("kind") not in KINDS:
            raise ValueError("Unsupported Sigil desk kind.")
        if not all(isinstance(data.get(k), str) for k in ("title", "description")):
            raise ValueError("A text title and description are required.")
        if not data["title"].strip():
            raise ValueError("A desk title cannot be empty.")
        rows = data.get("rows")
        if not isinstance(rows, list):
            raise ValueError("Desk rows must be a list.")
        columns = {}
        for row in rows:
            if not isinstance(row, dict):
                raise ValueError("Each row must be an object.")
            for name, cell in row.items():
                if cell is not None and type(cell) not in (str, int, float):
                    raise ValueError("Cells must be text, numbers or null.")
                if isinstance(cell, float) and not math.isfinite(cell):
                    raise ValueError("Only finite numbers are supported.")
                columns[name] = None
            if len(columns) * len(rows) > 1_000_000:
                raise ValueError("Split the table into exports of at most one million cells.")
        if rows and not columns:
            raise ValueError("Rows have no named fields.")
        return cls(data["kind"], data["title"], data["description"], list(columns), rows)

    def render(self, light: bool) -> bytes:
        bg, fg, line = ("#ffffff", "#162335", "#d9e0e9") if light else (
            "#111722", "#e1ebf6", "#2b3a4f"
        )
        parts = [f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(self.title)}</title>
<style>
body {{background:{bg};color:{fg};font:14px/1.45 system-ui,sans-serif;margin:14px}}
h1 {{font-size:17px;margin:0}} p {{margin:4px 0 12px;opacity:.8}}
table {{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}}
th,td {{padding:7px 10px;text-align:left;border-bottom:1px solid {line};
        overflow-wrap:anywhere;min-width:5em;vertical-align:top}}
th {{position:sticky;top:0;background:{bg}}} .number {{text-align:right}}
tbody tr:hover {{background:{line}}}
</style></head><body>
<h1>{escape(self.title)}</h1><p>{escape(self.description)}</p>
<p>{len(self.rows):,} rows</p>"""]
        if self.rows:
            parts.append("<table><thead><tr>")
            parts.extend(f'<th scope="col">{escape(col)}</th>' for col in self.columns)
            parts.append("</tr></thead><tbody>")
            for row in self.rows:
                parts.append("<tr>")
                for col in self.columns:
                    val = row.get(col)
                    if val is None:
                        parts.append("<td>—</td>")
                    elif isinstance(val, str):
                        parts.append(f"<td>{escape(val)}</td>")
                    else:
                        parts.append(f'<td class="number">{val}</td>')
                parts.append("</tr>")
            parts.append("</tbody></table>")
        parts.append("</body></html>")
        return "".join(parts).encode("utf-8", errors="replace")


def catalogs(paths: list[Path]):
    desks, widgets, tabs = {}, {}, {}
    remaining = BUDGET
    for path in paths:
        if str(path).startswith(("\\\\", "//")):
            raise ValueError("Use a local file, not a network share.")
        if not path.is_file():
            raise ValueError(f"Expected a local file for {path.name}.")
        with path.open("rb") as fp:
            data = fp.read(remaining + 1)
        remaining -= len(data)
        if remaining < 0:
            raise ValueError("Selected exports exceed 32 MiB combined.")
        try:
            desk = Desk.from_bytes(data)
        except (ValueError, RecursionError) as exc:
            raise ValueError(f"{path.name} — {exc}") from exc
        kind = desk.kind
        tab = tabs.setdefault(kind, {"id": kind, "name": kind.title(), "layout": []})
        index = len(tab["layout"])
        key = f"sigil_{kind}_{index + 1}"
        desks[f"/{key}"] = desk
        widgets[key] = {
            "name": desk.title, "description": desk.description,
            "category": "Sigil", "subCategory": kind.title(),
            "type": "html", "endpoint": key, "raw": True,
            "source": "Sigil local desk", "gridData": {"w": 40, "h": 16},
        }
        tab["layout"].append({"i": key, "x": 0, "y": index * 16, "w": 40, "h": 16})
    apps = [{
        "name": "Sigil research",
        "description": "Selected local desk snapshots, grouped by research area.",
        "img": "", "img_dark": "", "img_light": "", "allowCustomization": True,
        "tabs": tabs, "groups": [], "prompts": [],
    }]
    return desks, {"/widgets.json": json_bytes(widgets), "/apps.json": json_bytes(apps)}


def make_handler(desks, manifests, allowed_origin):
    class LocalHandler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass  # Avoid retaining request URLs and query strings.

        def reply(self, status, body=b"", content_type="application/json", origin=None):
            self.send_response(status)
            self.send_header("Content-Type", content_type + "; charset=utf-8")
            if status != 204:
                self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Vary", "Origin")
            if origin == allowed_origin:
                self.send_header("Access-Control-Allow-Origin", allowed_origin)
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Desk")
            self.end_headers()
            if body:
                self.wfile.write(body)

        def handle_route(self):
            port = self.server.server_address[1]
            suffix = "" if port == 80 else f":{port}"
            hosts = self.headers.get_all("Host", [])
            origins = self.headers.get_all("Origin", [])
            if (len(hosts) != 1 or hosts[0] not in (f"127.0.0.1{suffix}", f"localhost{suffix}")
                    or (origins and origins != [allowed_origin])):
                return self.reply(403)
            origin = self.headers.get("Origin")
            path, _, query = self.path.partition("?")
            if path not in manifests and path not in desks:
                return self.reply(404)
            if self.command == "OPTIONS":
                if origin != allowed_origin or self.headers.get("Access-Control-Request-Method") != "GET":
                    return self.reply(403)
                return self.reply(204, origin=origin)
            if path in manifests:
                return self.reply(200, manifests[path], origin=origin)
            try:
                params = parse_qs(query, max_num_fields=16)
            except ValueError:
                return self.reply(400)
            desk = desks[path]
            if params.get("raw", [""])[0].lower() in ("true", "1"):
                return self.reply(200, json_bytes(desk.rows), origin=origin)
            light = params.get("theme", ["dark"])[0] == "light"
            return self.reply(200, desk.render(light), "text/html", origin)

        do_GET = handle_route
        do_OPTIONS = handle_route

    return LocalHandler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exports", type=Path, nargs="+", help="Sigil desk JSON files")
    parser.add_argument("--port", type=int, default=5050)
    parser.add_argument("--origin", default="http://localhost:3000",
                        help="Exact local FINOS web app origin, including scheme and port")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Port must be between 1 and 65535.")
    match = re.fullmatch(r"https?://(?:localhost|127\.0\.0\.1|\[::1\]):([1-9][0-9]{0,4})", args.origin)
    if not match or int(match[1]) > 65535:
        parser.error("Use a loopback web origin such as http://localhost:3000.")
    try:
        desks, manifests = catalogs(args.exports)
        handler = make_handler(desks, manifests, args.origin)
        with ThreadingTCPServer(("127.0.0.1", args.port), handler) as server:
            server.daemon_threads = True
            print(f"Connect FINOS Workspace at {args.origin} to http://127.0.0.1:{args.port}")
            print(f"Serving {len(desks)} local snapshots. Press Ctrl+C to stop.")
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
