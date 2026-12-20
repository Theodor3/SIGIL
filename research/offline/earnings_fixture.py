"""Invented earnings events only. Offline audit of two long-only rules.

Inputs use integer cents, a fixed 10,000-dollar cash slot, and synchronized
stock and SPY quote times. Session offsets are fixture labels, not a calendar.
No market data, broker, scheduler or connection is required.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from fractions import Fraction
import json

CASH = 1_000_000  # cents per event
WINDOW = 60       # seconds from 09:40:00 ET, upper bound excluded


@dataclass(frozen=True)
class Observation:
    # Each price is an ask for entry or bid for exit. Both must share the clock.
    session: int
    seconds: int
    price: int
    market_seconds: int
    market: int | None

    def usable(self, session: int) -> bool:
        return (self.session == session and 0 <= self.seconds < WINDOW
                and self.seconds == self.market_seconds and self.price > 0
                and self.market is not None and self.market > 0)


@dataclass(frozen=True)
class Example:
    ticker: str
    estimate_eps: int = 100
    actual_eps: int = 110
    estimate_sales: int = 100
    actual_sales: int = 98
    entry: Observation = Observation(0, 0, 5000, 0, 40000)
    exit: Observation | None = Observation(5, 0, 5200, 0, 40400)
    period: str = "quarter"
    fiscal_end: str = "2026-09-30"
    estimated_end: str = "2026-09-30"
    basis: str = "adjusted"
    estimated_basis: str = "adjusted"
    # Synthetic clock from prior close (0) to decision (100).
    estimate_received: int = -1
    release: int = 20
    actual_received: int = 22


def examples():
    a = Example("AAA")
    return [
        a,
        replace(a, ticker="BBB", estimate_eps=200, actual_eps=180, actual_sales=90),
        replace(a, ticker="CCC", actual_sales=110, exit=replace(a.exit, market=None)),
        replace(a, ticker="DDD", actual_sales=110, entry=Observation(0, 180, 3000, 0, 40000)),
        replace(a, ticker="EEE", entry=replace(a.entry, seconds=720, market_seconds=720)),
        replace(a, ticker="FFF", period="annual"),
    ]


def outcome(e: Example, require_sales: bool):
    if (e.period != "quarter" or not e.fiscal_end or e.fiscal_end != e.estimated_end or
            not e.basis or e.basis != e.estimated_basis or
            not e.estimate_received <= 0 < e.release <= e.actual_received <= 100):
        return "ineligible", 0, 0
    if e.actual_eps <= e.estimate_eps or (require_sales and e.actual_sales <= e.estimate_sales):
        return "cash", 0, 0
    if not e.entry.usable(0) or e.entry.price > CASH:
        return "no entry", 0, 0
    shares = CASH // e.entry.price
    if e.exit is None or not e.exit.usable(5):
        return "unresolved", None, None
    pnl = shares * (e.exit.price - e.entry.price)
    # Match passive exposure to invested dollars, with residual cash earning zero.
    matched = Fraction(shares * e.entry.price * (e.exit.market-e.entry.market), e.entry.market)
    return "closed", pnl, pnl - matched


def compare(rows):
    ids = set()
    evidence = []
    delta = Fraction()
    paired_unknown = 0
    for e in rows:
        event = (e.ticker, e.fiscal_end, e.basis)
        # One cash slot per issuer-quarter, as in study_freeze.py: an adjusted and a
        # GAAP copy of the same report are one event, not two.
        issuer_quarter = (e.ticker, e.fiscal_end)
        if issuer_quarter in ids:
            raise ValueError("Duplicate issuer-quarter")
        ids.add(issuer_quarter)
        a, b = outcome(e, False), outcome(e, True)
        # Equal positions cancel in the comparison even when both marks are missing.
        # The absolute P&L remains unknown for each portfolio until that exit resolves.
        if a == b:
            difference = 0
        elif a[2] is None or b[2] is None:
            difference = None
            paired_unknown += 1
        else:
            difference = b[2] - a[2]
            delta += difference
        evidence.append({"id": event, "eps": a[0], "eps_sales": b[0],
                         "delta_vs_spy_usd": None if difference is None else float(difference/100)})
    return {"slot_usd": CASH//100, "events": evidence,
            "unresolved_per_rule": [sum(row[k] == "unresolved" for row in evidence)
                                    for k in ("eps", "eps_sales")],
            "unresolved_differences": paired_unknown,
            "paired_delta_usd": None if paired_unknown else float(delta/100)}


if __name__ == "__main__":
    print(json.dumps(compare(examples()), indent=2))
