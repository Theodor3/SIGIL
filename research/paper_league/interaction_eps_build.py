"""Offline energy filing archive and subsequent-quarter classification.

See interaction_eps.md for inputs and the documented original-filing checks.
No broker or application imports. No network calls.
"""
import argparse
from bisect import bisect_left
from collections import Counter
from datetime import date, datetime
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
import re
from statistics import median
from zoneinfo import ZoneInfo

from . import earnings
from .earnings_build import CIKS, SWITCH, TAG

SYMBOLS = ("COP", "CVX", "OXY", "SLB", "XOM")
ASOF = "2026-12-24"
ET = ZoneInfo("America/New_York")
COP_ORIGINAL = "0001193125-18-232659"
XOM_COVER = "0000034088-12-000050"


def _load(path, hashes):
    raw = path.read_bytes()
    hashes[path.name] = sha256(raw).hexdigest()
    return json.loads(raw)


def _submissions(folder, cik, hashes):
    name = f"CIK{cik:010d}"
    data = _load(folder/(name+".json"), hashes)
    if int(data["cik"]) != cik:
        raise ValueError("Unexpected SEC submissions issuer")
    chunks = [data["filings"]["recent"]]
    for ref in data["filings"]["files"]:
        if ref["filingTo"] < "2009-04-01":
            continue
        if not re.fullmatch(name+r"-submissions-\d+\.json", ref["name"]):
            raise ValueError("Unexpected SEC history filename")
        chunks.append(_load(folder/ref["name"], hashes))
    fields = ("accessionNumber","form","filingDate","reportDate","acceptanceDateTime","items")
    entries = {}
    for chunk in chunks:
        for values in zip(*(chunk[k] for k in fields), strict=True):
            record = dict(zip(fields,values))
            if record["form"] not in ("10-Q","8-K") or not "2009-04-01" <= record["filingDate"] <= ASOF:
                continue
            stamp = datetime.fromisoformat(record["acceptanceDateTime"])
            if stamp.tzinfo is None or not record["acceptanceDateTime"].endswith("Z"):
                raise ValueError("SEC acceptance must be UTC")
            day = date.fromisoformat(record["filingDate"])
            # Some late submissions receive the next official filing date.
            if not 0 <= (day-stamp.astimezone(ET).date()).days <= 4:
                raise ValueError("Acceptance date inconsistent with filing date")
            if entries.setdefault(values[0], record) != record:
                raise ValueError("Conflicting submission")
    return list(entries.values())


def _pair(acc, period, filed, facts):
    """Use only a single accession's exact three-month EPS and comparative."""
    starts = {"03-31":"01-01", "06-30":"04-01", "09-30":"07-01"}
    suffix = period[5:]
    start = starts[suffix]
    values = []
    for year in (int(period[:4]),int(period[:4])-1):
        hits = [r["val"] for r in facts if r["accn"] == acc and r["filed"] == filed and
                r["form"] == "10-Q" and r["start"] == f"{year}-{start}" and
                r["end"] == f"{year}-{suffix}"]
        # COP's original HTML shows 1.39 and (2.78). The feed has the current
        # value only under a 10-Q/A tagged as a 10-Q. Never use that accession.
        if acc == COP_ORIGINAL and period=="2018-06-30" and filed=="2018-07-31":
            original = 1.39 if year == 2018 else -2.78
            if hits and hits != [original]:
                raise ValueError("COP original disagrees with verified table")
            hits = [original]
        if len(hits) != 1 or type(hits[0]) not in (int,float) or not isfinite(hits[0]):
            raise ValueError("Missing or ambiguous GAAP EPS pair "+acc)
        values.append(hits[0])
    a,b = values
    if not abs(a)+abs(b):
        raise ValueError("Unscorable pair "+acc)
    return round((a-b)/(abs(a)+abs(b)),8)


def _timing(q, end, submissions):
    accepted = q["acceptanceDateTime"]
    candidates = [r for r in submissions if r["form"]=="8-K" and
                  "2.02" in r["items"].split(",") and
                  end < r["filingDate"] <= q["filingDate"] and
                  r["acceptanceDateTime"] < accepted]
    candidate = candidates[0] if len(candidates)==1 else {}
    return [accepted,len(candidates),candidate.get("accessionNumber"),
            candidate.get("acceptanceDateTime")]


def build(directory, submissions, frozen):
    data = {"version":earnings.VERSION,"asof":ASOF,"rows":{k:[] for k in SYMBOLS},
            "timing":{},"sourceSha256":{}}
    hashes = data["sourceSha256"]
    for code in (*SYMBOLS[:-1],"XOM-PREV","XOM"):
        cik = CIKS[code]
        name = code.split("-")[0]
        source = _load(directory/(code+".json"), hashes)
        if int(source["cik"])!=cik or source["tag"]!=TAG or source["taxonomy"]!="us-gaap":
            raise ValueError("Unexpected company concept")
        facts = source["units"]["USD/shares"]
        meta = _submissions(submissions,cik,hashes)
        for q in sorted(meta,key=lambda r:r["acceptanceDateTime"]):
            filed, end, acc = q["filingDate"],q["reportDate"],q["accessionNumber"]
            if q["form"]!="10-Q" or (name=="XOM" and (code=="XOM")!=(filed>=SWITCH)):
                continue
            if acc==XOM_COVER and end=="2012-11-06":
                end="2012-09-30"  # Verified against original 10-Q cover and XBRL periods.
            if end < ("2009-03-31" if name=="CVX" else "2009-06-30"):
                continue
            if not 1 <= (date.fromisoformat(filed)-date.fromisoformat(end)).days <= 90:
                raise ValueError("Unexpected period "+acc)
            ratio=_pair(acc,end,filed,facts)
            data["rows"][name].append([filed,end,acc,ratio])
            data["timing"][acc]=_timing(q,end,meta)
    expected=[f"{year}-{end}" for year in range(2009,2027) for end in ("03-31","06-30","09-30")]
    for name, rows in data["rows"].items():
        if [r[1] for r in rows]!=expected[int(name!="CVX"):] or any(
                a[0]>=b[0] for a,b in zip(rows,rows[1:])):
            raise ValueError("Incomplete or out-of-order 10-Q archive")
        if [r for r in rows if r[0]>="2019-01-01"]!=frozen["rows"][name]:
            raise ValueError("Incompatible with the frozen earnings baseline")
    return data


