"""Offline fiscal-quarter drivers. No ticker returns, account, or model endpoint.

python -m research.paper_league.driver_study SOURCES IEX_PANEL NEW_OUTPUT
SOURCES contains FRED/EIA wti.csv and henry.csv plus Yahoo SPY spy.json.
The fund sensitivity has separate IEX-only dates, standardization and fit.
"""
import argparse
import csv
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timezone
from hashlib import sha256
import json
from math import isfinite, log
from pathlib import Path
from statistics import fmean

import numpy as np

from .earnings import unexpected

FIRMS = ("COP", "CVX", "OXY", "XOM", "SLB")
BASIS = {"mean": (), "market": (0,), "oil": (0,1), "gas": (0,2), "both": (0,1,2)}
FILES = Path(__file__).resolve().parents[2] / "api" / "interaction_eps.json"
MIN_QUARTERS = 8
REQUIRED_DAYS = 55
LAST = "2026-09-30"


@dataclass(frozen=True)
class Quarter:
    end: str
    available: str
    x: tuple  # Year-over-year change in the log of the quarter's arithmetic mean
    y: tuple  # In FIRMS order. One observation per firm for a shared quarter.


def load_spot(source):
    """Current vintage observations have measurement dates, not receipt times."""
    prices = {}
    for key, code in (("wti", "DCOILWTICO"), ("henry", "DHHNGSP")):
        values = {}
        with (source/(key+".csv")).open(encoding="utf8", newline="") as stream:
            rows = csv.reader(stream)
            if next(rows) != ["observation_date", code]:
                raise ValueError("Unexpected FRED series")
            for day, value in rows:
                if value in ("","."):
                    continue
                if day in values:
                    raise ValueError("Repeated daily observation")
                values[day] = float(value)
        prices[key] = values
    data = json.loads((source/"spy.json").read_bytes())["chart"]["result"][0]
    if any(data["meta"][k]!=v for k,v in {
            "symbol":"SPY","currency":"USD","dataGranularity":"1d",
            "exchangeTimezoneName":"America/New_York"}.items()):
        raise ValueError("Unexpected comparison fund")
    # US regular session opens on the same UTC date in both time zones.
    dates = [datetime.fromtimestamp(t, timezone.utc).date().isoformat() for t in data["timestamp"]]
    if dates != sorted(set(dates)):
        raise ValueError("Reordered or repeated market dates")
    prices["market"] = dict(zip(dates,data["indicators"]["adjclose"][0]["adjclose"],strict=True))
    return prices


def load_funds(path):
    bars = json.loads(path.read_bytes())
    days = set(bars["SPY"])
    if any(set(bars[k])!=days for k in ("USO","UNG")):
        raise ValueError("Fund dates must align with SPY")
    return {k:{day:close for day,(_, close) in bars[ticker].items()}
            for k, ticker in zip(("market","wti","henry"), ("SPY","USO","UNG"))}


