"""Score the paper league from adjusted daily bars. No broker, store or model API.

The original five books keep their pinned weights. Two separately locked tests
isolate the effect of updating the study portfolio within the same round.
"""
import argparse
from datetime import datetime, timezone, time
from pathlib import Path
from math import fsum, isfinite

import numpy as np

from . import league, run, strategies, study_signals

ORIGINAL = "a4e3cf0f155098f257ae359897ef0fc2ea04e1f06e928d3e1420917d408acfb1"
UPDATE = 5
ROUND = Path(__file__).resolve().parents[2] / "api" / "paper_round.json"


def seal(frozen, source, now=None):
    if (frozen["digest"] != ORIGINAL or
            run.digest({k:v for k,v in frozen.items() if k != "digest"}) != ORIGINAL or
            run.digest(source) != frozen["sourceDigest"]):
        raise ValueError("Original competition changed")
    days = sorted(source["closes"])
    names = frozen["names"]
    locked = now or datetime.now(timezone.utc)
    if run.freeze(source, locked)["weights"] != frozen["weights"]:
        raise ValueError("Inconsistent decision inputs")
    signal = study_signals.propose(days, names[:-1], run.matrix(source["closes"], days, names))
    spec = dict(frozen, warmup=days, signal=signal, updateEvery=UPDATE,
                studyLockedUtc=locked.astimezone(timezone.utc).isoformat())
    return dict(spec, roundDigest=run.digest(spec))


def check(spec):
    if (spec["digest"] != ORIGINAL or spec["roundDigest"] !=
            run.digest({k:v for k,v in spec.items() if k != "roundDigest"}) or
            run.digest({k:v for k,v in spec.items() if k not in
                        {"warmup","signal","updateEvery","studyLockedUtc","roundDigest","digest"}}) != ORIGINAL):
        raise ValueError("Round or baseline changed")
    dates = run.calendar(spec["warmup"] + spec["sessions"])
    if (len(spec["warmup"]) != 127 or spec["warmup"][-1] != spec["asof"] or
            spec["signal"]["asof"] != spec["asof"] or spec["updateEvery"] != UPDATE or
            spec["signal"]["version"] != study_signals.VERSION or
            datetime.fromisoformat(spec["studyLockedUtc"]) >= datetime.combine(dates[127],time(9,30),run.ET)):
        raise ValueError("Bad study lock")
    weights = spec["signal"]["weights"]
    if (set(weights) != set(spec["names"][:-1]) or abs(fsum(weights.values())-1) > 1e-12 or
            any(not isfinite(x) or not 0 < x <= 2/36+1e-12 for x in weights.values())):
        raise ValueError("Study book exceeds limits")


def _matrices(names, dates, bars):
    if set(names) != set(bars) or any(set(values) != set(dates) for values in bars.values()):
        raise ValueError("Expected the same sessions for all symbols")
    prices = np.asarray([[bars[n][d] for n in names] for d in dates])
    if (prices.shape != (len(dates), len(names), 2) or prices.dtype.kind not in 'iuf'
            or not np.isfinite(prices).all() or np.any(prices <= 0)):
        raise ValueError("Invalid open or close")
    return prices[:,:,0], prices[:,:,1]


def compact(result, signals):
    """Allow-list derived statistics. Keep underlying prices out of the site."""
    trades = [{k:row[k] for k in ("strategy","decisionDate","date","ticker","reason",
               "notional","cost","realized","targetWeight")} for row in result["ledger"]]
    # Round for display only. Never feed rounded weights back into execution.
    def tidy(value):
        if isinstance(value,dict):
            return {k:tidy(x) for k,x in value.items()}
        if isinstance(value,list):
            return [tidy(x) for x in value]
        return round(value, 7) if isinstance(value,float) else value
    return tidy({"dates":result["dates"],"curves":result["curves"],
                 "standings":result["standings"],"trades":trades,
                 "reviews":list(signals.values()), "pending":result["pending"]})


def _simulate(spec, names, dates, opens, closes, start, historical):
    last = len(dates)-1
    decisions, signals = {}, {}
    # The replay uses its final close as a mark, never a fill. The forward
    # round ends at the 22nd opening mark. No turnover at the final mark.
    end = last if historical else start + len(spec["sessions"])
    for i in range(start, min(last+1, end-1)):
        step = i-start
        proposal = {}
        if step % strategies.REFRESH == 0:
            proposal = (strategies.propose(dates[:i+1], names[:-1], closes[:i+1])
                        if historical else dict(spec["weights"]))
            if step:
                proposal.pop("spy", None)
        if step % UPDATE == 0 or "equal" in proposal:
            signal = (spec["signal"] if not historical and not step else
                      study_signals.propose(dates[:i+1],names[:-1],closes[:i+1]))
            signals[dates[i]] = signal
            if step % UPDATE == 0:
                proposal["adaptive"] = signal["weights"]
            if "equal" in proposal:
                proposal["study"] = signal["weights"]
        if proposal:
            decisions[dates[i]] = proposal
    marks = opens[start:].copy()
    if historical:
        marks[-1] = closes[-1]
    return league.run(dates[start:], names, marks, decisions, run.INIT, run.BPS), signals


def forward(spec, bars):
    """Require an unbroken common prefix, using only prior closes for every fill."""
    check(spec)
    names = spec["names"]
    dates = sorted(bars["SPY"])
    count = len(dates) - len(spec["warmup"])
    if count < 1 or dates != spec["warmup"] + spec["sessions"][:count]:
        raise ValueError("Incomplete or out-of-round data")
    opens, closes = _matrices(names, dates, bars)
    result, signals = _simulate(spec,names,dates,opens,closes,len(spec["warmup"])-1,False)
    return compact(result, signals)


def history(spec, panel):
    check(spec)
    run.check_feed(panel)
    names, dates = spec["names"], panel["dates"]
    run.calendar(dates)
    if (panel["names"] != names or dates[-127:] != spec["warmup"]
            or dates[-1] != "2026-12-24"):
        raise ValueError("Panel mismatch")
    opens, closes = _matrices(names,dates,panel["bars"])
    result, signals = _simulate(spec,names,dates,opens,closes,dates.index("2026-07-09"),True)
    baseline = run.replay(panel)
    if any(result["curves"][s] != baseline["curves"][s] for s in run.BOOKS):
        raise ValueError("One of the original trajectories changed")
    return dict(compact(result,signals), inputDigest=run.digest(panel),
                roundDigest=spec["roundDigest"], locked=spec["signal"],
                sessions=spec["sessions"], asof=spec["asof"], weights=spec["weights"],
                lockedUtc=spec["studyLockedUtc"])


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("panel", type=Path)
    p.add_argument("output", type=Path)
    args = p.parse_args()
    run.write(args.output, history(run.read(ROUND),run.read(args.panel)))
