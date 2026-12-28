"""Three independent paper hypotheses with a matched control. No account I/O."""
from datetime import datetime, time, timezone
from pathlib import Path
from math import isfinite
from numbers import Real

import numpy as np

from . import commodity, earnings, league, run, score, supply

PROXIES = ["USO", "UNG"]
MODELS = {"earnings": earnings, "supply": supply, "commodity": commodity}
VERSION = "directional-1"
PLAN = score.ROUND.with_name("league_directional.json")
EVENTS = score.ROUND.with_name("league_earnings.json")
STEP = 5
LOOKBACK = 127


def weights(names, scores):
    if (len(names) != 36 or len(set(names)) != 36 or not isinstance(scores, dict)
            or not scores.keys() <= set(names)
            or any(not isinstance(v, Real) or isinstance(v, bool) or not isfinite(v)
                   or not -1 <= v <= 1 for v in scores.values())):
        raise ValueError("Unknown stock or invalid signal")
    x = np.array([scores.get(n, 0.) for n in names], dtype=float)
    return dict(zip(names, ((1 + .5*(x-x.mean()))/len(names)).tolist()))


def prices(names, days, bars):
    run.calendar(days)
    if len(names) != 37 or names[-1] != "SPY":
        raise ValueError("Expected equity roster and market")
    return score._matrices(names + PROXIES, days, bars)


def evaluate(days, names, closes, events, explain=True):
    """Only this exact close window crosses the signal boundary."""
    if len(days) != LOOKBACK or closes.shape != (LOOKBACK, 39):
        raise ValueError("Expected complete history")
    stocks = names[:-1]
    context = {"earnings": events, "proxies": {
        n: closes[:, len(names)+j] for j, n in enumerate(PROXIES)}}
    args = (days, stocks, closes[:, :len(names)], context)
    reviews = {}
    for key, model in MODELS.items():
        scores = model.signal(*args)
        weights(stocks, scores)
        note = model.explain(*args) if explain else ""
        if not isinstance(note, str):
            raise ValueError("Malformed research note")
        reviews[key] = {"scores": {n: float(v) for n, v in scores.items() if v}, "note": note}
    return reviews


def targets(stocks, ratings):
    if set(ratings) != set(MODELS):
        raise ValueError("Need all three research rules")
    return {"control": weights(stocks, {}), **{
        k: weights(stocks, row["scores"]) for k, row in ratings.items()}}


def sources():
    folder = Path(__file__).parent
    return {n: run.digest((folder/(n+".py")).read_text(encoding="utf-8"))
            for n in [*MODELS, "challenge", "league"]}


def seal(base, bars, events, now=None):
    score.check(base)
    days, names = base["warmup"], base["names"]
    _, closes = prices(names, days, bars)
    initial = evaluate(days, names, closes, events)
    stamp = now or datetime.now(timezone.utc)
    spec = dict(version=VERSION, parent=base["roundDigest"], names=names,
                sessions=base["sessions"], warmup=days, sources=sources(),
                lockedUtc=stamp.astimezone(timezone.utc).isoformat(),
                eventsDigest=run.digest(events), dataDigest=run.digest(bars),
                initial=initial, paperOnly=True)
    spec["digest"] = run.digest(spec)
    validate(spec, base, events)
    return spec


def validate(spec, base, events):
    score.check(base)
    locked = datetime.fromisoformat(spec["lockedUtc"])
    if (spec["version"] != VERSION or spec["paperOnly"] is not True or
            spec["digest"] != run.digest({k:v for k,v in spec.items() if k != "digest"}) or
            spec["sources"] != sources() or spec["eventsDigest"] != run.digest(events) or
            spec["parent"] != base["roundDigest"] or
            any(spec[k] != base[k] for k in ("names","sessions","warmup")) or
            locked.tzinfo is None or
            not datetime.fromisoformat(base["studyLockedUtc"]) <= locked <
            datetime.combine(run.calendar(spec["sessions"])[0], time(9,30), run.ET)):
        raise ValueError("Unexpected directional edition or late lock")
    targets(spec["names"][:-1], spec["initial"])


def schedule(names, days, closes, events, start, stop, initial=None, explain=False):
    """Indices refer to decision closes. Stop is exclusive, even for pending targets."""
    if not LOOKBACK-1 <= start < stop <= len(days):
        raise ValueError("Invalid close range")
    instructions, trail = {}, []
    for i in range(start, stop, STEP):
        part = slice(i-LOOKBACK+1, i+1)
        review = (initial if i == start and initial is not None else
                  evaluate(days[part], names, closes[part], events, explain))
        entry = targets(names[:-1], review)
        if i == start:
            entry["spy"] = {"SPY": 1.}
        instructions[days[i]] = entry
        if explain:
            trail.append(dict(close=days[i], opened=days[i+1] if i+1<len(days) else None,
                              models=review))
    return instructions, trail


def standings(result):
    return {r["strategy"]: {k:r[k] for k in ("equity","returnPct","maxDrawdownPct",
            "turnoverPct","cost","trades")} for r in result["standings"]}


def forward(spec, bars):
    events = run.read(EVENTS)
    validate(spec, run.read(score.ROUND), events)
    days = sorted(bars["SPY"])
    count = len(days) - len(spec["warmup"])
    if count < 1 or days != spec["warmup"] + spec["sessions"][:count]:
        raise ValueError("Missing or unexpected trading session")
    names = spec["names"]
    opens, closes = prices(names, days, bars)
    start = len(spec["warmup"])-1
    stop = min(len(days), start+len(spec["sessions"])-1)
    instructions, trail = schedule(names, days, closes, events, start, stop, spec["initial"], True)
    result = league.run(days[start:], names, opens[start:, :len(names)], instructions, run.INIT, run.BPS)
    # Cash precedes the first opening mark. Never publish raw bars or fractional units.
    return dict(dates=days[start:], reviews=trail, rows=standings(result),
                curves=result["curves"], trades=[{k:t[k] for k in (
                    "strategy","decisionDate","date","ticker","reason","notional","cost","targetWeight")}
                    for t in result["ledger"]])