def means(values, allow_negative=False):
    groups = defaultdict(list)
    for iso, value in values.items():
        d = date.fromisoformat(iso)
        if iso != d.isoformat() or type(value) not in (int,float) or not isfinite(value):
            raise ValueError("Invalid daily mark")
        if value <= 0 and not allow_negative:
            raise ValueError("Nonpositive price")
        if "2009-01-01" <= iso <= LAST:
            groups[(d.year,(d.month-1)//3+1)].append(value)
    # Oil traded below zero in April 2020. Average before taking logs.
    return {k:fmean(v) for k,v in groups.items() if len(v)>=REQUIRED_DAYS and fmean(v)>0}


def scores(records, cutoff):
    available = {}
    for n in FIRMS:
        seen = []
        for row in records[n]:
            filed, end, _, ratio = row[:4]
            if (filed <= end or not 1 <= (date.fromisoformat(filed)-date.fromisoformat(end)).days <= 90
                    or (seen and (end<=seen[-1][1] or filed<=seen[-1][0]))):
                raise ValueError("Invalid or duplicated report timing")
            if filed>cutoff:
                continue
            if end[5:] not in ("03-31","06-30","09-30"):
                raise ValueError("Expected a calendar quarterly report")
            if len(seen)>=8:
                if seen[-1][0]>=end:
                    raise ValueError("Prior report not known at quarter end")
                available[n,end] = (filed, unexpected([x[3] for x in seen[-8:]], ratio))
            seen.append(row)
    return available


def observations(events, prices, spot=True):
    labels = scores(events["rows"], events["asof"])
    levels = [means(prices[k], k=="wti" and spot) for k in ("market","wti","henry")]
    out = []
    for end in sorted({d for _,d in labels if "2012-01-01"<=d<=LAST}):
        if not all((n,end) in labels for n in FIRMS):
            continue
        y,q = int(end[:4]), int(end[5:7])//3
        if not all((y,q) in series and (y-1,q) in series for series in levels):
            continue
        x = tuple(log(series[y,q]/series[y-1,q]) for series in levels)
        known = max(labels[n,end][0] for n in FIRMS)
        out.append(Quarter(end, known, x, tuple(labels[n,end][1] for n in FIRMS)))
    return out


def predict(x, y, current):
    """One pooled intercept and one quarter's ridge penalty. No tuning."""
    if len(x)<MIN_QUARTERS:
        raise ValueError("Insufficient prior quarters")
    center = y.mean()
    if not x.shape[1]:
        return float(center)
    scale = np.maximum(x.std(axis=0), 1.e-8)
    z = (x-x.mean(axis=0))/scale
    coef = np.linalg.solve(z.T @ z + np.eye(x.shape[1]), z.T @ (y-center))
    return float(np.clip(center + ((current-x.mean(axis=0))/scale) @ coef, -1, 1))


def roll(rows, train=FIRMS, evaluate=FIRMS):
    if [r.end for r in rows]!=sorted(set(r.end for r in rows)):
        raise ValueError("Quarter order or duplication")
    output = []
    for i, current in enumerate(rows):
        prior = [r for r in rows[:i] if r.available < current.end]
        if len(prior)<MIN_QUARTERS:
            continue
        x = np.array([r.x for r in prior])
        y = np.array([r.y for r in prior])[:,[FIRMS.index(n) for n in train]].mean(axis=1)
        obs = np.array([current.y[FIRMS.index(n)] for n in evaluate])
        pred = {k:predict(x[:,cols], y, np.array(current.x)[list(cols)]) for k,cols in BASIS.items()}
        loss = {k:float(abs(obs-p).mean()) for k,p in pred.items()}
        hits = {k:int(((obs*p)>0).sum()) for k,p in pred.items()}
        output.append((current.end, loss, hits, int((obs!=0).sum()), pred))
    if not output:
        raise ValueError("No test quarters")
    return output


def advantage(output):
    return fmean(loss["market"]-loss["both"] for _,loss,*_ in output)


def year_check(output):
    """Preserve company and calendar-year clusters in paired loss differences."""
    years = sorted({end[:4] for end,*_ in output})
    if len(years)<2:
        return None
    groups = [[loss["market"]-loss["both"] for end,loss,*_ in output if end[:4]==year] for year in years]
    masses = np.array([len(g) for g in groups])
    totals = np.array([sum(g) for g in groups])
    indices = np.random.default_rng(20261228).integers(0,len(years),size=(5000,len(years)))
    means = totals[indices].sum(axis=1)/masses[indices].sum(axis=1)
    return np.quantile(means,[.025,.975]).tolist()


def summary(rows):
    out = roll(rows)
    m = len(out)
    error = {k+"Mae":fmean(loss[k] for _,loss,*_ in out) for k in BASIS}
    denom = sum(case[3] for case in out)
    def hit(k):
        return 100*sum(case[2][k] for case in out)/denom if denom else None
    deletion = {}
    held = {}
    for name in FIRMS:
        remaining = tuple(n for n in FIRMS if n!=name)
        deletion[name] = advantage(roll(rows, remaining, remaining))
        held[name] = advantage(roll(rows, remaining, (name,)))
    return dict(quarters=m, observations=m*len(FIRMS), first=out[0][0], last=out[-1][0],
                trainingStart=rows[0].end, years=len(set(o[0][:4] for o in out)), **error,
                improvement=advantage(out), ci=year_check(out), signPct=hit("both"),
                baselineSignPct=hit("market"), nonzero=denom, producerImprovement=deletion["SLB"],
                serviceImprovement=advantage(roll(rows,("SLB",),("SLB",))),
                leaveOneRange=[min(deletion.values()),max(deletion.values())],
                leaveOne=deletion, transfer=held,
                periods={e:loss["market"]-loss["both"] for e,loss,*_ in out})


def sensitivity(rows):
    """Exploratory attribution after the main comparison. No refitting choices."""
    output = roll(rows)
    leverage = {}
    direction = {"higher": [], "lower": [], "flat": []}
    for i,current in enumerate(rows):
        prior = [r for r in rows[:i] if r.available<current.end]
        if len(prior)<MIN_QUARTERS:
            continue
        direction["higher" if current.x[1]>0 else "lower" if current.x[1]<0 else "flat"].append(current.y)
        x = np.array([r.x for r in prior])
        scale = np.maximum(x.std(axis=0),1.e-8)
        z = (x-x.mean(axis=0))/scale
        new = (np.asarray(current.x)-x.mean(axis=0))/scale
        leverage[current.end] = float(new @ np.linalg.solve(z.T @ z + np.eye(3), new))
    retained = [r for r in output if leverage[r[0]]<=1.]
    no_crisis = [r for r in rows if not "2020"<=r.end<"2023"]
    years = sorted({r.end[:4] for r in rows})
    deleted = [advantage(roll([r for r in rows if not r.end.startswith(y)])) for y in years]
    losses = {k:fmean(o[1][k] for o in output) for k in BASIS}
    credit = {k:.5*(losses["market"]-losses[k]+losses[other]-losses["both"])
              for k,other in (("oil","gas"),("gas","oil"))}
    return dict(oilDirection={k:dict(quarters=len(v), reports=len(v)*len(FIRMS),
                                    positive=int((np.asarray(v)>0).sum()))
                              for k,v in direction.items()},
                hits={k:sum(r[2][k] for r in output) for k in BASIS}, credit=credit,
                wins=sum(r[1]["both"]<r[1]["market"] for r in output),
                highLeverage={k:v for k,v in leverage.items() if v>1},
                normalGain=advantage(retained), omitCrisisGain=advantage(roll(no_crisis)),
                leaveYearRange=[min(deleted),max(deleted)])


def report(events, spot, funds):
    main = observations(events,spot)
    secondary = observations(events,funds,spot=False)
    same = [q for q in main if q.end in {r.end for r in secondary}]
    return {"spot":summary(main),"funds":summary(secondary),"spotMatched":summary(same),
            "posthoc":sensitivity(main)}


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path)
    parser.add_argument("panel",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    result=report(json.loads(FILES.read_bytes()), load_spot(args.source), load_funds(args.panel))
    result["receipts"]={p.name:sha256(p.read_bytes()).hexdigest() for p in
          [args.source/name for name in ("wti.csv","henry.csv","spy.json")] + [FILES,args.panel]}
    with args.output.open("x",encoding="utf8") as stream:
        json.dump(result,stream,allow_nan=False,indent=2)
