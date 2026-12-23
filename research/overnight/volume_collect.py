"""Private ten-year, daily historical input check. No scoring or trading."""
import hashlib, json, math, time, urllib.request, sys
from datetime import datetime, timezone
from pathlib import Path

BASE=Path(sys.argv[1])
RAW=BASE/'raw'
START='2016-02-20'
END='2026-02-20' # exclusive
SYMBOLS='SPY AAPL ABBV AMD AMZN AVGO BA BAC CAT COP COST CRM CVX DE GE GS HD INTC JNJ JPM LLY MA MRK MSFT NKE NVDA ORCL OXY PFE RTX SLB TSLA UNH V WFC WMT XOM'.split()
assert len(set(SYMBOLS))==37

def epoch(d):
    return int(datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp())

def read(s):
    u=f'https://query1.finance.yahoo.com/v8/finance/chart/{s}?period1={epoch(START)}&period2={epoch(END)}&interval=1d'
    p=RAW/(s+'.json')
    h=RAW/(s+'.receipt')
    if p.exists() or h.exists():
        data=p.read_bytes()
        r=json.loads(h.read_bytes())
        if r['sourceUrl']!=u or r['sha256']!=hashlib.sha256(data).hexdigest() or r['size']!=len(data):
            raise ValueError(f'Invalid {s} receipt')
    else:
        time.sleep(.85)
        req=urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36'})
        # Abort on any HTTP error, including 429. No automatic retries.
        with urllib.request.urlopen(req,timeout=25) as resp:
            data=resp.read(1_500_000)
            if resp.status!=200 or len(data)>=1_500_000:
                raise ValueError('Unexpected response')
        r=dict(sourceUrl=u,receivedUtc=datetime.now(timezone.utc).isoformat(),size=len(data),sha256=hashlib.sha256(data).hexdigest())
        p.write_bytes(data)
        h.write_text(json.dumps(r,indent=2),encoding='utf8')
    chart=json.loads(data)['chart']
    if chart['error'] or len(chart['result'])!=1:
        raise ValueError('No single chart')
    source=chart['result'][0]
    m=source['meta']
    if (m['symbol'],m['currency'],m['dataGranularity'],m['exchangeTimezoneName'],m['instrumentType'])!=(s,'USD','1d','America/New_York','ETF' if s=='SPY' else 'EQUITY'):
        raise ValueError('Incorrect metadata')
    q=source['indicators']['quote'][0]
    a=source['indicators']['adjclose'][0]['adjclose']
    dates=[]; invalid=[]; inconsistent=[]
    for ts,c,adj,v,o,hi,lo in zip(source['timestamp'],q['close'],a,q['volume'],q['open'],q['high'],q['low'],strict=True):
        d=datetime.fromtimestamp(ts,timezone.utc).date().isoformat()
        if not START<=d<END or (dates and dates[-1]>=d):
            raise ValueError(f'{s} outside range, repeated or unordered {d}')
        dates.append(d)
        if not all(type(x) in (int,float) and math.isfinite(x) and x>0 for x in (adj,c,v)) or type(v)!=int:
            invalid.append(d)
        if not all(type(x) in (int,float) and math.isfinite(x) and x>0 for x in (o,c,hi,lo)) or lo>min(o,c) or hi<max(o,c):
            inconsistent.append(d)
    return dates,invalid,inconsistent

def main():
    RAW.mkdir(parents=True,exist_ok=True)
    report={'start':START,'endExclusive':END,'series':{}}
    ref=common=None
    for s in SYMBOLS:
        dates,invalid,inconsistent=read(s)
        if s=='SPY':
            ref=set(dates);common=ref.copy()
            report['calendar']=dates
            assert dates[-1]=='2026-02-19'
        common.intersection_update(set(dates)-set(invalid))
        entry=dict(count=len(dates),fromDate=dates[0],toDate=dates[-1],missing=sorted(ref-set(dates)),extra=sorted(set(dates)-ref),invalid=invalid,ohlcInconsistent=inconsistent)
        report['series'][s]=entry
        print(s,len(dates),len(entry['missing']),len(invalid),len(inconsistent),flush=True)
    report['commonValid']=sorted(common)
    (BASE/'coverage.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print('Common',len(common),min(common),max(common))
if __name__=='__main__':
    main()
