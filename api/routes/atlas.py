"""Read-only public feeds. Only validated summaries enter the authenticated API."""
import asyncio
import csv
import io
import math
import time
from datetime import datetime, timezone
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

router = APIRouter()
TTL = {"world": 600, "ships": 120, "flows": 21600, "jets": 90, "heat": 1800, "connections": 600}
REGIONS = ((40,-74),(41,-87),(26,-80),(32,-97),(33,-84),(34,-118),(25,55),(1,104))
TYPES = set("CL30 CL35 CL60 GL5T GL7T GLEX GLF4 GLF5 GLF6 GLF7 FA50 F900 FA7X FA8X F2TH C25A C25B C25C C510 C525 C550 C560 C56X C650 C680 C68A C700 C750 E50P E55P E545 E550 E35L LJ31 LJ35 LJ40 LJ45 LJ60 LJ75 PC24 H25B BE40 HDJT".split())
FIRE = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/MODIS_C6_1_Global_24h.csv"
QUAKE = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson"
NASA = "https://eonet.gsfc.nasa.gov/api/v3/events?status=open"
PLANTS = "https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv"
CACHE, RETRY = {}, {}
LOCKS = {k: asyncio.Lock() for k in TTL}
_inventory = None


def ms():
    return int(time.time()*1000)


async def read(client, url, limit=12_000_000):
    async with client.stream("GET", url) as response:
        response.raise_for_status()
        buf = bytearray()
        async for part in response.aiter_bytes():
            buf.extend(part)
            if len(buf) > limit:
                raise ValueError("feed too large")
        return bytes(buf)


def point(x,y):
    return isinstance(x,(float,int)) and isinstance(y,(float,int)) and -180<=x<=180 and -90<=y<=90


def distance(x,y,a,b):
    r=math.radians
    h=math.sin(r(y-b)/2)**2+math.cos(r(y))*math.cos(r(b))*math.sin(r(x-a)/2)**2
    return 12742*math.asin(math.sqrt(min(1,h)))


def heat(raw):
    grid, dates = {}, []
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        x,y = float(row["longitude"]),float(row["latitude"])
        if not point(x,y):
            continue
        dt=datetime.strptime(row["acq_date"]+row["acq_time"].zfill(4),"%Y-%m-%d%H%M").replace(tzinfo=timezone.utc)
        dates.append(int(dt.timestamp()*1000))
        key=(math.floor(x/2)*2+1,math.floor(y/2)*2+1)
        grid[key]=grid.get(key,0)+1
    cells=sorted([[x,y,n] for (x,y),n in grid.items()],key=lambda c:-c[2])
    return {"cells":cells,"dates":[datetime.fromtimestamp(t/1000,timezone.utc).date().isoformat() for t in (min(dates),max(dates))],"at":max(dates)}


@lru_cache(maxsize=1)
def airports():
    import json
    return json.loads(Path(__file__).with_name("atlas_airports.json").read_text())


def aircraft(batches):
    import json
    jets,seen,times=[],set(),[]
    for raw in batches:
        if isinstance(raw,Exception):
            continue
        try:
            batch=json.loads(raw)
            now=int(batch["now"])
            if abs(ms()-now)>300000 or not isinstance(batch["ac"],list):
                continue
        except (ValueError,KeyError,TypeError):
            continue
        times.append(now)
        for a in batch["ac"]:
            x,y,ident=a.get("lon"),a.get("lat"),a.get("hex")
            if not ident or ident in seen or a.get("t") not in TYPES or not point(x,y):
                continue
            if not isinstance(a.get("alt_baro"),(int,float)) or a["alt_baro"]<=0 or (a.get("seen_pos") or 0)>60 or a.get("seen_pos") is None:
                continue
            seen.add(ident)
            d,code,name=min((distance(x,y,u,v),code,name) for u,v,code,name in airports())
            jets.append(dict(x=round(x,2),y=round(y,2),type=a["t"],time=now-round(1000*a["seen_pos"]),
                             track=a.get("track") or 0,airport=code,field=name,distance=round(d)))
    if not times:
        raise ValueError("no current regions")
    return {"jets":jets,"at":max(times),"coverage":len(times)}


def inventory(raw):
    if sha256(raw).hexdigest()!="4b1f93e0fd93664f18684d9b05d0a52ed9658c6a8cf0d21ff2520791379ba7fc":
        raise ValueError("unreviewed plant revision")
    return [(float(r["longitude"]),float(r["latitude"]),r["gppd_idnr"],r["name"],r["country"],r["primary_fuel"])
            for r in csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))]


