"""Market context and energy reversals. Offline only, see regimes.md."""
import argparse
from bisect import bisect_right
from collections import defaultdict
from math import isclose, sqrt
from pathlib import Path
from statistics import fmean

import numpy as np

from . import drift_study as drift, market_conviction, regime_replay, reversal_replay as rr, run

AXES = regime_replay.AXES
SEED = 20261228
LOOKBACK = 252


def context(bars, days, cutoff):
    """One common close. Require all 252 returns, never fill missing days."""
    end = bisect_right(days, cutoff)
    if end < LOOKBACK + 1:
        raise ValueError("Insufficient market history")
    window = days[end-LOOKBACK-1:end]
    marks = np.array([[bars[n][d][1] for d in window] for n in (*drift.NAMES, "USO", "SPY")])
    if (marks.dtype.kind not in "fiu" or not np.isfinite(marks).all()
            or (marks <= 0).any() or any(a >= b for a,b in zip(window, window[1:]))):
        raise ValueError("Invalid adjusted closes")
    daily = marks[:, 1:]/marks[:, :-1]-1
    spy = daily[-1]
    near, long = (float(np.std(x, ddof=1)*sqrt(252)*100) for x in (spy[-21:], spy))
    stocks = daily[:5, -63:]
    if long <= 1.e-10 or (stocks.std(axis=1) <= 1.e-12).any():
        raise ValueError("Undefined volatility ratio or correlation")
    quarterly = marks[:, -1]/marks[:, -64]-1
    corr = np.corrcoef(stocks)[np.triu_indices(5, k=1)]
    values = dict(vol=100*near/long, oil=float(100*(quarterly[-2]-quarterly[-1])),
                  trend=float(100*(marks[-1,-1]/marks[-1,-200:].mean()-1)),
                  corr=float(100*corr.mean()))
    states = dict(vol=values["vol"] > 100, oil=values["oil"] > 0,
                  trend=values["trend"] > 0, corr=values["corr"] >= 60)
    return dict(through=window[-1], values=values, states=states, vol21=near, vol252=long)


