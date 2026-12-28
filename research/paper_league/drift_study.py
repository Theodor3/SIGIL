"""Offline post-filing event contrasts on an adjusted US equity calendar."""
import argparse
from bisect import bisect_left, bisect_right
from collections import Counter
from datetime import date, datetime
from math import fsum, isfinite
from pathlib import Path

import numpy as np

from . import earnings, run

NAMES = ("COP", "CVX", "OXY", "SLB", "XOM")
HORIZONS = (5, 21, 63)
SPLIT = "2023-05-19"
IEX_START = "2020-07-27"
VERSION = "post-filing-drift-1"
EPS = Path(__file__).resolve().parents[2] / "api/interaction_eps.json"


def _validate(bars):
    days = sorted(bars["SPY"])
    # The two extraordinary closures for Sandy created a five-day gap.
    i = bisect_left(days,"2012-10-31")
    if i and days[i-1:i+1] == ["2012-10-26","2012-10-31"]:
        run.calendar(days[:i])
        run.calendar(days[i:])
    else:
        run.calendar(days)
    expected = set(days)
    for ticker in (*NAMES, "SPY", "USO"):
        series = bars.get(ticker, {})
        if set(series) != expected:
            raise ValueError("Unaligned price calendar")
        for values in series.values():
            if len(values) != 2 or any(type(x) not in (float, int) or not isfinite(x)
                                       or x <= 0 for x in values):
                raise ValueError("Invalid adjusted open/close")
    return days


