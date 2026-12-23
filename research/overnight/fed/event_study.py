"""Rebuild a descriptive cross-market event study using local snapshot files."""
import csv
import json
import math
import re
import os
from bisect import bisect_right
from datetime import date, datetime, timezone, timedelta
from fractions import Fraction
from pathlib import Path
from statistics import mean, median

from policy_sources import ROOT, CALENDAR, digest, statement, implementation, meeting_dates

BASE = Path(os.environ.get("SIGIL_RESEARCH_ROOT",Path.home()/"Documents"/"Codex"))
FX = BASE/"2026-11-17"/"task-8"/"sigil-volatility-feasibility"/"eurusd"
SPY = BASE/"2026-11-10"/"sigil-downside-study"
FREEZE = "c1afb0577dc0e04ec1b807bbe844d8078e45c2b81691f9fa83141f8d5fef1feb"


def read_panel(path, key, cols, sha):
    data = path.read_bytes()
    if digest(data) != sha:
        raise ValueError(f"Snapshot checksum mismatch {path.name}")
    panel={}
    for row in csv.DictReader(data.decode("utf-8-sig").splitlines()):
        d=row[key]
        if not "2022-01-01" <= d <= "2025-12-31":
            continue
        vals=[float(row[k]) for k in cols]
        if d in panel or not all(math.isfinite(v) and v>0 for v in vals):
            raise ValueError("Duplicate date or invalid price")
        panel[d] = vals
    return panel


def range_value(s):
    return float(sum(Fraction(t) for t in s.split("-")))


def adopted(body, note):
    bounds = r"([0-9/-]+) to ([0-9/-]+) percent\b"
    majority = re.findall(r"Committee decided to (raise|keep|maintain|lower) the target range "
                          r"for the federal funds rate (?:by [0-9/]+ percentage point )?(?:at|to) "+bounds,body)
    directive = re.findall(r"federal funds rate in a target range of "+bounds,note)
    if len(majority)!=1 or len(directive)!=1:
        raise ValueError("Missing or ambiguous Fed decision")
    verb,a,b=majority[0]
    lo,hi=range_value(a),range_value(b)
    if (lo,hi)!=tuple(map(range_value,directive[0])) or hi-lo!=.25:
        raise ValueError("Inconsistent monetary policy decision")
    return {"raise":"raise","keep":"hold","maintain":"hold","lower":"cut"}[verb],lo,hi


def window(panel, day):
    calendar=sorted(panel)
    i=bisect_right(calendar,day)
    if i+5 >= len(calendar):
        raise ValueError("Incomplete event window")
    a,b=calendar[i],calendar[i+5]
    if (date.fromisoformat(b)-date.fromisoformat(day)).days>14:
        raise ValueError("Window has a large calendar gap")
    return a,b,panel[a],panel[b]


def changes(fx,spy,day,action):
    f0,f1,(u0,g0,j0),(u1,g1,j1)=window(fx,day)
    s0,s1,(v0,),(v1,)=window(spy,day)
    # ECB values are units per EUR. Derive USD per GBP and JPY per USD.
    eur=100*(u1/u0-1)
    gbp=100*((u1/g1)/(u0/g0)-1)
    jpy=100*((j1/u1)/(j0/u0)-1)
    eq=100*(v1/v0-1)
    sign={"raise":1,"cut":-1,"hold":0}[action]
    signed=sign*(mean([-eur,-gbp,jpy])-eq)/2 if sign else None
    return dict(fx_start=f0,fx_end=f1,spy_start=s0,spy_end=s1,
                eurusd_pct=round(eur,6),gbpusd_pct=round(gbp,6),usdjpy_pct=round(jpy,6),
                spy_pct=round(eq,6),signed_basket_pct=None if signed is None else round(signed,6))


def summarize(events):
    moves=[e["signed_basket_pct"] for e in events if e["action"]!="hold"]
    placebo=[e["placebo_pct"] for e in events if e["action"]!="hold"]
    return dict(n=len(moves),positive=sum(v>0 for v in moves),mean_pct=round(mean(moves),5),
                median_pct=round(median(moves),5),placebo_mean_pct=round(mean(placebo),5))


