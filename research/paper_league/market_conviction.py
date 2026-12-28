"""Historical conviction diagnostic. See market_conviction.md for the locked design."""
from argparse import ArgumentParser
from bisect import bisect_left, bisect_right
from collections import defaultdict
from math import isfinite, sqrt
from pathlib import Path
from statistics import fmean, stdev

import numpy as np

from . import anticipation, drift_study as drift, earnings, run
from .reversal_check import _relative

VERSION = "energy-conviction-1"
HISTORY, WINDOW, MIN_ALIGNED, WARMUP = 126, 21, 12, 8


def features(bars, days, ticker, stop):
    """End at the supplied close. This calculation has no filing or target input."""
    start = stop - WINDOW
    if ticker not in drift.NAMES or not HISTORY <= start < stop < len(days):
        raise ValueError("Need a known issuer and disjoint volatility and lead windows")

    def gap(i, j):
        return _relative(bars, ticker, days[i], days[j], 1)

    move = gap(start, stop)
    daily = [gap(t-1, t) for t in range(start-HISTORY+1, start+1)]
    typical = stdev(daily) * sqrt(WINDOW)
    if not move or not isfinite(move) or not isfinite(typical) or typical <= 0:
        raise ValueError("Undefined direction or historical scale")
    aligned = sum(gap(t-1, t) * move > 0 for t in range(start+1, stop+1))
    size = abs(move) / typical
    return dict(ticker=ticker, movePp=move, typicalPp=typical, size=size,
                aligned=aligned, strong=size >= 1 and aligned >= MIN_ALIGNED)


def snapshot(bars, days):
    """An unpaired, price-only snapshot. No earnings forecast or trading decision."""
    return dict(through=days[-1], stocks=[features(bars, days, n, len(days)-1)
                                        for n in drift.NAMES])


