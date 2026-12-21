"""Explicit stdin/stdout interface for one cohort. No connections or file writes."""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import sys


def example():
    """One invented issuer, with absolute UTC timestamps to exercise the holiday gap."""
    target = dict(issuer="EXAMPLE", fiscal_end="2026-11-30", period="quarter",
                  basis="GAAP", currency="USD", scale="cents_per_share_and_sales_millions",
                  split_basis="original")
    design = dict(
        kind="synthetic", session="2026-12-17", frozen_at="2026-12-17T21:00:00Z",
        freeze_ref="example-freeze", cost_bps=5, missing_range=[-500, 500],
        consensus_source="example-consensus", quote_source="example-feed",
        roster=[dict(target)],
        forecasts=[dict(target=dict(target), source="example-consensus", ref="forecast-1",
                        revision=1, published="2026-12-17T20:59:00Z",
                        received="2026-12-17T21:00:00Z", values=dict(eps=100, sales=100))],
    )
    actual = dict(target=dict(target), kind="issuer_release", ref="example-release",
                  published="2026-12-17T21:15:00Z", received="2026-12-17T21:15:02Z",
                  values=dict(eps=110, sales=98))
    quotes = []
    for day, stock, spy in [(18, 4999, 39999), (28, 5200, 40400)]:
        for issuer, bid in (("EXAMPLE", stock), ("SPY", spy)):
            quotes.append(dict(issuer=issuer, source="example-feed",
                               at=f"2026-12-{day}T14:40:00.010Z",
                               received=f"2026-12-{day}T14:40:00.050Z",
                               bid=bid, ask=bid + 1))
    return dict(design=design, observations=dict(actuals=[actual], quotes=quotes))


def _display(value):
    if isinstance(value, Fraction):
        return float(value)
    raise TypeError(type(value).__name__)


def main():
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from research.offline.earnings_archive import decode, evaluate, freeze
    from research.offline.session_clock import session_clock
    from research.offline.study_panel import compare_panel

    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--example", choices=["design", "packet"], help="Emit synthetic JSON")
    action.add_argument("--calendar", metavar="YYYY-MM-DD", help="Plan one after-close cohort")
    action.add_argument("--freeze", action="store_true", help="Read a design without outcomes")
    action.add_argument("--replay", metavar="RECEIPT", help="Read a packet and verify its design")
    action.add_argument("--panel", nargs="+", metavar="RECEIPT",
                        help="Read an array of packets in the supplied receipt order")
    args = parser.parse_args()
    try:
        if args.example:
            packet = example()
            result = packet if args.example == "packet" else packet["design"]
        elif args.calendar:
            result = session_clock(args.calendar).timestamps()
        else:
            data = decode(sys.stdin.buffer.read().decode("utf-8-sig"))
            if args.panel:
                result = compare_panel(data, args.panel)
            else:
                result = freeze(data) if args.freeze else evaluate(data, args.replay)
    except (ValueError, RecursionError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2, default=_display, allow_nan=False))


if __name__ == "__main__":
    main()
