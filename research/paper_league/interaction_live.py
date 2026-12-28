"""A separately locked rolling confirmation test, alongside the pre-filing version."""
from datetime import datetime, time, timezone
from pathlib import Path
from math import isfinite

from . import interaction as ix, challenge as ch, league, run, score

LOCK = ch.PLAN.with_name("rolling_oil.json")


def rolling(days, bars, scores):
    end, start = days[-1], days[-1-ix.WINDOW]
    def multiple(symbol):
        first,last = bars[symbol][start][1],bars[symbol][end][1]
        if not all(type(x) in (float,int) and isfinite(x) and x > 0 for x in (first,last)):
            raise ValueError("Invalid oil check")
        return last/first
    diff = 100*(multiple("USO")-multiple("SPY"))
    marks = {n:dict(raw=scores[n], through=end, oilPp=diff, agree=scores[n]*diff>0)
             for n in ix.ENERGY if scores.get(n)}
    info = ix.explain(scores,marks)
    info["note"] = f"USO minus SPY over 21 sessions {diff:+.2f} pp. " + info["note"]
    return info


def seal(base, spec, bars, now=None):
    ix.verify(base, spec)
    if run.digest(bars)!=spec["dataDigest"]:
        raise ValueError("Wrong market archive")
    initial = rolling(spec["warmup"],bars,spec["initial"]["earnings"]["scores"])
    lock = dict(parent=base["digest"], initial=initial, paperOnly=True,
                source=run.digest(Path(__file__).read_text(encoding="utf-8")),
                lockedUtc=(now or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat())
    lock["digest"]=run.digest(lock)
    verify(lock,base,spec)
    return lock


def verify(lock,base,spec):
    dt=datetime.fromisoformat(lock["lockedUtc"])
    if (lock["digest"]!=run.digest({k:v for k,v in lock.items() if k!="digest"})
            or lock["parent"]!=base["digest"] or lock["paperOnly"] is not True
            or lock["source"]!=run.digest(Path(__file__).read_text(encoding="utf-8"))
            or dt.tzinfo is None or not datetime.fromisoformat(base["lockedUtc"]) <= dt <
            datetime.combine(run.calendar(spec["sessions"])[0],time(9,30),run.ET)):
        raise ValueError("Unexpected rolling lock")


def attach(lock,base,spec,bars,result):
    verify(lock,base,spec)
    if result["confirmation"]!=lock["parent"]:
        raise ValueError("Missing companion")
    dates,names = result["dates"],spec["names"]
    decisions, reviews = {}, []
    for i,review in enumerate(result["reviews"]):
        d = review["close"]
        prefix = spec["warmup"] + dates[1:dates.index(d)+1]
        scores = review["models"]["earnings"]["scores"]
        info = lock["initial"] if not i else rolling(prefix,bars,scores)
        decisions[d] = {"rolling":ch.weights(names[:-1],info["scores"])}
        if not i:
            decisions[d]["spy"] = {"SPY":1.}
        reviews.append(dict(review,models=dict(review["models"],rolling=info)))
    opens = [[bars[n][d][0] for n in names] for d in dates]
    out = league.run(dates,names,opens,decisions,run.INIT,run.BPS)
    if out["curves"]["spy"]!=result["curves"]["spy"]:
        raise ValueError("Control mismatch")
    trades = [{k:t[k] for k in ("strategy","decisionDate","date","ticker","reason",
               "notional","cost","targetWeight")} for t in out["ledger"] if t["strategy"]=="rolling"]
    return dict(result, reviews=reviews, rollingLock=lock["digest"],
                curves=dict(result["curves"],rolling=out["curves"]["rolling"]),
                rows=dict(result["rows"],rolling=ch.standings(out)["rolling"]),
                trades=result["trades"]+trades)


def forward(spec,bars):
    result = ix.forward(spec,bars)
    try:
        return attach(run.read(LOCK),run.read(ix.LOCK),spec,bars,result)
    except (ArithmeticError,KeyError,TypeError,ValueError,OSError):
        return dict(result,rollingLock="unavailable")