def collect(bars, days, study, packet):
    """Use only the study roster and dates. Recompute the EPS label and all returns."""
    if (study["version"] != anticipation.VERSION or packet["version"] != earnings.VERSION
            or study["filingDigest"] != run.digest(packet) or days[-1] > packet["asof"]):
        raise ValueError("Unmatched study or archive vintage")
    available = {}
    archive = {}
    for name in drift.NAMES:
        history = packet["rows"][name]
        if any(a[0] >= b[0] or a[1] >= b[1] for a,b in zip(history, history[1:])):
            raise ValueError("Unordered filing archive")
        for i,(filed, period, accession, _) in enumerate(history):
            available[period] = max(available.get(period, ""), filed)
            if accession in archive:
                raise ValueError("Repeated filing")
            archive[accession] = name, i

    result, seen = [], set()
    for source, era in (("earlier", "earlier"), ("iex", "recent")):
        for row in study[source]["events"]:
            acc = row["accession"]
            if acc not in archive or acc in seen:
                raise ValueError("Unknown or repeated event")
            seen.add(acc)
            name, i = archive[acc]
            history = packet["rows"][name]
            filed, end, _, value = history[i]
            timing = packet["timing"][acc]
            release = anticipation._candidate(dict(filed=filed, period=end), timing)
            if not release or i < earnings.WINDOW or history[i-1][0] >= end:
                raise ValueError("Missing or unavailable earnings history")
            stop = bisect_left(days, release) - 1
            entry = bisect_right(days, filed) + 1
            exit_at = entry + WINDOW
            if (stop < HISTORY+WINDOW or exit_at >= len(days)
                    or (era == "earlier" and days[exit_at] >= drift.IEX_START)
                    or (era == "recent" and days[stop-WINDOW] < drift.IEX_START)):
                raise ValueError("Missing or overlapping event window")
            wave = end[:4] + "Q" + str(int(end[5:7])//3)
            dates = dict(wave=wave, period=end, filed=filed, candidate=release,
                         through=days[stop], entry=days[entry], exit=days[exit_at])
            expected = dict(dates, start=days[stop-WINDOW], decision=days[entry-1],
                            ticker=name, candidateAccession=timing[2])
            if any(row[k] != v for k,v in expected.items()):
                raise ValueError("Filing or price dates disagree")
            lead = features(bars, days, name, stop)
            score = earnings.unexpected([r[3] for r in history[i-earnings.WINDOW:i]], value)
            if not score:
                raise ValueError("Neutral surprise cannot define a hit")
            direction = 1 if lead["movePp"] > 0 else -1
            after = _relative(bars, name, days[entry], days[exit_at], 0)
            result.append(dict(lead, **dates, era=era, epsSign=1 if score > 0 else -1,
                               hit=direction*score > 0, reversalPp=-direction*after))
    return sorted(result, key=lambda r:(r["through"],r["ticker"])), available


def calibrate(rows, available):
    """Score the full wave before admitting its outcomes into later training sets."""
    waves = defaultdict(list)
    for row in rows:
        waves[row["period"]].append(row)
    for end, group in sorted(waves.items()):
        cutoff = min(end, *(r["through"] for r in group))
        prior = [p for p in waves if p < end and available[p] < cutoff]
        for row in group:
            row["directionProb"] = row["convictionProb"] = None
            if len(prior) < WARMUP:
                continue
            base = [r for p in prior for r in waves[p] if r["movePp"]*row["movePp"] > 0]
            same = [r for r in base if r["strong"] == row["strong"]]
            for key, group_rows in (("directionProb", base), ("convictionProb", same)):
                row[key] = (1 + sum(r["hit"] for r in group_rows)) / (len(group_rows)+2)


def _bootstrap(rows):
    """Apply the same two-quarter draws to both sides of each difference."""
    waves = {w:i for i,w in enumerate(sorted({r["wave"] for r in rows}))}
    n = len(waves)
    if not n:
        raise ValueError("Need at least one reporting wave")
    rng = np.random.default_rng(20261228)
    first = rng.integers(0,n,(5000,(n+1)//2,1))
    draws = ((first + np.arange(2)) % n).reshape(5000,-1)[:,:n]

    def means(group, value):
        ix = [waves[r["wave"]] for r in group]
        sums = np.bincount(ix, weights=[value(r) for r in group], minlength=n)
        count = np.bincount(ix, minlength=n)[draws].sum(axis=1)
        return np.divide(sums[draws].sum(axis=1), count,
                         out=np.full(len(count),np.nan), where=count > 0)
    return means


def _group(rows):
    n = len(rows)
    hits = sum(r["hit"] for r in rows)
    return dict(n=n, waves=len({r["wave"] for r in rows}), hits=hits,
                hitPct=100*hits/n if n else None, reversals=sum(r["reversalPp"] > 0 for r in rows),
                reversalPp=fmean(r["reversalPp"] for r in rows) if n else None)


def summary(rows):
    strong = [r for r in rows if r["strong"]]
    other = [r for r in rows if not r["strong"]]
    a, b = _group(strong), _group(other)
    means = _bootstrap(rows)

    def gap(key):
        return a[key] - b[key] if a["n"] and b["n"] else None

    def interval(value):
        return drift._interval(means(strong,value) - means(other,value),
                               min(a["waves"],b["waves"]))

    scored = [r for r in rows if r["directionProb"] is not None]
    n = len({r["wave"] for r in scored})
    base = full = gain = None
    ci = [None, None]
    if scored:
        def loss(row, key):
            return (row["hit"] - row[key])**2
        base = fmean(loss(r,"directionProb") for r in scored)
        full = fmean(loss(r,"convictionProb") for r in scored)
        gain = base - full
        draws = _bootstrap(scored)
        ci = drift._interval(draws(scored, lambda r:loss(r,"directionProb") -
                                   loss(r,"convictionProb")), n)
    return dict(n=len(rows), waves=len({r["wave"] for r in rows}), strong=a, other=b,
                hitGapPp=gap("hitPct"), hitCI=interval(lambda r:100*r["hit"]),
                reversalGapPp=gap("reversalPp"), reversalCI=interval(lambda r:r["reversalPp"]),
                calibration=dict(n=len(scored), waves=n, directionBrier=base,
                                 convictionBrier=full, gain=gain, ci=ci))


def build(bars, study):
    days = drift._validate(bars)
    packet = run.read(drift.EPS)
    rows, available = collect(bars, days, study, packet)
    calibrate(rows, available)
    summaries = {era:summary([r for r in rows if r["era"] == era])
                 for era in ("earlier","recent")}
    return dict(version=VERSION, filingDigest=run.digest(packet), priceDigest=run.digest(bars),
                rosterDigest=run.digest(study), events=rows, latest=snapshot(bars,days),
                all=summary(rows), **summaries)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for key in ("yahoo", "study", "output"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    run.write(args.output, build(run.read(args.yahoo), run.read(args.study)))
