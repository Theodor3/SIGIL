"""Paper-only oil confirmation overlay. Shares the directional prices and schedule."""
from bisect import bisect_left
from datetime import datetime, time, timezone
from pathlib import Path

import numpy as np

from . import challenge as ch, earnings, league, run, score

ENERGY = ("COP", "CVX", "OXY", "SLB", "XOM")
WINDOW = 21
VERSION = "oil-confirmation-1"
LOCK = ch.PLAN.with_name("confirmation.json")


def classify(days, uso, spy, events, scores):
    """Pre-filing return window. Never use a price on or after the filing."""
    if (len(days) != len(uso) or len(days) != len(spy) or not days
            or any(a >= b for a,b in zip(days, days[1:]))):
        raise ValueError("Unaligned closes")
    marks = {}
    for symbol in ENERGY:
        if not scores.get(symbol):
            continue
        eligible = [row for row in events["rows"][symbol]
                    if row[0] < days[-1] and row[0] <= events["asof"]]
        if not eligible:
            raise ValueError("Missing eligible filing")
        filing = eligible[-1][0]
        end = bisect_left(days, filing)-1
        start = end-WINDOW
        if start < 0:
            raise ValueError("Short pre-filing window")
        x = np.asarray([uso[start:end+1],spy[start:end+1]])
        if x.dtype.kind not in 'fiu' or not np.isfinite(x).all() or (x<=0).any():
            raise ValueError("Invalid confirmation window")
        diff = float(100*(x[0,-1]/x[0,0]-x[1,-1]/x[1,0]))
        marks[symbol] = dict(filed=filing, through=days[end], oilPp=diff,
                             agree=bool(scores[symbol]*diff>0), raw=scores[symbol])
    return marks


def filter_scores(scores, marks):
    if set(marks) != {k for k in ENERGY if scores.get(k)}:
        raise ValueError("Missing oil classification")
    kept = dict(scores)
    for n,m in marks.items():
        if not m["agree"]:
            kept.pop(n)
    return kept


def explain(scores, marks):
    selected = filter_scores(scores,marks)
    blocks = sorted(n for n,m in marks.items() if not m["agree"])
    note = (f"{len(marks)-len(blocks)} of {len(marks)} active energy signals confirmed. "
            if marks else "No active energy surprises. ")
    note += ("Removed "+", ".join(blocks)+" before redistributing weights."
             if blocks else "Same scores as plain earnings.")
    return dict(scores=selected, note=note, energy=marks)


def code_digest():
    return run.digest([p.read_text(encoding="utf-8") for p in
                       (Path(__file__),Path(earnings.__file__))])


def seal(spec, bars, now=None):
    events = run.read(ch.EVENTS)
    ch.validate(spec, run.read(score.ROUND), events)
    if run.digest(bars) != spec["dataDigest"]:
        raise ValueError("Use the same vintage as original earnings")
    names, days = spec["names"],spec["warmup"]
    _, closes = ch.prices(names,days,bars)
    base = spec["initial"]["earnings"]["scores"]
    marks = classify(days,closes[:,len(names)],closes[:,len(names)-1],events,base)
    plan = dict(version=VERSION, parent=spec["digest"], initial=explain(base,marks),
                code=code_digest(), paperOnly=True,
                lockedUtc=(now or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat())
    plan["digest"] = run.digest(plan)
    verify(plan,spec)
    return plan


def verify(plan,spec):
    dt = datetime.fromisoformat(plan["lockedUtc"])
    if (plan["version"] != VERSION or plan["parent"] != spec["digest"]
            or plan["paperOnly"] is not True or plan["code"] != code_digest()
            or plan["digest"] != run.digest({k:v for k,v in plan.items() if k!="digest"})
            or dt.tzinfo is None or not datetime.fromisoformat(spec["lockedUtc"]) <= dt <
            datetime.combine(run.calendar(spec["sessions"])[0],time(9,30),run.ET)):
        raise ValueError("Invalid confirmation edition")
    expected = explain(spec["initial"]["earnings"]["scores"],plan["initial"]["energy"])
    if plan["initial"] != expected:
        raise ValueError("Inconsistent initial scores")


def attach(plan, spec, bars, result):
    """The original frozen filings only decay. Never revise their oil classifications."""
    verify(plan,spec)
    names = spec["names"]
    dates = result["dates"]
    decisions, reports = {}, []
    frozen = plan["initial"]["energy"]
    for i, review in enumerate(result["reviews"]):
        scores = review["models"]["earnings"]["scores"]
        marks = {}
        for name in ENERGY:
            if scores.get(name):
                initial = frozen[name]
                if initial["raw"]*scores[name] <= 0 or abs(scores[name])>abs(initial["raw"])+1e-10:
                    raise ValueError("Unexpected new energy observation")
                marks[name] = dict(initial,raw=scores[name])
        info = explain(scores,marks)
        if i == 0 and info != plan["initial"]:
            raise ValueError("Starting archive mismatch")
        orders={"confirmed":ch.weights(names[:-1],info["scores"])}
        if i==0:
            orders["spy"]={"SPY":1.}
        decisions[review["close"]] = orders
        reports.append({**review,"models":dict(review["models"],confirmed=info)})
    opens = np.array([[bars[n][d][0] for n in names] for d in dates])
    out = league.run(dates,names,opens,decisions,run.INIT,run.BPS)
    if out["curves"]["spy"] != result["curves"]["spy"]:
        raise ValueError("Mismatched benchmark")
    trades = [{k:t[k] for k in ("strategy","decisionDate","date","ticker","reason",
               "notional","cost","targetWeight")} for t in out["ledger"] if t["strategy"]=="confirmed"]
    return dict(result, reviews=reports, confirmation=plan["digest"],
                curves=dict(result["curves"],confirmed=out["curves"]["confirmed"]),
                rows=dict(result["rows"],confirmed=ch.standings(out)["confirmed"]),
                trades=result["trades"]+trades)


def forward(spec,bars):
    result = ch.forward(spec,bars)
    try:
        return attach(run.read(LOCK),spec,bars,result)
    except (ArithmeticError,KeyError,TypeError,ValueError,OSError):
        # An unavailable fourth book cannot suppress or impersonate the other three.
        return dict(result,confirmation="unavailable")
