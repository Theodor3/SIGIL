"""Replay local public snapshots. No Sigil runtime, vendor clients, account data or orders."""
from __future__ import annotations
from datetime import date, datetime, timezone
from pathlib import Path
from statistics import mean
from bisect import bisect_left,bisect_right
import hashlib, csv, io, json, math, zipfile, argparse
from collect import urls

def read(root, name, sources):
    b=(root/name).read_bytes()
    receipt=json.loads((root/(name+'.receipt')).read_bytes())
    if receipt['url']!=urls[name] or hashlib.sha256(b).hexdigest()!=receipt['hash'] or len(b)!=receipt['size']:
        raise ValueError(f'{name} receipt mismatch')
    sources[name]=receipt
    return b

def rows(b):
    with zipfile.ZipFile(io.BytesIO(b)) as z:
        if len(z.namelist())!=1 or z.infolist()[0].file_size>100_000_000:
            raise ValueError('Expected one bounded data file')
        return csv.DictReader(z.read(z.namelist()[0]).decode('latin1').splitlines())

def prices(raw, symbol, received):
    chart=json.loads(raw)['chart']['result'][0]
    if chart['meta']['symbol']!=symbol or chart['meta']['currency']!='USD':
        raise ValueError('Incorrect instrument')
    out={}
    for t,p,v in zip(chart['timestamp'],chart['indicators']['adjclose'][0]['adjclose'],
                     chart['indicators']['quote'][0]['volume'],strict=True):
        d=datetime.fromtimestamp(t,timezone.utc).date().isoformat()
        if d>=received[:10]: continue
        if d in out or type(p) not in (int,float) or not math.isfinite(p) or p<=0 or not v or v<0:
            raise ValueError(f'Bad {symbol} bar {d}')
        out[d]=(p,v)
    return out

def stats(data, flag, key, fee):
    # Every window contributes, including zero-return cash periods. No leverage.
    gross=[r[key] for r in data if flag=='all' or r[flag]]
    net=[(r[key]-fee) if flag=='all' or r[flag] else 0 for r in data]
    nav=peak=1; dd=0
    for r in net:
        nav*=1+r/10000
        peak=max(nav,peak); dd=min(dd,nav/peak-1)
    return dict(n=len(data),trades=len(gross),meanBp=round(mean(net),3) if net else None,
                hit=sum(r>fee for r in gross),totalPct=round((nav-1)*100,3) if net else None,
                drawdownPct=round(dd*100,3) if net else None)

def compare(data,arms):
    return {str(fee):{label:stats(data,flag,key,fee) for label,flag,key in arms} for fee in [10,25]}