def events(bars, eps):
    days = _validate(bars)
    skipped = Counter()

    def change(name, start, stop, col):
        return 100 * (bars[name][days[stop]][col]/bars[name][days[start]][col] - 1)

    def oil_gap(end):
        return change("USO", end-21, end, 1) - change("SPY", end-21, end, 1)

    rows = []
    for name in NAMES:
        archive = eps["rows"][name]
        if any(a[0] >= b[0] or a[1] >= b[1] for a,b in zip(archive, archive[1:])):
            raise ValueError("Unordered or repeated filing")
        for j,(filed, period, _accession, value) in enumerate(archive):
            if date.fromisoformat(filed) <= date.fromisoformat(period) or filed > eps["asof"]:
                raise ValueError("Invalid report chronology")
            if filed < days[0] or filed > days[-1]:
                skipped["outsideCalendar"] += 1
                continue
            prior = bisect_left(days, filed) - 1
            if prior < 21 or j < earnings.WINDOW:
                skipped["warmup"] += 1
                continue
            decision = bisect_right(days, filed)
            entry = decision+1
            if entry >= len(days):
                skipped["noEntry"] += 1
                continue
            score = earnings.unexpected([r[3] for r in archive[j-earnings.WINDOW:j]], value)
            oil = oil_gap(prior)
            if score == 0 or oil == 0:
                skipped["neutral"] += 1
                continue
            sign = 1 if score > 0 else -1
            stale = oil_gap(prior-21) if prior >= 42 else None
            wave = period[:4]+"Q"+str((int(period[5:7])+2)//3)
            event = dict(ticker=name, filed=filed, period=period, wave=wave,
                         oilThrough=days[prior], decision=days[decision], entry=days[entry],
                         score=score, oilPp=oil, aligned=score*oil > 0,
                         staleAligned=score*stale > 0 if stale else None,
                         exit={}, spy={}, peers={})
            for h in HORIZONS:
                end = entry+h
                key = str(h)
                if end >= len(days):
                    for col in ("exit", "spy", "peers"):
                        event[col][key] = None
                    continue
                own = change(name, entry, end, 0)
                other = fsum(change(s, entry, end, 0) for s in NAMES if s != name)/4
                event["exit"][key] = days[end]
                event["spy"][key] = sign*(own - change("SPY", entry, end, 0))
                event["peers"][key] = sign*(own - other)
            rows.append(event)
    return sorted(rows, key=lambda r:(r["entry"],r["ticker"])), dict(skipped)


def _mean(values):
    return fsum(values)/len(values) if values else None


def timing(bars, eps, *, strict_day=True):
    """Post-hoc matched 8-K information cutoff. Never move a simulated entry."""
    days = _validate(bars)
    source = {(name, filed):eps["timing"][acc] for name in NAMES
              for filed, _, acc, _ in eps["rows"][name]}
    original, earlier, excluded = [], [], Counter()
    for event in events(bars,eps)[0]:
        q, count, _, release = source[event["ticker"],event["filed"]]
        if count != 1:
            excluded["notUnique"] += 1
            continue
        stamp = datetime.fromisoformat(release)
        if stamp.tzinfo is None or stamp >= datetime.fromisoformat(q):
            raise ValueError("8-K must have been accepted before the 10-Q")
        ref = stamp.astimezone(run.ET).date().isoformat()
        if ref > event["filed"]:
            raise ValueError("8-K date after 10-Q")
        if strict_day and ref == event["filed"]:
            excluded["sameDay"] += 1
            continue
        prior = bisect_left(days,ref)-1
        if prior < 21:
            excluded["warmup"] += 1
            continue
        def gross(name):
            return bars[name][days[prior]][1]/bars[name][days[prior-21]][1]
        oil = 100*(gross("USO")-gross("SPY"))
        if not oil:
            excluded["neutral"] += 1
            continue
        original.append(event)
        earlier.append(dict(event,oilThrough=days[prior],oilPp=oil,
                            aligned=oil*event["score"] > 0))
    result = {}
    for h in HORIZONS:
        def stats(items):
            group = summarize(items,h)
            delta = group["difference"]
            return {k:group[k] for k in ("aligned","opposed")} | {
                k:delta[k] for k in ("mean","ci","peerMean","withinWave")}
        changes = sum(a["aligned"] != b["aligned"] and a["exit"][str(h)] is not None
                      for a,b in zip(original,earlier))
        result[str(h)] = dict(switched=changes,original=stats(original),earlier=stats(earlier))
    return dict(eligible=len(original),excluded=dict(excluded),summary=result)


def _contrast(items, h, *, basis="spy", flag="aligned"):
    selected = [r for r in items if r[flag] is not None]
    a,b = (_mean([r[basis][h] for r in selected if r[flag] == side])
           for side in (True,False))
    return a-b if a is not None and b is not None else None


def _interval(replicates, n):
    finite = replicates[np.isfinite(replicates)]
    if n < 5 or len(finite) < .95*len(replicates):
        return [None,None]
    return np.quantile(finite,[.025,.975]).tolist()


def _group(items, h, waves, draws):
    data = np.array([r["spy"][h] for r in items])
    peers = [r["peers"][h] for r in items]
    index = [waves.index(r["wave"]) for r in items]
    # Retain empty waves for a subgroup. All comparisons share the same draws.
    sums = np.bincount(index, weights=data, minlength=len(waves))
    counts = np.bincount(index, minlength=len(waves))
    n = counts[draws].sum(axis=1)
    means = np.divide(sums[draws].sum(axis=1), n, out=np.full(len(n), np.nan), where=n>0)
    size = len(set(index))
    stats = dict(n=len(items), waves=size, continued=int((data>0).sum()),
                 reversed=int((data<0).sum()), mean=_mean(data.tolist()),
                 median=float(np.median(data)) if items else None, ci=_interval(means,size),
                 peerMean=_mean(peers))
    return stats, means


def summarize(all_rows, horizon):
    h = str(horizon)
    rows = [r for r in all_rows if r["exit"][h] is not None]
    if not rows:
        raise ValueError("No complete events")
    waves = sorted({r["wave"] for r in rows})
    rng = np.random.default_rng(20261228)
    first = rng.integers(0, len(waves), (5000, (len(waves)+1)//2, 1))
    draws = ((first + np.arange(2)) % len(waves)).reshape(5000,-1)[:,:len(waves)]
    reps, summary = {}, {}
    for side, label in [(True, "aligned"), (False,"opposed")]:
        group = [r for r in rows if r["aligned"] is side]
        summary[label], reps[label] = _group(group,h,waves,draws)
        for positive, suffix in [(True,"Positive"), (False,"Negative")]:
            filtered = [r for r in group if (r["score"]>0) is positive]
            summary[label+suffix], _ = _group(filtered,h,waves,draws)
    paired = [_contrast([r for r in rows if r["wave"]==w],h) for w in waves]
    paired = [x for x in paired if x is not None]
    extreme = max(rows, key=lambda r:abs(r["spy"][h]))
    early = [r for r in rows if r["exit"][h]<SPLIT]
    late = [r for r in rows if r["entry"]>=SPLIT]
    overlap = sum(any(r["ticker"]==s["ticker"] and r["entry"]<s["entry"]<r["exit"][h]
                      for s in rows) for r in rows)
    comparable = [r for r in rows if r["staleAligned"] is not None]
    delta = reps["aligned"]-reps["opposed"]
    summary.update(n=len(rows), waves=len(waves), censored=len(all_rows)-len(rows),
                   overlap=overlap, purged=len(rows)-len(early)-len(late),
                   earlyN=len(early), lateN=len(late))
    summary["difference"] = dict(
        mean=_contrast(rows,h), peerMean=_contrast(rows,h,basis="peers"),
        ci=_interval(delta, min(summary[k]["waves"] for k in reps)),
        early=_contrast(early,h), late=_contrast(late,h), pairedWaves=len(paired),
        withinWave=_mean(paired), staleMatch=_contrast(comparable,h),
        staleOil=_contrast(comparable,h,flag="staleAligned"),
        omitLargest=_contrast([r for r in rows if r is not extreme],h),
        leaveOneOut={name:_contrast([r for r in rows if r["ticker"]!=name],h)
                     for name in NAMES})
    return summary


def evaluate(bars, eps):
    rows, skipped = events(bars,eps)
    days = sorted(bars["SPY"])

    def tidy(v):
        if isinstance(v,dict):
            return {k:tidy(x) for k,x in v.items()}
        if isinstance(v,list):
            return [tidy(x) for x in v]
        return round(v,6) if isinstance(v,float) else v

    earlier = [r for r in rows if r["entry"] < IEX_START]
    pre_iex = {}
    if earlier:
        for h in HORIZONS:
            complete = [r for r in earlier if (r["exit"][str(h)] or IEX_START) < IEX_START]
            if complete:
                pre_iex[str(h)] = summarize(complete,h)
    return tidy(dict(version=VERSION, first=days[0], last=days[-1], preIex=pre_iex,
                     priceDigest=run.digest({n:bars[n] for n in (*NAMES,"SPY","USO")}),
                     filingDigest=run.digest(eps), events=rows, excluded=skipped,
                     summary={str(h):summarize(rows,h) for h in HORIZONS}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("panel", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--timing", choices=("earlier","unique"))
    args = parser.parse_args()
    bars, packet = run.read(args.panel), run.read(EPS)
    run.write(args.output, timing(bars,packet,strict_day=args.timing=="earlier")
              if args.timing else evaluate(bars,packet))