def transitions(rows):
    """Post-event labels only. Require Q1 to Q2 or Q2 to Q3 in one year."""
    def score(i):
        return earnings.unexpected([r[3] for r in rows[i-8:i]], rows[i][3])
    for i in range(8,len(rows)-1):
        curr,nxt = rows[i],rows[i+1]
        if curr[1][:4]!=nxt[1][:4] or (curr[1][5:],nxt[1][5:]) not in (
                ("03-31","06-30"), ("06-30","09-30")):
            continue
        if curr[0]>=nxt[0]:
            raise ValueError("Subsequent filing must come later")
        yield curr,nxt,score(i),score(i+1)


def regime(packet,bars, *, prior_candidate=False):
    """Report diagnostic counts. Never used to choose weights."""
    days=sorted(bars["SPY"])
    if set(days)!=set(bars["USO"]):
        raise ValueError("Inconsistent proxy dates")
    if any((a,b)!=("2012-10-26","2012-10-31") and  # Hurricane Sandy closures
           not 1<=(date.fromisoformat(b)-date.fromisoformat(a)).days<=4
           for a,b in zip(days,days[1:])):
        raise ValueError("Check the session calendar")
    result = Counter()
    for name,rows in packet["rows"].items():
        for a,b,s,t in transitions(rows):
            decision = a[0]
            if prior_candidate:
                lead = packet["timing"][a[2]]
                if lead[1] != 1:
                    continue
                decision = datetime.fromisoformat(lead[3]).astimezone(ET).date().isoformat()
            j=bisect_left(days,decision)-1
            if j<21 or b[0]>days[-1] or b[0]>packet["asof"]:
                continue
            def gross(ticker):
                before,after=(bars[ticker][d][1] for d in (days[j-21],days[j]))
                if not all(isfinite(v) and v>0 for v in (before,after)):
                    raise ValueError("Invalid close")
                return after/before
            oil=gross("USO")-gross("SPY")
            alignment="same" if s*oil>0 else "opposite" if s*oil<0 else "neutral"
            outcome="persistent" if s*t>0 else "reversed" if s*t<0 else "neutral"
            result[name,a[1],alignment,outcome]+=1
    return result


def timing_counts(packet):
    entries=list(packet["timing"].values())
    leads=[(datetime.fromisoformat(t[0])-datetime.fromisoformat(t[3])).total_seconds()/86400
           for t in entries if t[1]==1]
    return {"total":len(entries),"unique":len(leads),
            "ambiguous":sum(t[1]>1 for t in entries),
            "medianDays":round(median(leads),2) if leads else None}


def tally(counts):
    return {group:[sum(n for (_,_,g,o),n in counts.items() if g==group and o==outcome)
                   for outcome in ("persistent","reversed","neutral")]
            for group in ("same","opposite","neutral")}


def year_range(counts):
    """Whole-year block bootstrap of the aligned minus opposed proportion gap."""
    import numpy as np

    years=sorted({d[:4] for _,d,_,_ in counts})
    if len(years)<2:
        raise ValueError("Insufficient calendar years")
    matrix=[]
    for year in years:
        stats=tally({k:n for k,n in counts.items() if k[1][:4]==year})
        matrix.append([x for key in ("same","opposite")
                       for x in (stats[key][0],sum(stats[key][:2]))])
    rng = np.random.default_rng(20261228)
    sample=rng.integers(0,len(years),size=(10000,len(years)))
    draw=np.array(matrix)[sample].sum(axis=1)
    valid=draw[(draw[:,1]>0)&(draw[:,3]>0)]
    if not len(valid):
        raise ValueError("No resamples have both groups")
    delta=valid[:,0]/valid[:,1]-valid[:,2]/valid[:,3]
    return np.round(100*np.quantile(delta,[.025,.975]),2).tolist()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("concepts",type=Path)
    parser.add_argument("submissions",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--bars",type=Path)
    args=parser.parse_args()
    original=Path(__file__).resolve().parents[2]/"api/league_earnings.json"
    packet=build(args.concepts,args.submissions,json.loads(original.read_bytes()))
    if args.bars:
        bars=json.loads(args.bars.read_bytes())
        counts=regime(packet,bars)
        print("10-Q",tally(counts),year_range(counts))
        print("Before 8-K candidate",tally(regime(packet,bars,prior_candidate=True)))
        print("Timing",timing_counts(packet))
    with args.output.open("x",encoding="utf-8",newline="\n") as output:
        json.dump(packet,output,separators=(",",":"),sort_keys=True)
        output.write("\n")