def build(root, corn=None):
    sources={}; panels={}
    for s in ['CORN','DBA','SPY']:
        name=s+'.json'
        panels[s]=prices(read(root,name,sources),s,sources[name]['received'])
    days=sorted(panels['CORN'])
    if any(sorted(p)!=days for p in panels.values()): raise ValueError('Sessions disagree')
    if any((date.fromisoformat(b)-date.fromisoformat(a)).days>4 for a,b in zip(days,days[1:])):
        raise ValueError('Session gap')
    fx={}
    for r in rows(read(root,'ECB.zip',sources)):
        d=r['Date']
        if d in fx or not math.isfinite(float(r['USD'])) or float(r['USD'])<=0: raise ValueError('Bad FX row')
        fx[d]=float(r['USD'])
    dates=sorted(fx)
    def returns(i,length):
        start,end=days[i],days[i+length]
        return dict(entry=start,exit=end,**{s:round(10000*(panels[s][end][0]/panels[s][start][0]-1),5) for s in panels})
    windows=[]
    for i in range(20,len(days)-6,5):
        d=days[i]; j=bisect_left(dates,d)-1
        if j<20 or (date.fromisoformat(d)-date.fromisoformat(dates[j])).days>6: raise ValueError('Stale FX')
        rising=fx[dates[j]]>fx[dates[j-20]]
        trend=panels['CORN'][d][0]>panels['CORN'][days[i-20]][0]
        windows.append(dict(decision=d,fxDate=dates[j],trend=trend,fx=rising,both=trend and rising,
                            priorVolume=panels['CORN'][d][1],**returns(i+1,5)))
    arms=[('Every window','all','CORN'),('CORN trend','trend','CORN'),('EUR/USD up','fx','CORN'),('Both','both','CORN')]
    periods={'2017–22':[w for w in windows if w['exit']<'2023'],
             '2023 onward':[w for w in windows if w['decision']>='2023']}
    # Latest calendar year of public positions is supplementary context only.
    positions=[]
    for r in rows(read(root,'cftc.zip',sources)):
        if r['CFTC_Contract_Market_Code'].strip()!='002602': continue
        oi=int(r['Open_Interest_All'])
        net=int(r['M_Money_Positions_Long_All'])-int(r['M_Money_Positions_Short_All'])
        positions.append(dict(date=r['Report_Date_as_YYYY-MM-DD'],net=net,oi=oi,share=round(100*net/oi,3)))
    positions.sort(key=lambda r:r['date'])
    if not positions or len({p['date'] for p in positions})!=len(positions): raise ValueError('Positions missing or duplicated')
    ks=json.loads(read(root,'kalshi.json',sources))
    quotes=[]
    for m in ks['markets']:
        if m['status']!='active' or m['strike_type']!='greater' or not m['ticker'].startswith('KXFED-'):continue
        bid,ask=[round(100*float(m[k]),4) for k in ('yes_bid_dollars','yes_ask_dollars')]
        qty=[float(m[k]) for k in ('yes_bid_size_fp','yes_ask_size_fp','volume_24h_fp','open_interest_fp')]
        if not 0<=bid<=ask<=100 or not all(math.isfinite(v) and v>=0 for v in qty):raise ValueError('Invalid quote')
        quotes.append(dict(event=m['event_ticker'],ticker=m['ticker'],close=m['close_time'],strike=m['floor_strike'],
                           bid=bid,ask=ask,bidSize=qty[0],askSize=qty[1],dayVolume=qty[2],oi=qty[3],
                           twoSided=bid>0 and ask<100 and min(qty[:2])>0,rules=m['rules_primary']))
    out=dict(sources=sources,sessions=len(days),first=days[0],last=days[-1],positions=positions,
             boundaryExclusions=[w['decision'] for w in windows if w['decision']<'2023'<=w['exit']],
             quotes=sorted(quotes,key=lambda q:(q['close'],q['strike'])),partial=bool(ks.get('cursor')),
             windows=windows,periods={k:compare(v,arms) for k,v in periods.items()})
    if corn:
        events=[];skips=[]
        for r in sorted(json.loads(corn.read_bytes())['rows'],key=lambda r:r['targetWeek']):
            day=r['targetAsOf']
            if not r['asOf']<r['targetWeek']<day:raise ValueError('Crop release timing')
            i=bisect_right(days,day)
            if i+3>=len(days) or (date.fromisoformat(days[i])-date.fromisoformat(day)).days>5:
                skips.append([day,'No matched price window']);continue
            if events and days[i]<events[-1]['exit']:
                skips.append([day,'Overlapping window']);continue
            events.append(dict(release=day,slow=r['actual']<r['predicted'],surprise=round(r['actual']-r['predicted'],3),**returns(i,3)))
        out['cropEvents']=events;out['skips']=skips
        out['cropResults']=compare(events,[('All reports','all','CORN'),('Slow weeks','slow','CORN'),('DBA on slow weeks','slow','DBA'),('SPY on slow weeks','slow','SPY')])
    return out

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('feeds',type=Path);parser.add_argument('output',type=Path);parser.add_argument('--corn',type=Path,required=True)
    args=parser.parse_args();out=build(args.feeds,args.corn)
    args.output.write_text(json.dumps(out,allow_nan=False,separators=(',',':')),encoding='utf8')
    print(len(out['windows']),len(out['positions']),len(out['quotes']),sum(q['twoSided'] for q in out['quotes']))
    print(out['periods']);print(out.get('cropResults'))
