"""Offline relative-price anticipation around seasonal earnings reports."""
import argparse
from bisect import bisect_left
from collections import Counter
from datetime import date, datetime
from math import fsum
from pathlib import Path
from statistics import median

import numpy as np

from . import drift_study as drift, earnings, run

WINDOW = 21
VERSION = "energy-anticipation-1"
SYMBOLS = (*drift.NAMES, "SPY", "USO")


def _candidate(event, timing):
    accepted, count, accession, release = timing
    if type(count) is not int or count < 0:
        raise ValueError("Invalid 8-K count")
    if count != 1:
        return None
    if not (accepted and accession and release):
        raise ValueError("Incomplete candidate")
    q, k = datetime.fromisoformat(accepted), datetime.fromisoformat(release)
    if q.tzinfo is None or k.tzinfo is None or k >= q:
        raise ValueError("Require an earlier 8-K and timezone-aware timestamps")
    day = k.astimezone(run.ET).date()
    lag = (date.fromisoformat(event["filed"]) - q.astimezone(run.ET).date()).days
    if not 0 <= lag <= 4 or day <= date.fromisoformat(event["period"]):
        raise ValueError("Inconsistent acceptance dates")
    return day.isoformat()


def events(bars, eps):
    """Return only completed events. Keep missing and ineligible counts distinct."""
    if eps["version"] != earnings.VERSION:
        raise ValueError("Unknown filing archive")
    reports, excluded = drift.events(bars, eps)
    skipped = Counter(excluded)
    lookup = {(name, filed): acc for name in drift.NAMES
              for filed, _, acc, _ in eps["rows"][name]}
    days = sorted(bars["SPY"])
    index = {day:i for i,day in enumerate(days)}
    rows = []

    def change(symbol, i, j, col=1):
        return 100 * (bars[symbol][days[j]][col] / bars[symbol][days[i]][col] - 1)

    def relative(name, i, j, col=1):
        stock = change(name, i, j, col)
        peers = fsum(change(n, i, j, col) for n in drift.NAMES if n != name) / 4
        return stock - peers, stock - change("SPY", i, j, col)

    for report in reports:
        name, filed = report["ticker"], report["filed"]
        accession = lookup[name, filed]
        timing = eps["timing"][accession]
        candidate = _candidate(report, timing)
        if candidate is None:
            skipped["notUnique"] += 1
            continue
        end = bisect_left(days, candidate) - 1
        start = end - WINDOW
        if start < 0:
            skipped["shortLead"] += 1
            continue
        before, spy_before = relative(name, start, end)
        if not before:
            skipped["flatLead"] += 1
            continue
        h = str(WINDOW)
        if not report["exit"][h]:
            skipped["pending"] += 1
            continue
        entry, decision = index[report["entry"]], index[report["decision"]]
        score = report["score"]
        sign = 1 if score > 0 else -1
        news, spy_news = relative(name, end, decision)
        buffered = relative(name, start-5, end-5)[0] if start >= 5 else None
        delayed = (relative(name, entry+1, entry+1+WINDOW, 0)[0]
                   if entry+1+WINDOW < len(days) else None)
        rows.append(dict(
            ticker=name, wave=report["wave"], period=report["period"], filed=filed,
            accession=accession, candidate=candidate, candidateAccession=timing[2],
            start=days[start], through=days[end], decision=report["decision"],
            entry=report["entry"], exit=report["exit"][h], score=score,
            before=sign*before, news=sign*news, after=report["peers"][h],
            spyBefore=sign*spy_before, spyNews=sign*spy_news, spy=report["spy"][h],
            oilPp=change("USO", start, end) - change("SPY", start, end),
            buffered=sign*buffered if buffered else None,
            delayed=sign*delayed if delayed is not None else None))
    return rows, dict(skipped)


def _mean(values):
    return fsum(values)/len(values) if values else None


def _gap(rows, value="after", group="before"):
    ahead = [r[value] for r in rows if r[group] > 0]
    behind = [r[value] for r in rows if r[group] < 0]
    return _mean(ahead) - _mean(behind) if ahead and behind else None


def _group(rows):
    values = [r["after"] for r in rows]
    return dict(n=len(rows), waves=len({r["wave"] for r in rows}),
                before=_mean([r["before"] for r in rows]),
                news=_mean([r["news"] for r in rows]), after=_mean(values),
                median=median(values) if values else None,
                continued=sum(v > 0 for v in values), reversed=sum(v < 0 for v in values),
                spyBefore=_mean([r["spyBefore"] for r in rows]),
                spyNews=_mean([r["spyNews"] for r in rows]), spy=_mean([r["spy"] for r in rows]),
                spyContinued=sum(r["spy"] > 0 for r in rows),
                spyReversed=sum(r["spy"] < 0 for r in rows))


