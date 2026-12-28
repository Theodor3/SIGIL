"""Study 56. Price changes in daily straddle quotes, never fills or inferred IV.

Read nine pinned public DoltHub responses offline. See SOURCES and WINDOWS below.
The archive contains only selected dates and maturities, not complete chains.
For each issuer and Call/Put, the option_chain query at OPTIONS_REVISION selected
OPTION_FIELDS for the three dates and expiration <= 2025-06-20, ordered by
date, expiration, strike LIMIT 200. The ohlcv query at STOCKS_REVISION selected
STOCK_FIELDS for the same ticker-date pairs ORDER BY act_symbol, date LIMIT 20.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import date
from decimal import Decimal
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
from statistics import median

OUTPUT = Path(__file__).resolve().parents[2] / "web/src/components/Spillovers/options.json"
SOURCES = ["https://www.dolthub.com/repositories/post-no-preference/" + x
           for x in ("options", "stocks")]
OPTIONS_REVISION = "ms4rsgc5tc82ee8cvhl7odipkam78n0n"
STOCKS_REVISION = "6stha3m82670t8k9rgu5uovt06vc36gc"
OPTION_FIELDS = "date act_symbol expiration strike call_put bid ask vol delta".split()
STOCK_FIELDS = "date act_symbol open high low close volume".split()
WINDOWS = {
    "EQT": ("2025-04-21", "2025-04-22", "2025-04-23"),
    "CRK": ("2025-04-29", "2025-04-30", "2025-05-01"),
    "SM":  ("2025-04-30", "2025-05-01", "2025-05-02"),
    "CRC": ("2025-05-05", "2025-05-06", "2025-05-07"),
}
DIGESTS = {
    "EQT-quotes.json": "9cdde00412d8d1335a13d976974c6bd58e8aa5872c21ee587a770ac4a420f841",
    "CRK-quotes.json": "72e5945077c612690b49e56e77876b05638eed2a442c6f0a22a5e2242f627472",
    "SM-quotes.json": "9742470994155d6f7e31b259ca748659689f4ca8cd88737424dd13c22622e923",
    "CRC-quotes.json": "688e308ff8acc315bd6bbb2958c654669d28315fc1bdbd27340b8d246535138f",
    "EQT-puts.json": "6736589fa9f81fdcc9f26ba8f733c7152e1f0f3a373f5cb805d81632ed8e4d19",
    "CRK-puts.json": "eec73b0674b1be379f0add82e616ddf57da57e421986f27fba675446c934ae59",
    "SM-puts.json": "7c07ca57a421e17f7dec31a467dc0e364dcacdc943dfd2cf3863b5ffb0036f2a",
    "CRC-puts.json": "d76bb65a695787e66804e440e48f230b07498f81d78767ce644a832442c8f198",
    "stock-prices.json": "50c9c60702666d0d689ba9bca05ef3792357b0f85f3bde00669effecbd668d6b",
}


def rows(path, fields):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != DIGESTS[path.name]:
        raise ValueError(f"Source changed: {path.name}")
    table = json.loads(raw)["data"]
    if table["status"] != "success" or [c["name"] for c in table["columns"]] != fields:
        raise ValueError("Unexpected source schema")
    return table["rows"]


def cents(value):
    c = Decimal(str(value)) * 100
    if not c.is_finite() or c < 0 or c != int(c):
        raise ValueError("Expected a nonnegative USD price in whole cents")
    return int(c)


def quality(leg):
    bid, ask = leg
    if bid >= ask:
        return "crossed" if bid > ask else "locked"
    return "positive" if bid > 0 else "zero"


def straddle(legs):
    """Return sum bid and sum ask, or missing for a nonpositive or inverted leg."""
    if set(legs) != {"Call", "Put"} or any(quality(v) != "positive" for v in legs.values()):
        return None
    return tuple(map(sum, zip(*legs.values())))


def changes(start, end):
    """Compare midpoint change to combined half-spreads, relative to opening mid.

    Working with twice the cent values avoids intermediate half-cent rounding.
    These are a descriptive spread sensitivity, not a model of execution.
    """
    delta = Fraction(sum(end) - sum(start), sum(start))
    hurdle = Fraction(start[1] - start[0] + end[1] - end[0], sum(start))
    return delta, hurdle, delta - hurdle


def percent(value):
    return round(100 * float(value), 4) if value is not None else None


def summary(comparisons):
    def mid(i):
        return percent(median(c[i] for c in comparisons)) if comparisons else None

    return dict(matched=len(comparisons), midUp=sum(c[0] > 0 for c in comparisons),
                afterSpreadUp=sum(c[2] > 0 for c in comparisons),
                medianMidChangePct=mid(0), medianHurdlePct=mid(1), medianAfterSpreadPct=mid(2))


def summarize(ticker, book, closes):
    first, event, last = WINDOWS[ticker]
    initial, middle, final = (book[d] for d in (first, event, last))
    # Eligibility and the near-money subset use only the first day's columns.
    valid = {key: pair for key, legs in initial.items() if (pair := straddle(legs))}
    costs, days = [], []
    comparisons = []
    missing = invalid = all_three = 0
    for key, entry in valid.items():
        expiry, strike = key
        if 20 * abs(strike - closes[first]) <= closes[first]:
            costs.append(Fraction(sum(entry), 2 * closes[first]))
            days.append((date.fromisoformat(expiry) - date.fromisoformat(first)).days)
        if key not in final or set(final[key]) != {"Call", "Put"}:
            missing += 1
            continue
        end = straddle(final[key])
        if not end:
            invalid += 1
            continue
        comparisons.append(changes(entry, end))
        if straddle(middle.get(key, {})):
            all_three += 1
    return dict(ticker=ticker, first=first, event=event, last=last, firstPairs=len(initial),
                eligible=len(valid), missing=missing, invalid=invalid, allThree=all_three,
                movePct=percent(Fraction(closes[last] - closes[first], closes[first])),
                nearMoneyEligible=len(costs),
                nearMoneyCostPct=percent(median(costs)) if costs else None,
                nearMoneyDaysMin=min(days, default=None), nearMoneyDaysMax=max(days, default=None),
                **summary(comparisons)), comparisons


def build(root):
    stocks = root / "Options-Scout-Exchange/stock-prices.json"
    closes = {t: {} for t in WINDOWS}
    for day, t, _, _, _, close, _ in rows(stocks, STOCK_FIELDS):
        if day not in WINDOWS[t] or day in closes[t] or cents(close) <= 0:
            raise ValueError("Unusable stock close")
        closes[t][day] = cents(close)
    counts = Counter()
    events, all_changes = [], []
    for t, dates in WINDOWS.items():
        if set(closes[t]) != set(dates):
            raise ValueError("Missing stock day")
        book = {day: {} for day in dates}
        for side, source in [
            ("Call", root / f"Options-Scout-Quant/{t}-quotes.json"),
            ("Put", root / f"Options-Scout-Vendor/{t}-puts.json"),
        ]:
            for day, symbol, expiry, strike, leg, bid, ask, _, _ in rows(source, OPTION_FIELDS):
                if (symbol != t or leg != side or day not in dates or cents(strike) <= 0
                        or not dates[-1] < expiry <= "2025-06-20"):
                    raise ValueError("Unexpected option identity")
                pair = book[day].setdefault((expiry, cents(strike)), {})
                if leg in pair:
                    raise ValueError("Duplicate quote")
                pair[leg] = cents(bid), cents(ask)
                counts[quality(pair[leg])] += 1
        event, values = summarize(t, book, closes[t])
        events.append(event)
        all_changes.extend(values)
    totals = {key: sum(e[key] for e in events)
              for key in ("firstPairs", "eligible", "missing", "invalid", "allThree")}
    return dict(quotes=sum(counts.values()), positive=counts["positive"], zero=counts["zero"],
                crossed=counts["crossed"], locked=counts["locked"], **totals, **summary(all_changes),
                events=events, forecast=None, impliedEdge=None, executable=None, synchronized=0,
                sources=SOURCES, revisions=[OPTIONS_REVISION, STOCKS_REVISION],
                credit="Daily quote and close aggregates adapted from post-no-preference on DoltHub.",
                license="https://creativecommons.org/licenses/by-sa/4.0/")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Folder holding Options-Scout-Quant, -Vendor and -Exchange")
    parser.add_argument("--check", action="store_true", help="Compare aggregate to the embedded study")
    args = parser.parse_args()
    output = build(args.archive)
    if args.check:
        if json.loads(OUTPUT.read_text(encoding="utf-8")) != output:
            raise SystemExit("Study 56 aggregate differs from the pinned responses")
        print(f"Verified {output['quotes']} option records and {len(output['events'])} event windows")
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(json.dumps(output, indent=2, allow_nan=False) + "\n", encoding="utf-8")
        print(f"Saved {OUTPUT.name}")


if __name__ == "__main__":
    main()

