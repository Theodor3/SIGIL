"""Post-hoc placebo for price reversal at the fixed anticipation event dates."""
import argparse
from collections import Counter
from datetime import datetime
from math import fsum
from pathlib import Path

import numpy as np

from . import anticipation as a, drift_study as drift, run


def disclosures(eps):
    """Inclusive date ranges for known or possible quarterly disclosures."""
    def ny(stamp):
        instant = datetime.fromisoformat(stamp)
        if instant.tzinfo is None:
            raise ValueError("Missing SEC time zone")
        return instant.astimezone(run.ET).date().isoformat()

    ranges = {n:[] for n in drift.NAMES}
    for name in ranges:
        for filed, period, acc, _ in eps["rows"][name]:
            accepted, count, _, release = eps["timing"][acc]
            ranges[name].append((ny(accepted), filed))
            if count == 1:
                day = ny(release)
                ranges[name].append((day, day))
            elif count > 1:
                # Exact acceptance dates were not retained for ambiguous matches.
                ranges[name].append((period, filed))
    return ranges


def _relative(bars, name, start, stop, col):
    def change(n):
        return 100 * (bars[n][stop][col] / bars[n][start][col] - 1)
    return change(name) - fsum(change(n) for n in drift.NAMES if n != name)/4


def observe(bars, days, events, ranges):
    """Recompute the direction from prices. The event table supplies dates only."""
    idx = {day:i for i,day in enumerate(days)}
    out, excluded = [], Counter()
    for r in events:
        name = r["ticker"]
        start, through, entry, exit_at = (idx[r[k]] for k in ("start","through","entry","exit"))
        if (through - start != a.WINDOW or exit_at - entry != a.WINDOW
                or through >= entry or r["through"] >= r["candidate"]
                or r["entry"] <= r["filed"]):
            raise ValueError("Mismatched event dates")

        def reverse(offset):
            lead = _relative(bars, name, days[start-offset], days[through-offset], 1)
            outcome = _relative(bars, name, days[entry-offset], days[exit_at-offset], 0)
            direction = 1 if lead < 0 else -1 if lead > 0 else 0
            return direction, direction* outcome

        direction, real = reverse(0)
        result = dict(wave=r["wave"], direction=direction, real=real, placebo=None)
        out.append(result)
        shift = exit_at - through
        if start < shift:
            excluded["shortLead"] += 1
            continue
        prior_direction, placebo = reverse(shift)
        if not direction or not prior_direction:
            excluded["flat"] += 1
            continue
        first, last = days[entry-shift], days[exit_at-shift]
        touched = {n for n, dates in ranges.items()
                   if any(lo <= last and first <= hi for lo,hi in dates)}
        if name in touched:
            excluded["issuerNews"] += 1
            continue
        result.update(placebo=placebo, peerNews=bool(touched),
                      placeboDirection=prior_direction)
    return out, excluded


def _gap(rows):
    return a._mean([r["real"] - r["placebo"] for r in rows])


def _interval(matched, waves):
    if len(waves) < 5:
        return [None, None]
    ix = [waves[r["wave"]] for r in matched]
    total = np.bincount(ix, weights=[r["real"] - r["placebo"] for r in matched])
    counts = np.bincount(ix)
    size = len(waves)
    seed = np.random.default_rng(20261228)
    starts = seed.integers(0, size, (5000, (size+1)//2, 1))
    draws = ((starts + np.arange(2)) % size).reshape(5000, -1)[:, :size]
    return drift._interval(total[draws].sum(axis=1) / counts[draws].sum(axis=1), size)


def summarize(rows, excluded):
    matched = [r for r in rows if r["placebo"] is not None]
    quiet = [r for r in matched if not r["peerNews"]]
    waves = {w:i for i,w in enumerate(sorted({r["wave"] for r in matched}))}
    omit = [_gap([r for r in matched if r["wave"] != w]) for w in waves] if len(waves)>1 else []
    real = [r["real"] for r in rows if r["direction"]]
    return dict(
        n=len(real), waves=len({r["wave"] for r in rows if r["direction"]}),
        real=a._mean(real), realHits=sum(v > 0 for v in real),
        matched=len(matched), matchedWaves=len(waves),
        matchedReal=a._mean([r["real"] for r in matched]),
        matchedHits=sum(r["real"] > 0 for r in matched),
        placebo=a._mean([r["placebo"] for r in matched]),
        placeboHits=sum(r["placebo"] > 0 for r in matched),
        gap=_gap(matched), ci=_interval(matched, waves),
        shortLead=excluded["shortLead"], flat=excluded["flat"],
        issuerNews=excluded["issuerNews"], peerNews=len(matched)-len(quiet),
        quietN=len(quiet), quietGap=_gap(quiet),
        omitWaveRange=[min(omit),max(omit)] if omit else [None,None])


def build(study, iex, yahoo, eps):
    if study["version"] != a.VERSION or study["filingDigest"] != run.digest(eps):
        raise ValueError("Use the original filing archive and anticipation dates")
    recent, older = study["iex"]["events"], study["earlier"]["events"]
    if (not recent or not older or max(r["exit"] for r in older) >= drift.IEX_START
            or min(r["start"] for r in recent) < drift.IEX_START
            or len({r["accession"] for r in recent+older}) != len(recent)+len(older)):
        raise ValueError("Expected distinct waves and reports")
    days = drift._validate(iex)
    history = drift._validate(yahoo)
    if (days[0] != drift.IEX_START or days != [d for d in history if d >= drift.IEX_START]
            or days[-1] > eps["asof"]):
        raise ValueError("Source calendars must match throughout IEX coverage")
    old_days = [d for d in history if d < drift.IEX_START]
    for label, panel, dates in (("iex",iex,days), ("earlier",yahoo,old_days)):
        if run.digest({n:{d:panel[n][d] for d in dates} for n in a.SYMBOLS}) != study[label]["priceDigest"]:
            raise ValueError("Unexpected adjusted price vintage")
    ranges = disclosures(eps)
    live, skips = observe(iex, days, recent, ranges)
    # Use the same start date for both sources, even when Yahoo extends further back.
    check, check_skips = observe(yahoo, days, recent, ranges)
    if any((x["placebo"] is None) != (y["placebo"] is None) for x,y in zip(live,check)):
        raise ValueError("Compare only identical matched cohorts across price sources")
    secondary = summarize(check, check_skips)
    secondary["switched"] = sum(x["direction"] != y["direction"] for x,y in zip(live,check))
    secondary["placeboSwitched"] = sum(x.get("placeboDirection") != y.get("placeboDirection")
                                        for x,y in zip(live,check))
    return dict(version="energy-reversal-1", iex=summarize(live, skips),
                earlier=summarize(*observe(yahoo, old_days, older, ranges)),
                yahooRecent=secondary,
                yahooRecentDigest=run.digest({n:{d:yahoo[n][d] for d in days} for n in a.SYMBOLS}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("study", "iex", "yahoo", "output"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    run.write(args.output, build(run.read(args.study), run.read(args.iex),
                                 run.read(args.yahoo), run.read(drift.EPS)))
