import {useSearchParams} from "react-router-dom";
import {useEffect,useState} from "react";
import observations from "./worldships.json";
import archive from "./volunteer.json";
import ports from "./geo/ports.json";
import {Geography} from "./Geography";
import {useAtlas} from "./useAtlas";
import replay from "./disruptions.json";
import sources from "./cargoLinks.json";
import lanes from "./lanes.json";
const stamp=(ms:number)=>new Date(ms).toISOString().slice(0,16).replace("T"," ");
const credits=["station","udp","peer","mmsi","barentswatch","aishub"];
const regions:[string,number,number][]=[["Singapore",103.8,1.2],["Rotterdam",4,52],["Norway",10.5,59.5],["Rio",-43.2,-22.9],["Durban",31,-29.9],["New York",-74,40.6],["Tokyo",139.8,35.5],["Dubai",55,25]];
type Vessel={x:number;y:number;t:number;source:string;speed:number|null;course:number|null};
export function Shipping({auto}:{auto:boolean}){
 const [params,setParams]=useSearchParams();
 const mode=["Ports","Local AIS","AIS archive"].find(m=>m===params.get("mode"))??"Reports";
 function set(m:string){const next=new URLSearchParams(params);next.set("mode",m);setParams(next,{replace:true});}
 const [view,move]=useState([0,0,1]);
 const [query,search]=useState(""),[choice,choose]=useState(0);
 const [ships,update]=useState<Vessel[]>([]);
 const [status,note]=useState("");
 const [area,scan]=useState<number[]>();
 const [x,y,z]=view;
 const [drag,start]=useState<number[]>();
 const isPorts=mode==="Ports",live=mode==="Local AIS",reports=mode==="Reports";
 const feed=useAtlas("world",auto&&reports);
 const dataset=reports?feed.data??observations:archive;
 const time=dataset.at;
 const inside=(a:number,b:number)=>Math.abs(a-x)*z<=180&&Math.abs(b-y)*z<=90;
 useEffect(()=>{
  if(!area||!auto||!live){update([]);note("");return;}
  const [u,v]=area;
  const controller=new AbortController();
  let busy=false;
  async function refresh(){
   if(document.hidden||busy)return;
   busy=true;
   try{
    const box=[Math.max(-90,v-2),Math.max(-180,u-2),Math.min(90,v+2),Math.min(180,u+2)];
    const r=await fetch("https://ais.openwaters.io/v1/vessels?bbox="+box.join(",")+"&max_age=30m",{signal:controller.signal,credentials:"omit",referrerPolicy:"no-referrer"});
    if(!r.ok)throw Error();
    const records=await r.json();
    const result:Vessel[]=[];
    for(const f of records.features){
     const p=f.properties,[a,b]=f.geometry.coordinates,t=Date.parse(p.position_at);
     if(!credits.includes(p.source)||p.kind!=="vessel"||!Number.isFinite(a+b+t)||Math.abs(a-u)>2||Math.abs(b-v)>2||t>Date.now()||Date.now()-t>1800000)continue;
     result.push({x:a,y:b,t,source:p.source,speed:Number.isFinite(p.sog)&&p.sog>=0&&p.sog<102.3?p.sog:null,course:Number.isFinite(p.cog)&&p.cog>=0&&p.cog<360?p.cog:null});
    }
    if(!controller.signal.aborted){update(result.sort((a,b)=>b.t-a.t));choose(0);note("Checked "+stamp(Date.now())+" UTC · "+result.length+" positions · 2 min refresh");}
   }catch{if(!controller.signal.aborted){update([]);note("Provider unavailable or rate limited. No live positions shown.");}}
   finally{busy=false;}
  }
  function resume(){
   update([]);
   note("Checking area.");
   if(!document.hidden)void refresh();
  }
  document.addEventListener("visibilitychange",resume);
  resume();
  const timer=setInterval(refresh,120000);
  return ()=>{document.removeEventListener("visibilitychange",resume);clearInterval(timer);controller.abort();};
 },[area,auto,live]);
 const entries=isPorts?ports.filter(p=>(p.name+" "+p.country+" "+p.sector).toLowerCase().includes(query.toLowerCase())).map(p=>({x:p.x,y:p.y,label:p.name+" · "+p.country,n:p.calls,detail:p.sector+" · "+p.calls.toLocaleString("en-US")+" annual calls"})):
 live?(auto?ships:[]).map((s,i)=>({x:s.x,y:s.y,label:"Position "+(i+1),n:1,detail:stamp(s.t)+" UTC · "+(s.speed??"—")+" kn · "+(s.course??"—")+"° · "+s.source})):
 dataset.cells.map(c=>({...c,label:Math.abs(c.y)+"°"+(c.y<0?"S":"N")+" "+Math.abs(c.x)+"°"+(c.x<0?"W":"E"),detail:c.n+(reports?" reports":" vessels")+" · latest "+stamp(c.time)+" UTC"}));
 const list=entries.map((p,i)=>({...p,i})).filter(p=>inside(p.x,p.y));
 const active=list.find(p=>p.i===choice)??list[0];
 function focus(u:number,v:number){move([u,v,36]);if(live&&auto){update([]);scan([u,v]);note("Checking area…");}}
 return <>
 <div className="at-tools">{["Reports","Local AIS","AIS archive","Ports"].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>{set(m);choose(0);move([0,0,1]);scan(undefined);update([]);note("");}}>{m}</button>)}</div>
 <p role="status">{isPorts?"IMF PortWatch · "+ports.length+" ports · 2019–25 annual averages":live?auto?status||"Personal use · choose a region or zoom and scan a 4° × 4° area.": "Resume updates to use live AIS.":(reports?feed.status+" · ":"Volunteer AIS archive · ")+dataset.reports+(reports?" reports in three hourly bins":" sampled vessels")+" · "+stamp(time)+" UTC"}</p>
 {isPorts&&<input type="search" placeholder="Port, country code or industry" aria-label="Find port" value={query} onChange={e=>{search(e.target.value);choose(0);move([0,0,1]);}}/>}
 {live&&<div className="at-tools">{regions.map(([name,u,v])=><button key={name} disabled={!auto} onClick={()=>focus(u,v)}>{name}</button>)}</div>}
 <div className="at-grid">
  <div className="at-map"><svg viewBox={[(x-180/z)*10,(-y-90/z)*10,3600/z,1800/z].join(" ")} aria-label="World maritime activity"
   onPointerDown={e=>{if(e.target!==e.currentTarget)return;e.currentTarget.setPointerCapture(e.pointerId);start([e.clientX,e.clientY,x,y]);}}
   onPointerUp={()=>start(undefined)} onPointerCancel={()=>start(undefined)}
   onPointerMove={e=>{if(!drag)return;const q=360/z/e.currentTarget.getBoundingClientRect().width;
    move([Math.max(-180,Math.min(180,drag[2]+(drag[0]-e.clientX)*q)),Math.max(-90,Math.min(90,drag[3]+(e.clientY-drag[1])*q)),z]);}}>
   <Geography x={x} y={y} z={z} avoid={list}/>
   {live&&area&&auto&&<rect x={area[0]*10-20} y={-area[1]*10-20} width={40} height={40} fill="#82b5ff0d" stroke="#8ebcff" strokeWidth={3/z} pointerEvents="none"/>}
   {list.slice().reverse().map(p=><circle key={p.i} cx={p.x*10} cy={-p.y*10} r={(isPorts?4+Math.sqrt(p.n)/8:live?14:9+Math.min(23,Math.sqrt(p.n)*4))/z} fill={p.i===active?.i?"#ffd388":isPorts?"#a3c4ff":"#56e1cc"} opacity={isPorts?.78:.9} onClick={()=>choose(p.i)}><title>{p.label+" · "+p.detail}</title></circle>)}
   {active&&<circle cx={active.x*10} cy={-active.y*10} r={37/z} fill="none" stroke="#ffdf9f" strokeWidth={3/z} pointerEvents="none"/>}
  </svg>
  <div className="at-tools"><button aria-label="Zoom in" onClick={()=>move([x,y,Math.min(128,z*2)])}>＋</button><button aria-label="Zoom out" onClick={()=>move([x,y,Math.max(1,z/2)])}>−</button><button onClick={()=>move([0,0,1])}>World</button>{live&&auto&&<button onClick={()=>focus(x,y)}>Scan center</button>}</div>
  <p>{live?"Only the outlined area is queried. Positions may be up to 30 minutes old.":isPorts?"Bubble size reflects annual average port calls. Select a port to see its leading industry.":reports?"Anonymous weather observations · one-degree cells · ships can report repeatedly.":"One-degree AIS cells · incomplete receivers and sampling."}</p></div>
  <aside><b>{list.length} in view · first 80 listed</b><div>{list.slice(0,80).map(p=><button key={p.i} aria-pressed={active?.i===p.i} onClick={()=>{choose(p.i);move([p.x,p.y,live?65:isPorts?14:6]);}}><span>{p.label}</span><small>{live?"Locate":p.n.toLocaleString("en-US")}</small></button>)}</div></aside>
 </div>
 <article>{active?<b>{active.label} · {active.detail}</b>:<b>No observations in view</b>}
 <p>{isPorts?<a href="https://portwatch.imf.org/">IMF PortWatch · estimated industry mix ↗</a>:reports?<a href={observations.source}>NOAA / NWS National Data Buoy Center ↗</a>:<>
 <a href={archive.source}>Open Waters AIS</a> · contains information from the Open Waters AIS volunteer database, available under <a href={archive.license}>ODbL 1.0</a>. {live?<>Personal, noncommercial viewing only. Data from <a href="https://www.aishub.net/">AISHub contributors</a> and BarentsWatch under NLOD from the Norwegian Coastal Administration where indicated. No tracks stored.</>:<a download="volunteer.json" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(archive))}>Download derived AIS cells</a>}</>}</p>
 </article></>;
}

