"""Offline replication. Load private adjusted panels. Export only derived results."""
from pathlib import Path
from argparse import ArgumentParser
from datetime import datetime, timezone
import numpy as np

from . import challenge as ch, earnings, league, run, interaction as ix, interaction_live as live


def proposals(days,names,bars,events,first,last):
    instructions = {}
    for i in range(first,last,5):
        dates=days[i-126:i+1]
        scores=earnings.signal(dates,names[:-1],None,{"earnings":events})
        m=ix.classify(dates,*[[bars[n][d][1] for d in dates] for n in ("USO","SPY")],events,scores)
        rolling=live.rolling(dates,bars,scores)
        mirror=dict(scores)
        for n,mark in m.items():
            if not mark["agree"]:
                mirror[n] *= -1
        cases={"earnings":scores, "control":{}, "confirmed":ix.filter_scores(scores,m),
               "rolling":rolling["scores"], "mirror":mirror,
               "noEnergy":{n:v for n,v in scores.items() if n not in ix.ENERGY}}
        instructions[days[i]]={k:ch.weights(names[:-1],v) for k,v in cases.items()}
        if i==first:
            instructions[days[i]]["spy"]={"SPY":1.}
    return instructions


def summarize(result,decisions,k):
    # Mark pre-cost NAV at each interval boundary so each rebalance is charged once.
    d=result["dates"]
    def ret(key):
        prices=np.array(result["curves"][key])[1::5]
        charges={day:0. for day in d[1::5]}
        for row in result["ledger"]:
            if row["strategy"]==key:
                charges[row["date"]]+=row["cost"]
        pre=prices+np.array(list(charges.values()))
        return pre[1:]/pre[:-1]-1
    diff=10000*(ret(k)-ret("earnings"))
    active=np.array([v[k]!=v["earnings"] for v in decisions.values()])
    rng=np.random.default_rng(20261228)
    block=((rng.integers(0,180,(5000,45,1))+np.arange(4))%180).reshape(5000,-1)
    return dict(mean=float(diff.mean()), changed=int(active.sum()),
                wins=int((active & (diff>0)).sum()),
                ci=np.quantile(diff[block].mean(axis=1),[.025,.975]).tolist())


def replay(bars, reference, names):
    if run.digest(bars)!=reference["history"]["panelDigest"]:
        raise ValueError("Different historical panel")
    days=sorted(bars["SPY"])
    op,_=ch.prices(names,days,bars)
    base=days.index("2023-05-19")
    events=run.read(ch.EVENTS)
    tests={}
    periods=[]
    for a,b in [(0,901),(0,230),(230,460),(460,690),(690,901)]:
        start,end=base+a-1,base+b
        d=days[start:end]
        decisions=proposals(days,names,bars,events,start,end-2)
        p=op[start:end,:37]
        out=league.run(d,names,p,decisions)
        rows=ch.standings(out)
        if b-a<901:
            periods.append({key:r["returnPct"] for key,r in rows.items()})
            continue
        if d[1::5]!=reference["history"]["dates"]:
            raise ValueError("Mismatched schedule")
        for k in ["earnings","control","spy"]:
            np.testing.assert_allclose(out["curves"][k][1::5],reference["history"]["curves"][k],atol=1e-7,rtol=0)
        tests["rows"]=rows
        tests["curves"]={k:out["curves"][k][1::5] for k in ("confirmed","rolling")}
        tests["stats"]={k:summarize(out,decisions,k) for k in ("confirmed","rolling")}
        tests["stress"]={str(bps):ch.standings(league.run(d,names,p,decisions,run.INIT,bps)) for bps in (0,25)}
        delayed={d[d.index(k)+1]:v for k,v in decisions.items()}
        tests["stress"]["late"]=ch.standings(league.run(d[1:],names,p[1:],delayed))
    return dict(tests,periods=periods)


def early(folder,names,events):
    bars={}
    for n in names+ch.PROXIES:
        x=run.read(folder/(n+".json"))["chart"]["result"][0]
        if x["meta"]["symbol"]!=n or x["meta"]["currency"]!="USD" or x["meta"]["dataGranularity"]!="1d":
            raise ValueError("Wrong instrument or currency")
        ind=x["indicators"]
        q=ind["quote"][0]
        series=bars[n]={}
        for t,o,c,a in zip(x["timestamp"],q["open"],q["close"],ind["adjclose"][0]["adjclose"],strict=True):
            day=datetime.fromtimestamp(t,timezone.utc).date().isoformat()
            if not "2013-01-02"<=day<"2023-05-19":
                continue
            if day in series or not o or not c or not a or min(o,c,a)<=0:
                raise ValueError(f"Bad historical bar in {n} on {day}")
            series[day]=[o*a/c,a]
    days=sorted(bars["SPY"])
    op,_=ch.prices(names,days,bars)
    # No unobserved non-energy earnings data are needed: exactly cancel common
    # raw signals before recomputing the gross difference in portfolio weights.
    diff={k:[] for k in ("confirmed","rolling")}
    for i in range(126,len(days)-6,5):
        dates=days[i-126:i+1]
        s=earnings.signal(dates,ix.ENERGY,None,{"earnings":events})
        m=ix.classify(dates,*[[bars[n][d][1] for d in dates] for n in ("USO","SPY")],events,s)
        for k,alt in [("confirmed",ix.filter_scores(s,m)),("rolling",live.rolling(dates,bars,s)["scores"])]:
            delta=np.array([alt.get(n,0)-s.get(n,0) for n in names[:-1]])
            perf=op[i+6,:36]/op[i+1,:36]-1
            diff[k].append(float((delta-delta.mean())@perf*10000/72))
    return dict(first=days[127],last=days[i+6],windows=len(diff["confirmed"]),
                digest=run.digest(bars),means={k:float(np.mean(v)) for k,v in diff.items()})


def make(folder):
    public=ch.PLAN.parents[1]/"web/src/components/PaperLeague"
    ref=run.read(public/"directional.json")
    spec=run.read(ch.PLAN)
    plan,lock=run.read(ix.LOCK),run.read(live.LOCK)
    ix.verify(plan,spec)
    live.verify(lock,plan,spec)
    bars={n:b for path in folder.glob("iex-group-*.json") for n,b in run.read(path).items()}
    events=run.read(ch.PLAN.with_name("interaction_eps.json"))
    earlier=early(folder/"ix-charts",spec["names"],events)
    tests=replay(bars,ref,spec["names"])
    return dict(confirmation=plan["digest"],rollingLock=lock["digest"],
                locked=lock["lockedUtc"],first=dict(confirmed=plan["initial"],rolling=lock["initial"]),
                earlier=earlier,**tests)


if __name__=="__main__":
    parser=ArgumentParser()
    parser.add_argument("input",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    run.write(args.output,make(args.input))
