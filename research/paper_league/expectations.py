"""Offline, matched walk-forward comparisons. See expectations.md for the protocol."""
import argparse
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from hashlib import sha256
from math import log
from pathlib import Path
from statistics import fmean

import numpy as np

from . import drift_study, driver_study as driver, earnings, run

# Feature pairs are quarterly log change and trailing 21-session simple return.
WIDTH = {"market": 2, "prices": 6, "full": 8}
SESSIONS = 21
LAG_DAYS = 14


@dataclass(frozen=True)
class Report:
    end: str
    ticker: str
    through: str
    available: str  # Last 10-Q in the whole wave, including omitted issuers
    x: tuple
    score: float
    peer_pp: float | None  # Held out of all fitting, including standardization


def candidate(timing, end, filed):
    accepted, count, accession, release = timing
    if type(count) is not int or count < 0:
        raise ValueError("Invalid candidate count")
    if count != 1:
        return None
    if not all((accepted, accession, release)):
        raise ValueError("Incomplete candidate")
    q, k = datetime.fromisoformat(accepted), datetime.fromisoformat(release)
    if q.tzinfo is None or k.tzinfo is None or k >= q:
        raise ValueError("Need a unique earlier 8-K")
    day = k.astimezone(run.ET).date().isoformat()
    lag = (date.fromisoformat(filed)-q.astimezone(run.ET).date()).days
    if not end < day or not 0 <= lag <= 4:
        raise ValueError("Invalid acceptance order")
    return day


def rows(eps, spot, bars, embargo=0):
    if eps["version"] != earnings.VERSION:
        raise ValueError("Unknown filing archive")
    if type(embargo) is not int or embargo < 0:
        raise ValueError("Cannot move cutoff forward")
    days = drift_study._validate(bars)
    close = {n: {d: pair[1] for d, pair in bars[n].items()}
             for n in (*driver.FIRMS, "SPY")}
    quarters = driver.observations(eps, dict(spot, market=close["SPY"]))
    levels = {n: driver.means(close[n]) for n in driver.FIRMS}
    filings = {(n, end): (filed, acc) for n in driver.FIRMS
               for filed, end, acc, _ in eps["rows"][n]}
    reports, skipped = [], Counter()
    for q in quarters:
        year, quarter = int(q.end[:4]), int(q.end[5:7]) // 3
        # All stocks share the validated SPY calendar, including the 55-day floor.
        annual = {n: log(s[year, quarter] / s[year-1, quarter]) for n, s in levels.items()}
        for n, score in zip(driver.FIRMS, q.y, strict=True):
            filed, acc = filings[n, q.end]
            day = candidate(eps["timing"][acc], q.end, filed)
            if day is None:
                skipped["notUnique"] += 1
                continue
            t = bisect_left(days, day) - 1 - embargo
            if t < SESSIONS or filed > days[-1]:
                skipped["outsidePanel"] += 1
                continue
            if (date.fromisoformat(days[t])-date.fromisoformat(q.end)).days < LAG_DAYS:
                skipped["lag"] += 1
                continue
            peers = [k for k in driver.FIRMS if k != n]
            recent = {k: s[days[t]] / s[days[t-SESSIONS]] - 1 for k, s in close.items()}
            long_peer = fmean(annual[k] for k in peers)
            short_peer = fmean(recent[k] for k in peers)
            x = (q.x[0], recent["SPY"], annual[n]-long_peer, recent[n]-short_peer,
                 long_peer-q.x[0], short_peer-recent["SPY"], q.x[1], q.x[2])

            # Wait a full subsequent session before the entry open. Missing
            # exits may censor the drift comparison, never the forecast.
            entry = bisect_right(days, filed) + 1
            exit_at = entry + SESSIONS
            pp = None
            if exit_at < len(days):
                change = {k: bars[k][days[exit_at]][0] / bars[k][days[entry]][0] - 1
                          for k in driver.FIRMS}
                pp = 100 * (change[n] - fmean(change[k] for k in peers))
            reports.append(Report(q.end, n, days[t], q.available, x, score, pp))
    return reports, dict(skipped)


