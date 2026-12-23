"""Run Sigil's installed offline tools. No implicit network provisioning or live services."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
RESEARCH = ROOT / "research"
HOME = Path(os.environ.get("SIGIL_TOOLS_HOME", "C:/workspace/SigilLab/2026-12-22/Agent-Tools"))
SOURCES = Path(os.environ.get("SIGIL_SOURCES", str(HOME.parents[1] / "2026-12-15/sources")))
DB = HOME.parent / "DuckDB-Research/build-02/sigil-research.duckdb"
TABLES = HOME / "tables"
TOOLS = {
    "viewer": ("workspace/perspective/serve.py", ["--bundle", HOME / "perspective"]),
    "price": ("quantlib_lab/price.py", []),
    "filings": ("filing_sources/nport.py", []),
    "factors": ("factor_lab/query.py", [DB]),
    "sites": ("spatial_layers/build.py", ["--sources", SOURCES]),
    "finos": ("workspace/finos.py", []),
}


def main(args):
    if not args or args[0] in {"-h", "--help"}:
        print("sigil-tools.cmd COMMAND [arguments]\n"
              "  viewer --open                  Perspective, bound to this computer\n"
              "  price INPUT OUTPUT             QuantLib job\n"
              "  filings MANIFEST PANEL         SEC XML or OpenBB data\n"
              "  sites --sites CSV --as-of UTC --out DIRECTORY\n"
              "  factors --limit 20             Ranked DuckDB output\n"
              "  export REPORT OUTPUT.desk.json Browser-compatible table\n"
              "  finos [DESK ...]               Local connector, defaults to four examples")
        return 0
    cmd, *rest = args
    if cmd == "export":
        return subprocess.call(["node", str(ROOT / "web/scripts/export-workspace.mjs"), *rest])
    if cmd not in TOOLS:
        raise SystemExit("Choose one of " + ", ".join([*TOOLS, "export"]))
    script, defaults = TOOLS[cmd]
    flags = list(defaults)
    if cmd == "sites" and not any(arg.split("=")[0] in {"--engine","--spatial-extension"} for arg in rest):
        flags += ["--spatial-extension", HOME / "spatial/spatial.duckdb_extension"]
    if cmd == "finos" and not rest:
        flags += [TABLES / (key + ".desk.json") for key in ("ivv-openbb","options","ranked","history")]
    env = os.environ.copy()
    env["EDGAR_LOCAL_DATA_DIR"] = str(HOME / "filings/edgar")
    env["OPENBB_HOME"] = str(HOME / "filings/openbb")
    return subprocess.call([sys.executable, "-I", "-B", str(RESEARCH / script),
                            *map(str, flags), *rest], env=env)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
