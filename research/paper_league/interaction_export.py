"""Summarize public event responses, never export prices or provider credentials."""
from datetime import datetime
from pathlib import Path
import argparse

from . import run, earnings, challenge


def summarize(data, packet):
    lookup = {}
    for n, rows in packet["rows"].items():
        for i,(filed,end,acc,ratio) in enumerate(rows):
            same = None
            if i>=8 and i+1<len(rows) and 89 <= (
              datetime.fromisoformat(rows[i+1][1])-datetime.fromisoformat(end)).days <= 93:
                a=earnings.unexpected([r[3] for r in rows[i-8:i]],ratio)
                b=earnings.unexpected([r[3] for r in rows[i-7:i+1]],rows[i+1][3])
                same = (a*b>0) if a*b else None
            timing = packet["timing"][acc]
            candidate = (datetime.fromisoformat(timing[-1]).astimezone(run.ET).date().isoformat()
                         if timing[1]==1 and timing[-1] else None)
            lookup[n,filed]=(same,candidate,acc)
    events=[]
    for r in data["events"]:
        same,earlier,acc=lookup[r["ticker"],r["filed"]]
        events.append(dict(ticker=r["ticker"], filed=r["filed"],quarter=r["wave"],
                           candidate=earlier,entry=r["entry"], oil=r["oilPp"],score=r["score"],
                           aligned=r["aligned"], spy=list_for(r["spy"]), peers=list_for(r["peers"]),
                           exit=list_for(r["exit"]), repeat=same, accession=acc))
    return events


def list_for(series):
    return [series[k] for k in ("5","21","63")]


def build(folder):
    packet=run.read(challenge.PLAN.with_name("interaction_eps.json"))
    reads = lambda filename:run.read(folder/filename)
    drivers=reads("ix-drivers/detailed.json")
    timing=reads("ix-drift/timing-panel-1.json")
    iex=reads("ix-drift/drift.json")
    extra=reads("ix-drift/long.json")
    def driver(row):
        return {k:row[k] for k in ("observations","quarters","marketMae","oilMae","bothMae",
                                  "signPct","baselineSignPct","ci","improvement")}
    out=dict(recent=summarize(iex,packet), extended=summarize(extra,packet),
             oil=drivers["posthoc"]["oilDirection"], forecast=driver(drivers["spot"]),
             fundamentals=reads("ix-filings/summary.json"), sensitivity=driver(drivers["funds"]),
             cutoff=timing["summary"]["21"], matched=timing["eligible"],
             uncertainty=[iex["summary"][h]["difference"]["ci"] for h in ("5","21","63")],
             longCI=[extra["summary"][h]["difference"]["ci"] for h in ("5","21","63")])
    return out


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("folder",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    run.write(args.output,build(args.folder))