const links:Record<string,typeof sources.chokepoint1>=sources;
const replayRoutes=new Set(replay.results.flatMap(r=>r.routes));
const flaggedRoutes=new Set(replay.episodes.map(e=>e.route)).size;
const flaggedDates=new Set(replay.episodes.map(e=>e.date)).size;
export function RouteLines({id,z}:{id:string;z:number}){
 return <g pointerEvents="none">{lanes.map(l=>l.ids.includes(+id.slice(10))&&<polyline key={l.name} points={l.points.map(([x,y])=>x*10+","+(-y*10)).join(" ")} strokeWidth={5/z} strokeDasharray={21/z+" "+9/z} stroke="#ffda92" fill="none"/>)}</g>;
}
export function TradeStudy({id,name}:{id:string;name:string}){
 const [h,period]=useState<5|20>(5);
 const [all,toggle]=useState(false);
 const [asset,pick]=useState("");
 const candidates=replay.results.filter(r=>all||r.routes.includes(name));
 const selected=candidates.find(r=>r.ticker===asset)??candidates[0];
 const routes=lanes.filter(l=>l.ids.includes(+id.slice(10)));
 const episodes=replay.episodes.filter(e=>e.route===name);
 const covered=replayRoutes.has(name);
 const fmt=(n:number|null)=>n===null?"—":(n>0?"+":"")+n.toFixed(2);
 return <section className="shipping-review">
 <h3>{name} · trade connections</h3>
 <p>{routes.length?"Illustrative sea lanes · "+routes.map(l=>l.name).join(" / ")+". Dashed paths use Eurostat’s route network.":"No modeled passage here."} Vessel counts do not identify cargo, destinations or current company traffic.</p>
 <div className="trade-cards">{links[id]?.map(l=><article key={l.ticker+l.commodity}><small>{l.commodity} · {l.asOf}</small><b>{l.ticker} · {l.company}</b><p>{l.link}</p><a href={l.source} target="_blank" rel="noreferrer">Evidence ↗</a></article>)??<p>No verified issuer link yet.</p>}</div>
 <h3>Disruption replay · {covered?`${episodes.length} flagged week${episodes.length===1?"":"s"} here`:"Outside replay coverage"}</h3>
 <p>2022–26 · The replay covers {replayRoutes.size} of 28 passages. It flagged {replay.episodes.length} route-weeks on {flaggedDates} dates across {flaggedRoutes} passages. Weekly transits fell at least 30% below the preceding eight-week median. A drop alone cannot confirm a closure.</p>
 {episodes.length>0&&<div className="trade-flags">{episodes.map(e=><span key={e.date}>{e.date} <b>−{e.dropPct.toFixed(1)}%</b></span>)}</div>}
 <div className="at-tools"><button aria-pressed={all} onClick={()=>toggle(!all)}>{all?"Show related proxies":"All 11 proxies"}</button>{([5,20] as const).map(n=><button key={n} aria-pressed={n===h} onClick={()=>period(n)}>{n} sessions</button>)}</div>
 <h3>Proxy returns across all assigned passages</h3>
 <p>Each row pools events across the proxy’s routes. Returns show percentage points relative to SPY. The matched column subtracts the same proxy’s excess return after a comparable quiet week. Select a row to see the routes and exclusions.</p>
 <div className="at-rline at-head"><span>Proxy</span><span>Pooled n</span><span>vs SPY</span><span>Matched</span></div>
 {candidates.map(r=><button key={r.ticker} className="at-rline" aria-pressed={selected===r} onClick={()=>pick(r.ticker)}><span>{r.ticker}</span><span>{r[`n${h}`]}</span><span>{fmt(r[`mean${h}`])}</span><span>{fmt(r[`adjusted${h}`])}<br/><small>n = {r[`nMatched${h}`]}</small></span></button>)}
 {selected?<article><b>{selected.label} · {selected[`nMatched${h}`]} matched</b><p>{selected.routes.join(" · ")}</p>
 <details><summary>Inspect event returns and exclusions</summary>{selected.events.map(e=><p key={e.date}>{e.date} · {e.routes.join(", ")} · {e.entry??"pending"} → {e[`exit${h}`]??"—"} · {e[`status${h}`]} · {fmt(e[`excess${h}`])} pp · matched {fmt(e[`adjusted${h}`])} pp</p>)}</details></article>:<p>No preassigned proxy for this passage.</p>}
 <p>Exploratory only. The replay uses revised data and assumes a 14-day release delay followed by the next US close. Original publication times are unverified. Windows can overlap across proxies. Costs and slippage are excluded. No trading edge established. <a href="https://portwatch.imf.org/">IMF PortWatch</a> · Yahoo Finance adjusted closes.</p>
 </section>;
}
