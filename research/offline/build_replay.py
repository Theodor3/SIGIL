"""Bundle the fictional replay. Pass the local lightweight-charts 5.4.0 directory and output HTML.

No installs, external URLs, network access or app startup required to build.
Example: python -I -B build_replay.py ../../web/node_modules/lightweight-charts replay.html
"""
import argparse
import hashlib
import html
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
CHART_SHA256 = "c46c8cf0ece6dbb2c827220ac3c4f530b839766b3f87ec604c6e4a4587f48cbd"


def bundle(chart_dir: Path, packet: dict) -> str:
    if packet.get("fixture") is not True:
        raise ValueError("Only synthetic fixtures belong in this demonstration")
    chart = (chart_dir / "dist/lightweight-charts.standalone.production.js").read_bytes()
    if hashlib.sha256(chart).hexdigest() != CHART_SHA256:
        raise ValueError("Expected the unmodified 5.4.0 standalone production build")
    license_text = (chart_dir / "LICENSE").read_text("utf8")
    template = (HERE / "replay_view.html").read_text("utf8")
    parts = {
        "__DATA__": json.dumps(packet, allow_nan=False, separators=(",", ":")).replace("<", r"\u003c"),
        "/*__LIGHTWEIGHT__*/": chart.decode("utf8"),
        "/*__VIEW__*/": (HERE / "replay_view.js").read_text("utf8"),
        "<!--__LICENSE__-->": '<details id="licence"><summary>TradingView Lightweight Charts™ 5.4.0 · License</summary>'
            '<pre>TradingView Lightweight Charts™\nCopyright (с) 2025 TradingView, Inc. https://www.tradingview.com/\n\n'
            + html.escape(license_text) + "</pre></details>",
    }
    for marker, value in parts.items():
        if template.count(marker) != 1 or "</script" in value.lower():
            raise ValueError("Unsafe or missing template slot " + marker)
        template = template.replace(marker, value)
    return template


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("chart_dir", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.output.suffix.lower() != ".html":
        parser.error("Use an .html destination")
    sys.path.insert(0, str(HERE))
    from receipt_replay import RELEASES, replay
    from feed_agreement import comparison
    packet = replay()
    packet["agreement"] = comparison(RELEASES, packet["seconds"])
    args.output.write_text(bundle(args.chart_dir, packet), encoding="utf8", newline="\n")


if __name__ == "__main__":
    main()
