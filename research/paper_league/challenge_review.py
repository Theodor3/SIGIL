"""Reproduce edition 1 using private adjusted bars. Emits only derived statistics."""
from argparse import ArgumentParser
from pathlib import Path

import numpy as np

from . import challenge as ch, league, run, score, strategies


def test_windows(rows, instructions, days, opens, names):
    """Resample contiguous 20-session blocks and placebo labels inside sectors."""
    rng = np.random.default_rng(20261228)
    # First open to final open, in five-session steps. Include initial fees.
    marks = np.arange(1, len(days), 5)
    if (len(marks) != 181 or marks[-1] != len(days)-1 or
            list(instructions) != [days[j-1] for j in marks[:-1]]):
        raise ValueError("Unexpected test periods")
    indices = ((rng.integers(0, 180, (5000,45,1)) + np.arange(4)) % 180).reshape(5000,-1)
    future = opens[marks[1:], :-1]/opens[marks[:-1], :-1] - 1
    sectors = strategies._roster()
    counts = {}
    def intervals(key):
        values = np.array(rows["curves"][key])[marks]
        # An opening rebalance belongs to the period beginning at that mark.
        for j, d in enumerate(marks[:-1]):
            values[j] += charges.get((key, days[d]), 0.)
        return values[1:]/values[:-1]-1
    charges = {}
    for t in rows["ledger"]:
        pair = t["strategy"], t["date"]
        charges[pair] = charges.get(pair, 0.) + t["cost"]
    for m in ch.MODELS:
        raw = np.array([[v[m][n] for n in names[:-1]] for v in instructions.values()])
        tilt = raw - 1/36
        active = np.any(abs(tilt)>1e-12, axis=1)
        gap = 10000 * (intervals(m) - intervals("control"))
        boot = np.mean(gap[indices],axis=1)
        # Each permutation holds the same ticker reassignment for all dates.
        # This preserves the sector budgets and each signal's serial dependence.
        gross = 10000 * np.mean((tilt*future).sum(axis=1))
        shuffle = np.tile(np.arange(36), (499,1))
        for sector in sorted(set(sectors.values())):
            cols = np.array([j for j,n in enumerate(names[:-1]) if sectors[n]==sector])
            shuffle[:,cols] = cols[np.argsort(rng.random((499,len(cols))),axis=1)]
        placebo = np.array([10000*np.mean((tilt[:,order]*future).sum(axis=1))
                            for order in shuffle])
        totals = (10000 * tilt * future).sum(axis=0) / len(gap)
        counts[m] = dict(active=int(active.sum()), wins=int((active & (gap>0)).sum()),
                         mean=float(gap.mean()), ci=np.quantile(boot,[.025,.975]).tolist(),
                         gross=float(gross), shuffleWins=int((placebo>=gross-1e-10).sum()),
                         byTicker={n:float(x) for n,x in zip(names,totals)})
    return counts


def history(bars, events, names):
    days = sorted(bars["SPY"])
    opens, closes = ch.prices(names,days,bars)
    start, last = days.index("2023-05-19"), days.index("2026-12-21")
    if last-start != 900:
        raise ValueError("Wrong window length")
    opens = opens[:, :len(names)]
    result = {}
    parts = []
    for begin,end in [(0,901),(0,230),(230,460),(460,690),(690,901)]:
        first, stop = start+begin-1, start+end
        d = days[first:stop]
        p = opens[first:stop]
        targets,_ = ch.schedule(names, days, closes, events, first, stop-2)
        report = league.run(d,names,p,targets,run.INIT,run.BPS)
        if end-begin==901:
            checks = test_windows(report,targets,d,p,names)
            result.update(rows=ch.standings(report), tests=checks,
                          dates=d[1::5], curves={k:v[1::5] for k,v in report["curves"].items()})
            stresses = {}
            for bps in (0,25):
                stresses[str(bps)] = ch.standings(league.run(d,names,p,targets,run.INIT,bps))
            # Sit in cash an extra session. Same final open and same forecasts.
            delayed = {days[days.index(k)+1]:v for k,v in targets.items()}
            stresses["late"] = ch.standings(league.run(d[1:],names,p[1:],delayed,run.INIT,run.BPS))
            result["stress"] = stresses
        else:
            parts.append(dict(first=d[1], last=d[-1], rows=ch.standings(report)))
    return dict(result, periods=parts, panelDigest=run.digest(bars))


def make(bars, seal=False):
    base = run.read(score.ROUND)
    events = run.read(ch.EVENTS)
    start = {n:{d:bars[n][d] for d in base["warmup"]} for n in base["names"]+ch.PROXIES}
    if seal:
        run.write(ch.PLAN,ch.seal(base,start,events))
    plan = run.read(ch.PLAN)
    ch.validate(plan,base,events)
    if run.digest(start)!=plan["dataDigest"]:
        raise ValueError("Revised initial inputs")
    def tidy(x):
        if isinstance(x,dict):
            return {k:tidy(v) for k,v in x.items()}
        if isinstance(x,list):
            return [tidy(v) for v in x]
        return round(x,8) if isinstance(x,float) else x
    return dict(digest=plan["digest"], lockedUtc=plan["lockedUtc"], names=plan["names"][:-1],
                first=dict(close=base["asof"], opened=None, models=plan["initial"]),
                history=tidy(history(bars,events,plan["names"])))


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--seal",action="store_true")
    parser.add_argument("output",type=Path)
    parser.add_argument("groups",nargs="+",type=Path)
    args = parser.parse_args()
    panel = {}
    for path in args.groups:
        group = run.read(path)
        if panel.keys() & group.keys():
            raise ValueError("Duplicated tickers")
        panel.update(group)
    run.write(args.output,make(panel,seal=args.seal))