def connections(raw,extra,plants):
    import json
    q=json.loads(raw)
    end=int(q["metadata"]["generated"])
    start=end-604800000
    events=[]
    for f in q["features"]:
        p=f["properties"]
        pos=f["geometry"]["coordinates"][:2]
        if p["type"]=="earthquake" and (p["mag"] or 0)>=5 and start<=p["time"]<=end and point(*pos):
            events.append(dict(id=f["id"],title=f"M{p['mag']} · {p['place']}",time=p["time"],pos=pos,kind="quake",updated=p.get("updated")))
    latest=None
    try:
        rows=json.loads(extra)["events"]
    except (TypeError,ValueError,KeyError):
        rows=[]
    for e in rows:
        g=max((p for p in e["geometry"] if p["type"]=="Point"),key=lambda p:p["date"],default=None)
        if not g:
            continue
        t=int(datetime.fromisoformat(g["date"]).timestamp()*1000)
        if t>end:
            continue
        latest=max(latest or 0,t)
        pos=g["coordinates"][:2]
        if t>=start and point(*pos) and any(c["id"] in ("wildfires","volcanoes","severeStorms") for c in e["categories"]):
            events.append(dict(id=e["id"],title=e["title"],time=t,pos=pos,kind="nasa",updated=None))
    hits=[]
    for event in events:
        x,y=event["pos"]
        for u,v,ident,name,country,fuel in plants:
            if abs(y-v)>0.46:
                continue
            d=distance(x,y,u,v)
            if d<=50:
                hits.append(dict(event=event["id"],id=ident,name=name,country=country,fuel=fuel,distance=d,pos=[u,v],outage=None,tradable=False))
    return dict(events=events,hits=sorted(hits,key=lambda h:h["distance"]),at=end,end=end,latest=latest,assets=len(plants))


async def collect(key):
    global _inventory
    async with httpx.AsyncClient(timeout=12,follow_redirects=True,headers={"User-Agent":"SigilResearch/1.0"}) as client:
        if key=="world":
            raw=await read(client,"https://www.ndbc.noaa.gov/data/realtime2/ship_obs.txt")
            return await asyncio.to_thread(ship_reports,raw)
        if key=="ships":
            client.headers.update({"Digitraffic-User":"Sigil/1.0","Accept-Encoding":"gzip"})
            src="https://meri.digitraffic.fi/api/ais/v1/"
            data=await asyncio.gather(read(client,src+"locations"),read(client,src+"vessels"))
            return await asyncio.to_thread(marine,*data)
        if key=="flows":
            url="https://hub.arcgis.com/api/v3/datasets/{}_0/downloads/data?format=csv&spatialRefId=4326&where=1%3D1"
            data=await asyncio.gather(*(read(client,url.format(i),24000000) for i in ("3da2b9ca97684916b75c4013f95d18ab","fa9a5800b0ee4855af8b2944ab1e07af")))
            return await asyncio.to_thread(chokepoints,*data)
        if key=="heat":
            return await asyncio.to_thread(heat,await read(client,FIRE))
        if key=="jets":
            sem=asyncio.Semaphore(2)
            async def region(y,x):
                async with sem:
                    return await read(client,f"https://api.adsb.lol/v2/lat/{y}/lon/{x}/dist/250",4000000)
            batches=await asyncio.gather(*(region(*r) for r in REGIONS),return_exceptions=True)
            return await asyncio.to_thread(aircraft,batches)
        if _inventory is None:
            _inventory=await asyncio.to_thread(inventory,await read(client,PLANTS,25000000))
        raw,extra=await asyncio.gather(read(client,QUAKE),read(client,NASA),return_exceptions=True)
        return await asyncio.to_thread(connections,raw,extra,_inventory)


async def refresh(key):
    async with LOCKS[key]:
        if time.monotonic()<RETRY.get(key,0):
            return
        try:
            result=await asyncio.wait_for(collect(key),timeout=40)
            if not -300000<=ms()-result["at"]<={"world":7200000,"ships":600000,"flows":2592000000,"jets":300000,"heat":172800000,"connections":7200000}[key]:
                raise ValueError("source timestamp")
            if result["at"]<CACHE.get(key,{}).get("at",0):
                raise ValueError("older revision")
            CACHE[key]={**result,"checked":ms(),"failed":False}
            RETRY[key]=time.monotonic()+TTL[key]
        except Exception as exc:
            print("[atlas]",key,type(exc).__name__,flush=True)
            if key in CACHE:
                CACHE[key]["failed"]=True
            RETRY[key]=time.monotonic()+min(90,TTL[key])


