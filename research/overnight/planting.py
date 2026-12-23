"""Vintage-aware NASS planting replay. No prices, fitting to outcomes or revised tables."""
from pathlib import Path
from datetime import date, timedelta, datetime, timezone
from statistics import mean,median
import re,hashlib,json,argparse

def read(folder):
    editions={}; skips=[]; receipts={}
    for f in sorted(folder.glob("????-??-??.txt")):
        stamp=json.loads(f.with_suffix(".txt.receipt").read_text())
        b=f.read_bytes()
        if hashlib.sha256(b).hexdigest()!=stamp['sha256'] or not stamp['url'].startswith('https://esmis.nal.usda.gov/sites/default/release-files/'):
            raise ValueError('Unverified source '+f.name)
        day=date.fromisoformat(f.stem)
        receipts[f.stem]=stamp
        if day.year<2011:
            skips.append([f.stem,"Older column order"]);continue
        t=b.decode('latin1').replace('\r','')
        if 'delay' in t.lower() and 'Corn Planted - Selected States' not in t:
            skips.append([f.stem,"Delay notice, no observations"]);continue
        header=re.search(r'Released\s+([A-Za-z]+\s+\d+, \d{4})',t)
        if not header or datetime.strptime(header[1],'%B %d, %Y').date()!=day:
            raise ValueError('Mismatched issue date '+f.name)
        if 'Corn Planted - Selected States' not in t:
            skips.append([f.stem,"Table unavailable"]);continue
        block=t.split('Corn Planted - Selected States',1)[1][:2800]
        m=re.search(r'^18 States [ .]+:\s*([^\n]+)',block,re.M)
        if not m or '18 States planted' not in block[:200]:
            raise ValueError('Unrecognized table '+f.name)
        dates=re.search(r'^\s*State\s*:(.+)$',block,re.M)[1].split(':')
        week=datetime.strptime(dates[2].strip()+' '+str(day.year),'%B %d, %Y').date()
        if week.weekday()!=6 or not 0<(day-week).days<=4 or week in editions:
            raise ValueError('Invalid reference week '+f.name)
        priorYear,priorWeek,current,average=m[1].split()
        if not current.isdigit() or not 0<=int(current)<=100:
            skips.append([f.stem,"Suppressed current value"]);continue
        editions[week]=dict(asOf=f.stem,week=str(week),current=int(current),prior=int(priorWeek) if priorWeek.isdigit() else None,sourceUrl=stamp['url'])
    return editions,skips,receipts

def run(folder):
    editions,skips,receipts=read(folder)
    pairs={w:(e,editions[w+timedelta(days=7)]) for w,e in editions.items() if w+timedelta(days=7) in editions}
    rows=[]
    for week,(e,outcome) in sorted(pairs.items()):
        if week.year<2017:continue
        # Each year gets a single vote. Match by progress within a two-week calendar band.
        comparisons=[]
        for y in range(week.year-5,week.year):
            ref=week.replace(year=y)
            pool=[w for w in pairs if abs((w-ref).days)<=14 and pairs[w][1]['asOf']<e['asOf']]
            if not pool:continue
            match=min(pool,key=lambda w:(abs(pairs[w][0]['current']-e['current']),abs((w-ref).days),w))
            calendar=min(pool,key=lambda w:(abs((w-ref).days),w))
            def delta(w):
                a,b=pairs[w]
                return b['current']-a['current']
            comparisons.append([str(match),delta(match),str(calendar),delta(calendar)])
        if len(comparisons)<3:
            skips.append([e['asOf'],"Insufficient prior seasons"]); continue
        def predict(index):
            return min(100,max(e['current'],e['current']+median(r[index] for r in comparisons)))
        rows.append(dict(**e,targetWeek=outcome['week'],targetAsOf=outcome['asOf'],targetUrl=outcome['sourceUrl'],
                         predicted=predict(1),benchmark=predict(3),actual=outcome['current'],comparisons=comparisons,
                         revision=outcome['prior'] is not None and outcome['prior']!=e['current']))
    def mae(k):return round(mean(abs(r[k]-r['actual']) for r in rows),5)
    return dict(source="USDA NASS Crop Progress, ESMIS archived editions",target="18-state percent planted",
                method="In each of the last five seasons, find the week within 14 days of this calendar date closest to current planting progress. Add the median next-week gain across at least three seasons, capped at 100%. Ties favor closer calendar dates, then earlier weeks.",
                benchmark="The baseline adds the median gain from each prior season’s closest calendar week, ignoring current progress. Both rules use only earlier reports and floor the gain at zero.",
                caveat="Only consecutive weekly editions with published values are paired. The earlier estimate stays frozen if the next edition revises it. The printed date cannot establish first-public time.",
                generatedUtc=datetime.now(timezone.utc).isoformat(),years=sorted({int(r['week'][:4]) for r in rows}),
                summary=dict(n=len(rows),mae=mae('predicted'),benchmarkMae=mae('benchmark'),carryMae=mae('current'),
                             revisions=sum(r['revision'] for r in rows),editions=len(editions),files=len(receipts)),
                rows=rows,receipts=receipts,excludedFiles=skips)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('archive',type=Path);p.add_argument('output',type=Path)
    a=p.parse_args();data=run(a.archive)
    print(data['summary'],data['years'])
    a.output.write_text(json.dumps(data,ensure_ascii=True,allow_nan=False,separators=(',',':')),encoding='utf8')