def _comparison(rows, waves, draws):
    ahead = [r for r in rows if r["before"] > 0]
    behind = [r for r in rows if r["before"] < 0]
    a, b = _group(ahead), _group(behind)

    def resampled(group, field):
        index = [waves[r["wave"]] for r in group]
        sums = np.bincount(index, weights=[r[field] for r in group], minlength=len(waves))
        counts = np.bincount(index, minlength=len(waves))[draws].sum(axis=1)
        return np.divide(sums[draws].sum(axis=1), counts,
                         out=np.full(len(counts), np.nan), where=counts > 0)

    def interval(field):
        if min(a["waves"], b["waves"]) < 5:
            return [None, None]
        return drift._interval(resampled(ahead, field) - resampled(behind, field),
                               min(a["waves"], b["waves"]))

    return dict(ahead=a, behind=b, gap=_gap(rows), ci=interval("after"),
                spyGap=_gap(rows, "spy"), spyCi=interval("spy"))


def summarize(rows):
    if not rows:
        raise ValueError("No completed anticipation windows")
    waves = {w:i for i,w in enumerate(sorted({r["wave"] for r in rows}))}
    size = len(waves)
    rng = np.random.default_rng(20261228)
    starts = rng.integers(0, size, (5000, (size+1)//2, 1))
    draws = ((starts + np.arange(2)) % size).reshape(5000, -1)[:, :size]

    def compare(group):
        return _comparison(group, waves, draws)

    result = compare(rows)
    pairs = [_gap([r for r in rows if r["wave"] == w]) for w in waves]
    matched = [x for x in pairs if x is not None]
    largest = max(rows, key=lambda r:abs(r["after"]))
    strict = [r for r in rows if r["candidate"] < r["filed"]]
    delayed = [r for r in rows if r["delayed"] is not None]
    buffered = [r for r in rows if r["buffered"] is not None]
    ahead, behind = result["ahead"], result["behind"]
    result.update(
        n=len(rows), waves=size, pairedWaves=len(matched), withinWave=_mean(matched),
        strictN=len(strict), strictGap=_gap(strict),
        delayN=len(delayed), delayMatched=_gap(delayed), delayGap=_gap(delayed, "delayed"),
        bufferedN=len(buffered), bufferedMatched=_gap(buffered),
        bufferedGap=_gap(buffered, group="buffered"),
        switched=sum(r["buffered"] * r["before"] < 0 for r in buffered),
        omitLargest=_gap([r for r in rows if r is not largest]),
        leaveOneOut={n:_gap([r for r in rows if r["ticker"] != n]) for n in drift.NAMES},
        omitWave={w:_gap([r for r in rows if r["wave"] != w]) for w in waves},
        oilAligned=compare([r for r in rows if r["score"] * r["oilPp"] > 0]),
        oilOpposed=compare([r for r in rows if r["score"] * r["oilPp"] < 0]),
        positiveGap=_gap([r for r in rows if r["score"] > 0]),
        negativeGap=_gap([r for r in rows if r["score"] < 0]),
        # Prior-trend sign = sign(before) times sign(EPS). Weight each event equally.
        trend=_mean([r["after"] if r["before"] > 0 else -r["after"] for r in rows]),
        trendBalanced=((ahead["after"] - behind["after"])/2
                       if ahead["n"] and behind["n"] else None))
    return result


def build(iex, yahoo, eps):
    if min(iex["SPY"]) != drift.IEX_START:
        raise ValueError("Expected the original IEX start date")

    def sample(panel, earlier):
        # Trim even the shifted exit at the boundary. Never splice vendors.
        bars = {n:{d:p for d,p in panel[n].items() if d <= eps["asof"]
                   and (not earlier or d < drift.IEX_START)} for n in SYMBOLS}
        rows, skipped = events(bars, eps)
        summary = summarize(rows)
        return dict(first=rows[0]["entry"], last=rows[-1]["exit"],
                    priceDigest=run.digest(bars), excluded=skipped, events=rows, summary=summary)

    def tidy(v):
        if isinstance(v, dict):
            return {k:tidy(x) for k,x in v.items()}
        if isinstance(v, list):
            return [tidy(x) for x in v]
        return round(v, 8) if isinstance(v, float) else v

    return tidy(dict(version=VERSION, filingDigest=run.digest(eps),
                     iex=sample(iex, False), earlier=sample(yahoo, True)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("iex", type=Path)
    parser.add_argument("yahoo", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run.write(args.output, build(run.read(args.iex), run.read(args.yahoo), run.read(drift.EPS)))
