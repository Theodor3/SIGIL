from pathlib import Path
import urllib.request as u, concurrent.futures, datetime as dt, hashlib, json
import sys
urls={'ECB.zip':'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip',
      'kalshi.json':'https://external-api.kalshi.com/trade-api/v2/markets?series_ticker=KXFED&status=open&limit=100',
      'cftc.zip':'https://www.cftc.gov/files/dea/history/fut_disagg_txt_2025.zip'}
for ticker in ['CORN','DBA','SPY']:
 urls[ticker+'.json']=f'https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?range=10y&interval=1d'
def download(pair):
 name,url=pair
 try:
  f=dest/name
  with u.urlopen(u.Request(url,headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36'}),timeout=22) as src:
   data=src.read(20000000)
   if len(data)==20000000 or not data.startswith((b'PK' if name.endswith('zip') else b'{')): raise ValueError('unexpected file format or size')
   stamp={'url':url,'received':dt.datetime.now(dt.timezone.utc).isoformat(),'hash':hashlib.sha256(data).hexdigest(),'size':len(data)}
   f.write_bytes(data)
   (dest/(name+'.receipt')).write_text(json.dumps(stamp,indent=2))
   print(name,len(data),flush=True)
 except Exception as e: raise RuntimeError(name+' failed') from e
if __name__=='__main__':
 dest=Path(sys.argv[1]);dest.mkdir(parents=True,exist_ok=False)
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(download,urls.items()))