def contrast(waves, axis):
    """Two consecutive observed quarters per block, both states in each draw."""
    y = np.array([w["mean"] for w in waves])
    x = np.array([w["values"][axis] for w in waves])
    high = np.array([w["states"][axis] for w in waves], dtype=bool)

    def group(mask):
        return dict(n=int(mask.sum()), mean=float(y[mask].mean()) if mask.any() else None)

    def gap(mask, values):
        if not mask.any() or mask.all():
            return None
        return float(values[mask].mean()-values[~mask].mean())

    observed = gap(high,y)
    n = len(waves)
    out = dict(high=group(high), low=group(~high), gap=observed, ci=[None,None],
               omit=[None,None], shiftP=None, without2020Q3=None, correlation=None)
    if n > 2 and x.std() > 0 and y.std() > 0:
        out["correlation"] = float(np.corrcoef(x,y)[0,1])
    if observed is None:
        return out
    keep = np.array([w["quarter"]!="2020Q3" for w in waves])
    out["without2020Q3"] = gap(high[keep],y[keep])
    omissions = [gap(np.delete(high,i), np.delete(y,i)) for i in range(n)]
    if None not in omissions:
        out["omit"] = [min(omissions),max(omissions)]
    if min(out["high"]["n"], out["low"]["n"]) < 5:
        return out
    shifts = [gap(np.roll(high,i), y) for i in range(n)]
    out["shiftP"] = sum(abs(g) >= abs(observed)-1.e-12 for g in shifts)/n
    rng = np.random.default_rng(SEED)
    start = rng.integers(0,n,(5000,(n+1)//2,1))
    draw = ((start + np.arange(2)) % n).reshape(5000,-1)[:,:n]
    flag, outcomes = high[draw], y[draw]
    ok = flag.any(axis=1) & ~flag.all(axis=1)
    if ok.sum() >= 4750:
        def avg(mask):
            return (mask[ok]*outcomes[ok]).sum(axis=1)/mask[ok].sum(axis=1)
        out["ci"] = np.quantile(avg(flag)-avg(~flag), [.025,.975]).tolist()
    return out


def mix(a, b, axis):
    """Reweight to identical state frequencies without using those weights to trade."""
    prior, later = a["axes"][axis], b["axes"][axis]
    groups = [g[label] for g in (prior,later) for label in ("high","low")]
    share = (prior["high"]["n"]+later["high"]["n"])/sum(g["n"] for g in groups)
    def standardized(group):
        return group["high"]["mean"]*share + group["low"]["mean"]*(1-share)
    adjusted = None
    if all(g["n"] >= 5 for g in groups):
        adjusted = standardized(later)-standardized(prior)
    return dict(raw=b["mean"]-a["mean"], adjusted=adjusted, highShare=share)


def sample(bars, packet, bounds, contexts, roster, reference):
    days = drift._validate(bars)
    start, stop = [days.index(d)-1 for d in bounds]
    rows = rr.signals(bars, days, packet, start, stop)
    target = {(e["ticker"],e["period"]):e for e in roster}
    if len(target)!=len(roster) or len(rows)!=len(target):
        raise ValueError("Mismatched event roster")
    grouped = defaultdict(list)
    for r in rows:
        start = r.decision+1
        end = start + rr.WINDOW
        event = target.pop((r.ticker, r.quarter))
        ctx = contexts[r.quarter]
        if not (ctx["through"] <= r.quarter < event["candidate"] <= event["filed"]
                < days[r.decision] and days[start] == event["entry"] and days[end] == event["exit"]
                and end <= stop+1 and r.prior):
            raise ValueError("Unexpected event clock or neutral trend")
        returns = {n:bars[n][days[end]][0]/bars[n][days[start]][0]-1 for n in drift.NAMES}
        peers = fmean(value for name,value in returns.items() if name!=r.ticker)
        grouped[r.quarter].append(-100*r.prior*(returns[r.ticker]-peers))
    waves = [dict(quarter=q[:4]+"Q"+str(int(q[5:7])//3), end=q, n=len(values),
                  mean=fmean(values), **contexts[q]) for q,values in sorted(grouped.items())]
    replay = regime_replay.replay(bars,packet,bounds,{d:s["states"] for d,s in contexts.items()})
    if target or replay["reports"]!=len(rows) or replay["waves"]!=len(waves):
        raise ValueError("Incomplete replay coverage")
    for k,book in (("always","reversal"),("equal","equal")):
        if not isclose(replay["base"][k]["equity"], reference["rows"][book]["equity"],
                       abs_tol=1.e-7, rel_tol=0):
            raise ValueError("Baseline failed to reproduce")
    return dict(reports=len(rows), mean=fmean(w["mean"] for w in waves), waves=waves,
                axes={k:contrast(waves,k) for k in AXES}, replay=replay)


def trail(bars, days, count=126):
    """Most recent one-sided price observations, with no earnings labels."""
    if count <= 0 or len(days) < count + market_conviction.WINDOW + market_conviction.HISTORY:
        raise ValueError("Short conviction history")
    def point(ticker, index):
        row = market_conviction.features(bars, days, ticker, index)
        return [round(row["movePp"],6), round(row["size"],6), row["aligned"], int(row["strong"])]
    return dict(dates=days[-count:], stocks={
        ticker:[point(ticker,i) for i in range(len(days)-count, len(days))]
        for ticker in drift.NAMES})


def build(yahoo, iex, roster, reference, packet):
    if (run.digest(packet) != roster["filingDigest"] or
            run.digest(yahoo) != reference["yahooDigest"] or
            run.digest(iex) != reference["iexDigest"]):
        raise ValueError("Use the original calendar and prices")
    days = drift._validate(yahoo)
    if days[-1] != packet["asof"] or drift._validate(iex)!=[d for d in days if d>=drift.IEX_START]:
        raise ValueError("Mismatched as-of dates or calendars")
    earlier, recent = (roster[k]["events"] for k in ("earlier","iex"))
    if max(e["exit"] for e in earlier) >= min(e["entry"] for e in recent):
        raise ValueError("Overlapping price windows")
    quarters = sorted({e["period"] for e in earlier+recent})
    contexts = {d:context(yahoo,days,d) for d in quarters}
    a = sample(yahoo,packet,rr.EARLIER,contexts,earlier,reference["earlier"])
    b = sample(yahoo,packet,rr.RECENT,contexts,recent,reference["yahooRecent"])
    c = sample(iex,packet,rr.RECENT,contexts,recent,reference["iex"])
    return dict(version="energy-regimes-1", earlier=a, recent=b, iex=c,
                mix={k:mix(a,b,k) for k in AXES}, latest=context(yahoo,days,days[-1]),
                trail=trail(yahoo,days),
                inputs=dict(roster=run.digest(roster), reference=run.digest(reference)))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder",type=Path)
    p.add_argument("output",type=Path)
    args = p.parse_args()
    inputs = [run.read(args.folder/n) for n in ("ix-long.json","ix-panel.json",
                                                "anticipation.json","energyReplay.json")]
    run.write(args.output,build(*inputs,run.read(drift.EPS)))