def forecast(reports):
    grouped = defaultdict(dict)
    for r in reports:
        wave = grouped[r.end]
        if r.ticker in wave or (wave and next(iter(wave.values())).available != r.available):
            raise ValueError("Duplicate issuer or inconsistent availability within wave")
        wave[r.ticker] = r
    known, out = [], []
    for end in sorted(grouped):
        prior = [r for r in known if r.available < end]
        current = list(grouped[end].values())
        if len({r.end for r in prior}) >= driver.MIN_QUARTERS:
            x = np.array([r.x for r in prior])
            y = np.array([r.score for r in prior])
            for r in current:
                pred = {name: driver.predict(x[:, :w], y, np.array(r.x[:w]))
                        for name, w in WIDTH.items()}
                out.append((r, pred))
        known.extend(current)
    if not out:
        raise ValueError("No forecasts after eight prior waves")
    return out


def interval(items):
    """Bootstrap complete years with replacement and preserve report weighting."""
    groups = defaultdict(list)
    for year, delta in items:
        groups[year].append(delta)
    if len(groups) < 5:
        return None
    counts = np.array([len(g) for g in groups.values()])
    totals = np.array([sum(g) for g in groups.values()])
    draws = np.random.default_rng(20261228).integers(0, len(groups), (5000, len(groups)))
    values = totals[draws].sum(axis=1) / counts[draws].sum(axis=1)
    return np.quantile(values, [.025, .975]).tolist()


def drift(output):
    matched = [(r, p) for r, p in output if r.peer_pp is not None and r.score != 0]
    if not matched:
        return None

    def signed(r, estimate=0):
        gap = r.score - estimate
        return r.peer_pp * ((gap > 0) - (gap < 0))

    raw = [signed(r) for r, _ in matched]
    residual = [signed(r, p["full"]) for r, p in matched]
    pairs = [(r.end[:4], b-a) for (r, _), a, b in zip(matched, raw, residual, strict=True)]
    return dict(n=len(matched), rawPp=fmean(raw), residualPp=fmean(residual),
                pricesResidualPp=fmean(signed(r, p["prices"]) for r, p in matched),
                gainPp=fmean(b-a for a, b in zip(raw, residual)), ci=interval(pairs),
                rawHits=sum(a > 0 for a in raw), residualHits=sum(a > 0 for a in residual),
                switched=sum(r.score*(r.score-p["full"]) < 0 for r, p in matched),
                neutral=sum(r.score == p["full"] for r, p in matched))


def summary(eps, spot, bars, embargo=0):
    reports, skipped = rows(eps, spot, bars, embargo)
    out = forecast(reports)
    ends = {r.end for r, _ in out}
    n = sum(r.score != 0 for r, _ in out)
    models = {}
    for key in WIDTH:
        mae = fmean(abs(r.score-p[key]) for r, p in out)
        hits = sum(r.score*p[key] > 0 for r, p in out)
        models[key] = dict(mae=mae, hits=hits, signPct=100*hits/n if n else None)
    pairs = [(r.end[:4], abs(r.score-p["prices"]) - abs(r.score-p["full"])) for r, p in out]
    return dict(n=len(out), nonzero=n, waves=len(ends), years=len({s[:4] for s in ends}),
                first=min(ends), last=max(ends), skipped=skipped, warmup=len(reports)-len(out),
                maeGain=fmean(d for _, d in pairs), maeCI=interval(pairs), drift=drift(out),
                **models)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("source", "yahoo", "iex", "output"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    events = run.read(driver.FILES)
    prices = driver.load_spot(args.source)
    paths = [args.source/k for k in ("wti.csv", "henry.csv", "spy.json")]
    paths.extend([driver.FILES, args.yahoo, args.iex])
    result = {"receipts": {p.name: sha256(p.read_bytes()).hexdigest() for p in paths}}
    for label, path in (("yahoo", args.yahoo), ("iex", args.iex)):
        panel = run.read(path)
        result[label] = summary(events, prices, panel)
        result[label]["embargo"] = summary(events, prices, panel, embargo=5)
    run.write(args.output, result)
