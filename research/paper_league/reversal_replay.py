"""Historical five-stock research only. See reversal_replay.md for selection limits."""
from argparse import ArgumentParser
from bisect import bisect_left, bisect_right
from dataclasses import dataclass
from pathlib import Path
from statistics import fmean

import numpy as np

from . import challenge, drift_study as drift, earnings, expectations, league, run

NAMES = [*drift.NAMES, "SPY"]
WINDOW = 21
# Fixed dates of the first and last choices in the earlier event analysis.
RECENT = ("2020-10-23", "2026-12-09")
EARLIER = ("2012-04-27", "2020-06-09")


@dataclass(frozen=True)
class Signal:
    ticker: str
    quarter: str
    decision: int
    prior: int
    surprise: int


def sign(x):
    return int(x > 0) - int(x < 0)


def signals(bars, days, packet, start, stop):
    if packet["version"] != earnings.VERSION:
        raise ValueError("Unrecognized EPS file")
    rows = []
    for name in drift.NAMES:
        history = packet["rows"][name]
        if any(a[0] >= b[0] or a[1] >= b[1] for a,b in zip(history, history[1:])):
            raise ValueError("Repeated or reordered filing")
        for j, (filed, end, acc, change) in enumerate(history):
            decision = bisect_right(days, filed)
            if not start <= decision < stop or filed > packet["asof"]:
                continue
            news = expectations.candidate(packet["timing"][acc], end, filed)
            if news is None:
                continue
            t = bisect_left(days, news)-1
            if t < WINDOW:
                continue
            moves = {k:bars[k][days[t]][1] / bars[k][days[t-WINDOW]][1]
                     for k in drift.NAMES}
            prior = sign(moves[name] - fmean(v for k,v in moves.items() if k != name))
            # EPS only enters the comparison portfolio, never reversal or momentum.
            surprise = 0
            if j >= earnings.WINDOW:
                lookback = [r[3] for r in history[j-earnings.WINDOW:j]]
                surprise = sign(earnings.unexpected(lookback, change))
            rows.append(Signal(name, end, decision, prior, surprise))
    return rows


def weights(active):
    center = sum(active.values()) / len(drift.NAMES)
    return {k:(1 + .5*(active.get(k,0)-center))/len(drift.NAMES) for k in drift.NAMES}


def instructions(days, rows, start, stop, omit=None):
    """Use the same review dates for all portfolios, even when omitting one wave."""
    dates = {start}
    for r in rows:
        dates.update((r.decision, r.decision+WINDOW))
    result = {}
    for i in sorted(d for d in dates if start <= d < stop):
        active = [r for r in rows if r.quarter != omit and r.decision <= i < r.decision+WINDOW]
        trend = {r.ticker:r.prior for r in active}
        if len(active) != len(trend):
            raise ValueError("Signals overlap for one issuer")
        result[days[i]] = {
            "reversal":weights({k:-v for k,v in trend.items()}),
            "momentum":weights(trend),
            "eps":weights({r.ticker:r.surprise for r in active}),
            "equal":weights({})}
        if i == start:
            result[days[i]]["spy"] = {"SPY":1.}
    return result


def replay(bars, packet, bounds):
    days = drift._validate(bars)
    start = days.index(bounds[0])-1
    stop = days.index(bounds[1])-1  # last decision before the final valuation is excluded
    if start < WINDOW or stop <= start or bounds[1] > packet["asof"]:
        raise ValueError("Invalid opening marks")
    rows = signals(bars, days, packet, start, stop)
    if not rows:
        raise ValueError("No matched disclosures")
    dates = days[start:stop+2]
    marks = np.array([[bars[n][day][0] for n in NAMES] for day in dates])
    decisions = instructions(days, rows, start, stop)
    def evaluate(plan, bps=run.BPS, sparse=False):
        # For an omission only terminal wealth is reported. Keep every decision
        # and its next open. Omitting untraded marks cannot affect terminal units.
        index = [i for i,day in enumerate(dates)
                 if not sparse or day in plan or (i and dates[i-1] in plan) or day == dates[-1]]
        return league.run([dates[i] for i in index], NAMES, marks[index], plan, run.INIT, bps)
    full = evaluate(decisions)
    def advantage(result):
        return 100*(result["curves"]["reversal"][-1]-result["curves"]["equal"][-1])/run.INIT
    loss = {}
    for wave in sorted({r.quarter for r in rows}):
        plan = instructions(days, rows, start, stop, wave)
        loss[wave] = advantage(evaluate(plan, sparse=True))
    # Sample the entire mark path monthly for a compact display, including the final mark.
    ix = [i for i in range(1,len(dates))
          if i == 1 or i == len(dates)-1 or dates[i][:7] != dates[i+1][:7]]
    return dict(first=dates[1], last=dates[-1], reviews=len(decisions),
                reports=len(rows), waves=len(loss), rows=challenge.standings(full),
                gap=advantage(full), stress=advantage(evaluate(decisions, 25)),
                omission=loss, dates=[dates[i] for i in ix],
                curves={k:[round(v[i], 4) for i in ix] for k,v in full["curves"].items()
                        if k != "spy"})


def build(iex, yahoo, packet):
    days = drift._validate(iex)
    if days != [d for d in drift._validate(yahoo) if d >= drift.IEX_START]:
        raise ValueError("Unmatched calendars")
    return dict(version="energy-price-only-1", iex=replay(iex, packet, RECENT),
                earlier=replay(yahoo, packet, EARLIER), yahooRecent=replay(yahoo, packet, RECENT),
                bps=run.BPS, initial=run.INIT, iexDigest=run.digest(iex),
                yahooDigest=run.digest(yahoo), filingDigest=run.digest(packet))


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("iex", "yahoo", "output"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    run.write(args.output, build(run.read(args.iex), run.read(args.yahoo), run.read(drift.EPS)))
