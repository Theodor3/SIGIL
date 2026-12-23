import urllib.request as req,time,re,hashlib,json,datetime as dt
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys
def get(url,p):
 f=root/p
 if not f.exists():
  try:
   with req.urlopen(req.Request(url,headers={'User-Agent':'Sigil research, public Crop Progress archive'}),timeout=17) as h:b=h.read(1500000)
   meta=dict(url=url,received=dt.datetime.now(dt.timezone.utc).isoformat(),sha256=hashlib.sha256(b).hexdigest())
   f.write_bytes(b); (root/(p+".receipt")).write_text(json.dumps(meta))
  except Exception as e:raise RuntimeError('Incomplete archive '+p) from e
  time.sleep(.5)
 return f.read_bytes().decode('latin1')
def page(i):
 t=get("https://esmis.nal.usda.gov/publication/crop-progress?page="+str(i),f"p{i}.html")
 return [(url,day) for url,day in re.findall(r'href="([^"]+?\.txt)"[^>]*><span[^>]*><time datetime="([0-9-]+)T',t) if "2010"<=day<"2027" and 4<=int(day[5:7])<=6 and int(day[5:7]+day[8:])<615]
def pull(pair):
 url,day=pair
 return len(get("https://esmis.nal.usda.gov"+url,day+".txt"))
if __name__=='__main__':
 root=Path(sys.argv[1]);root.mkdir(parents=True,exist_ok=False)
 with ThreadPoolExecutor(max_workers=3) as pool:
  pairs=[p for r in pool.map(page,range(61)) for p in r]
  if len({day for _,day in pairs})!=len(pairs) or len(pairs)!=184:
   raise ValueError('Archive listing changed. Check coverage before rebuilding.')
  print(len(pairs),pairs[:1],pairs[-1:],flush=True)
  print(sum(pool.map(pull,pairs)))