def build():
    if digest((ROOT/"hypothesis.md").read_bytes().replace(b"\r\n",b"\n"))!=FREEZE:
        raise ValueError("Hypothesis changed")
    fxmeta=json.loads((FX/"source-manifest.json").read_text())
    spymeta=json.loads((SPY/"manifest.json").read_text())
    fx=read_panel(FX/"ecb-history.csv","Date",["USD","GBP","JPY"],fxmeta["expanded_sha256"])
    spy=read_panel(SPY/"spy-adjusted.csv","date",["close"],spymeta["sha256"])
    model=json.loads((ROOT/"model_results.json").read_text())
    cases={r["date"]:r for r in model["cases"]}
    events=[]
    previous=None
    last_end="0000-00-00"
    for d in meeting_dates():
        day=datetime.strptime(d,"%Y%m%d").date()
        body,meta=statement(d)
        note,nmeta=implementation(d)
        act,lo,hi=adopted(body,note)
        if previous is not None:
            if act!=("hold" if lo==previous else "raise" if lo>previous else "cut"):
                raise ValueError("Action and target change disagree")
        previous=lo
        case=cases.get(d)
        if case and (case["source"]["sha256"]!=meta["sha256"] or case["gold"]!=[act,lo,hi]):
            raise ValueError("Local extraction labels or input changed")
        moves=changes(fx,spy,day.isoformat(),act)
        placebo=changes(fx,spy,(day-timedelta(days=14)).isoformat(),act)
        if not (last_end<min(placebo["fx_start"],placebo["spy_start"]) and
                max(placebo["fx_end"],placebo["spy_end"])<day.isoformat()):
            raise ValueError("Overlapping windows")
        last_end=max(moves["fx_end"],moves["spy_end"])
        events.append(dict(date=day.isoformat(),released_utc=meta["stated_release_utc"],
            received_utc=meta["retrieved_utc"],source=meta["url"],implementation_source=nmeta["url"],
            source_sha256=meta["sha256"],implementation_sha256=nmeta["sha256"],
            action=act,lower_pct=lo,upper_pct=hi,model_match=case["prediction"]==[act,lo,hi] if case else None,
            **moves,placebo_pct=placebo["signed_basket_pct"]))
    sensitivity={str(year):summarize([e for e in events if not e["date"].startswith(str(year))])["mean_pct"]
                 for year in range(2022,2026)}
    return dict(title="What followed Fed rate decisions?",generated_utc=datetime.now(timezone.utc).isoformat(),
            status="Exploratory only",units="Percent change over five observations. Target ranges are annual percentages.",
            limitations=["Small sample across two different rate regimes. No surprise or expectation data.",
              "The first observation after each meeting misses the immediate reaction. FX and SPY have different clocks.",
              "Historical snapshots may be revised. ECB rates are indicative. SPY uses provider-adjusted closes.",
              "No costs, volume, spreads, funding or execution. The signed basket is descriptive.",
              "The earlier placebo uses the later decision sign for comparison only. It cannot be traded."],
            method="After a hike, average the negative EUR/USD and GBP/USD moves and positive USD/JPY move. "
                   "Give this USD measure and the negative SPY move equal weight. Reverse signs for cuts. Skip holds.",
            missing="No missing event windows. Null basket equals a hold. Null extraction means the model was not run.",
            sources=dict(calendar=CALENDAR,ecb=fxmeta["landing_url"],spy=spymeta["source"]),
            snapshots=dict(ecb_received_utc=fxmeta["retrieved_at"],spy_received_utc=spymeta["retrieved_utc"],
                           ecb_sha256=fxmeta["expanded_sha256"],spy_sha256=spymeta["sha256"],hypothesis_sha256=FREEZE),
            model=dict(name=model["model"],matched=sum(e["model_match"] is True for e in events),total=len(cases)),
            summary=summarize(events),by_period={"2022-23":summarize(events[:16]),"2024-25":summarize(events[16:])},
            leave_one_year_out_mean_pct=sensitivity,events=events)


if __name__=="__main__":
    result=build()
    print(result["summary"],result["by_period"],result["leave_one_year_out_mean_pct"])
    (ROOT/"fed_events.json").write_text(json.dumps(result,indent=2,allow_nan=False)+"\n",encoding="utf8")
