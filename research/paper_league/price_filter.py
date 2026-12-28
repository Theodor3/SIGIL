"""Offline historical portfolio test. No order, account or live scoring paths."""
import argparse
from bisect import bisect_right
from math import isclose, isfinite
from pathlib import Path

import numpy as np

from . import challenge, earnings, expectations, interaction_review, league, run
from .driver_study import FILES, FIRMS, load_spot


def estimates(archive, spot, prices, embargo=0):
    """Retain the pre-report model outputs only, never future exit availability."""
    reports, _ = expectations.rows(archive, spot, prices, embargo)
    results = {}
    for report, predicted in expectations.forecast(reports):
        results[report.ticker, report.end] = (report.through, report.score, predicted)
    return results


def adjust(days, events, baseline, model, forecasts):
    adjusted = dict(baseline)
    used = set()
    for name in FIRMS:
        if not baseline.get(name):
            continue
        history = [row for row in events["rows"][name]
                   if row[0] < days[-1] and row[0] <= events["asof"]]
        filed, end, accession, _ = history[-1]
        key = name, end
        if key not in forecasts:
            continue
        through, score, predicted = forecasts[key]
        estimate = predicted[model]
        age = len(days) - bisect_right(days, filed) - 1
        scale = (earnings.LIFETIME - age) / earnings.LIFETIME
        if (not end < through < filed or filed < days[0] or not 0 <= age < earnings.LIFETIME
                or not isfinite(estimate) or abs(estimate) > 1
                or not isclose(baseline[name], score * scale, abs_tol=1.e-11)):
            raise ValueError("Filing cutoff, EPS score or prediction mismatch")
        adjusted[name] = max(-1., min(1., score - estimate)) * scale
        used.add(accession)
    return adjusted, used


def schedule(names, days, events, forecasts, early, start, stop):
    decisions = {}
    covered, eligible = set(), set()
    for i in range(start, stop, challenge.STEP):
        window = days[i+1-challenge.LOOKBACK:i+1]
        raw = earnings.signal(window, names[:-1], None, {"earnings": events})
        for name in FIRMS:
            if raw.get(name):
                eligible.add(next(r[2] for r in reversed(events["rows"][name])
                                  if r[0] < window[-1] and r[0] <= events["asof"]))
        prices, matched = adjust(window, events, raw, "prices", forecasts)
        full, same = adjust(window, events, raw, "full", forecasts)
        if matched != same:
            raise ValueError("Unpaired forecast populations")
        covered.update(matched)
        buffered, _ = adjust(window, events, raw, "full", early)
        models = dict(earnings=raw, prices=prices, full=full, buffered=buffered, control={})
        decisions[days[i]] = {k:challenge.weights(names[:-1], v) for k,v in models.items()}
        if i == start:
            decisions[days[i]]["spy"] = {"SPY":1.}
    return decisions, dict(eligible=len(eligible), covered=len(covered))


def replay(bars, ref, spec, events, forecasts, early):
    history = ref["history"]
    if run.digest(bars) != history["panelDigest"]:
        raise ValueError("Use the original contest price archive")
    names = spec["names"]
    days = sorted(bars["SPY"])
    op, _ = challenge.prices(names, days, bars)
    start = days.index("2023-05-19") - 1
    if start < challenge.LOOKBACK - 1:
        raise ValueError("Need full decision history")
    periods = []
    for a,b in ((0,230), (230,460), (460,690), (690,901), (0,901)):
        first, stop = start+a, start+b+1
        dates = days[first:stop]
        decisions, coverage = schedule(names, days, events, forecasts, early, first, stop-2)
        marks = op[first:stop,:len(names)]
        out = league.run(dates, names, marks, decisions, run.INIT, run.BPS)
        rows = challenge.standings(out)
        if b-a < 901:
            periods.append(dict(start=dates[1], end=dates[-1],
                                returns={k:r["returnPct"] for k,r in rows.items()}))
    if dates[1::5] != history["dates"] or len(decisions) != 180:
        raise ValueError("Replay does not match league calendar")
    for key in ("earnings", "control", "spy"):
        np.testing.assert_allclose(out["curves"][key][1::5], history["curves"][key],
                                   atol=1.e-7, rtol=0)
    stress = {str(bps):challenge.standings(league.run(dates, names, marks, decisions,
                                                      run.INIT, bps)) for bps in (0,25)}
    delayed = {dates[dates.index(d)+1]:v for d,v in decisions.items()}
    stress["late"] = challenge.standings(league.run(dates[1:], names, marks[1:], delayed))
    return dict(version="pricing-replay-1", panelDigest=history["panelDigest"],
                start=dates[1], end=dates[-1], intervals=len(decisions), coverage=coverage,
                rows=rows, periods=periods, stress=stress, bps=run.BPS,
                stats={k:interaction_review.summarize(out, decisions, k)
                       for k in ("prices", "full", "buffered")})


def build(folder):
    bars = {n:b for p in folder.glob("iex-group-*.json") for n,b in run.read(p).items()}
    events = run.read(challenge.EVENTS)
    packet = run.read(FILES)
    # Match *all* shared reports, including the accession and the underlying EPS data.
    for n in FIRMS:
        if not all(row in packet["rows"][n] for row in events["rows"][n]):
            raise ValueError("Inconsistent filing archives")
    spot = load_spot(folder)
    prices = run.read(folder/"ix-long.json")
    return replay(bars, run.read(folder/"directional.json"), run.read(challenge.PLAN),
                  events, estimates(packet, spot, prices), estimates(packet, spot, prices, 5))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run.write(args.output, build(args.inputs))