async def warm():
    await asyncio.sleep(8)
    await asyncio.gather(*(refresh(key) for key in TTL))


def status():
    return {key:{k:CACHE.get(key,{}).get(k) for k in ("checked","at","failed","coverage")} for key in TTL}


@router.get("/api/atlas/{key}")
async def atlas(key:str):
    if key not in TTL:
        raise HTTPException(404)
    await refresh(key)
    if key not in CACHE:
        raise HTTPException(503,"Source unavailable")
    return JSONResponse(CACHE[key],headers={"Cache-Control":"private, no-store"})


def marine(locations,vessels):
    import json
    data=json.loads(locations)
    at=int(datetime.fromisoformat(data["dataUpdatedTime"]).timestamp()*1000)
    classes={60:"Passenger",70:"Cargo",80:"Tanker"}
    types={v["mmsi"]:classes.get(v.get("shipType")) for v in json.loads(vessels)}
    selected={}
    for f in data["features"]:
        a=f["properties"]
        key=a["mmsi"]
        x,y=f["geometry"]["coordinates"][:2]
        t=a.get("timestampExternal")
        if not types.get(key) or not point(x,y) or not (15<=x<=33 and 54<=y<=67):
            continue
        if not t or not 0<=at-t<=900000 or t<=selected.get(key,{}).get("time",0):
            continue
        s,b=a.get("sog"),a.get("cog")
        selected[key]=dict(x=round(x,3),y=round(y,3),time=t,type=types[key],
                           speed=s if s is not None and 0<=s<102.3 else None,
                           track=b if b is not None and 0<=b<360 else None)
    if not selected:
        raise ValueError("no positions")
    return dict(at=at,ships=sorted(selected.values(),key=lambda a:-a["time"]))


def chokepoints(daily,coords):
    from datetime import timedelta
    def rows(raw):
        return csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    sites={r["portid"]:dict(id=r["portid"],name=r["portname"],x=float(r["X"]),y=float(r["Y"])) for r in rows(coords)}
    if len(sites)!=28 or not all(point(s["x"],s["y"]) for s in sites.values()):
        raise ValueError("changed panel")
    today=datetime.now(timezone.utc).date()
    panel={}
    for r in rows(daily):
        d=datetime.strptime(r["date"],"%Y/%m/%d").date()
        if d>today:
            continue
        key=(r["portid"],d)
        if key in panel:
            raise ValueError("duplicate")
        panel[key]=(r["n_total"],r["n_tanker"],r["n_container"])
    last=max(k[1] for k in panel)
    for ident,s in sites.items():
        series=[list(map(int,panel[ident,last-timedelta(days=i)])) for i in range(14)]
        if any(min(n,t,c)<0 or t+c>n for n,t,c in series):
            raise ValueError("inconsistent counts")
        current=sum(v[0] for v in series[:7])
        prior=sum(v[0] for v in series[7:])
        s.update(current=current,prior=prior,changePct=round(100*(current/prior-1),2) if prior else None,
                 tankers=sum(v[1] for v in series[:7]),containers=sum(v[2] for v in series[:7]))
    return dict(rows=sorted(sites.values(),key=lambda s:-s["current"]),end=last.isoformat(),
                at=int(datetime.fromisoformat(last.isoformat()).replace(tzinfo=timezone.utc).timestamp()*1000))


def ship_reports(raw):
    """NOAA SHIP meteorological reports, not unique vessels or AIS."""
    records=[]
    cutoff=ms()
    for line in raw.decode("ascii",errors="replace").splitlines():
        row=line.split()
        if len(row)<7 or row[0]!="SHIP":
            continue
        try:
            t=int(datetime(*map(int,row[1:5]),tzinfo=timezone.utc).timestamp()*1000)
            y,x=map(float,row[5:7])
        except (ValueError,OverflowError):
            continue
        if t<=cutoff and point(x,y):
            records.append((t,min(179.5,math.floor(x)+.5),min(89.5,math.floor(y)+.5)))
    latest=max(row[0] for row in records)
    bins={}
    for t,x,y in records:
        if latest-t>=10800000:
            continue
        cell=bins.setdefault((x,y),dict(x=x,y=y,n=0,time=t))
        cell["time"]=max(cell["time"],t)
        cell["n"]+=1
    cells=sorted(bins.values(),key=lambda c:(-c["n"],-c["time"],c["x"],c["y"]))
    return dict(at=latest,reports=sum(c["n"] for c in cells),cells=cells)
