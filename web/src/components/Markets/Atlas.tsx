import {Shipping} from "./Shipping";
import {Geography} from "./Geography";
import RoutesMap from "./RoutesMap";
import {useRef,useState} from "react";
import {useAtlas} from "./useAtlas";
import thermal from "./thermal.json";
import air from "./aviation.json";
import type archive from "./hazards.json";
import study from "./reactions.json";
import {owners} from "./links";
import "./atlas.css";

const stamp=(ms:number)=>new Date(ms).toISOString().slice(0,16).replace("T"," ");
const signed=(n:number)=>(n>0?"+":"")+n.toFixed(2);

export const menu=[["Facilities","Connections"],["Transport","Ships","Baltic AIS","Chokepoints","Jets"],["Satellite","Heat map","Night lights"]] as const;

const ranges=[1,5,20];
const official="https://www.cea.nic.in/api/dashboardReports/view-pdf/en/ee36c5ac-8397-47be-a997-914c121fbfc4#page=140";
export function Reactions(){
 const [period,setPeriod]=useState(0);
 const [focus,setFocus]=useState(3);
 const row=study[focus],w=row.windows[period];
 return <section id="nhpc-replay" className="atlas replay">
   <span className="mx-label">Event study / NSE · NHPC</span>
   <h2>Stock reaction vs Nifty 50</h2>
   <p>Seven selected outage episodes and one unconfirmed quake exposure. Price returns from the last close on or before the local event date. No claim of causality or advance knowledge.</p>
   <div className="at-tools">{ranges.map((n,i)=><button key={n} aria-pressed={i===period} onClick={()=>setPeriod(i)}>{n} {n===1?"session":"sessions"}</button>)}</div>
   <div className="at-rline at-head"><span>Event · IST</span><span>NHPC</span><span>Nifty</span><span>Gap · pp</span></div>
   {study.map((r,i)=>{
     const v=r.windows[period];
     return <button key={r.date} className="at-rline" aria-pressed={i===focus} onClick={()=>setFocus(i)}>
       <span>{r.date}<small>{r.type}</small></span>
       <span>{v?signed(v.stock)+"%":"—"}</span><span>{v?signed(v.index)+"%":"—"}</span>
       <span style={{color:v&&v.excess<0?"#ff9f8c":"#72ebd1"}}>{v?signed(v.excess)+(v.verified?"":"*"):"—"}</span>
     </button>;
   })}
   <article><b>{row.plant} · {row.base} → {w?.through??"incomplete"}</b><p>{row.note}</p>
   <a href={row.source} target="_blank" rel="noreferrer">Event evidence ↗</a></article>
   <p>* Single-source endpoint. — Incomplete window. Upstox closes checked against Yahoo Finance. Excludes dividends, costs and slippage. Each session is a paired close. Latest sample ends Dec 28, 2026.</p>
   <details><summary>Study limitations and additional outages</summary>
   <p>Outage dates are retrospective, not publication timestamps. Intraday reactions may be missed. August 2012 groups multiple units. The missing Sep 8 special session is excluded. Windows can overlap. No trade or profitability test.</p>
   <p><a href={official}>CEA records</a> also confirm Budhil unit 1 flooded Aug 27, 2025 (327.19 hours) and Chanju I unit 1 lost excitation July 31, 2025 (547.86 hours). No verified equity series for either. No evidence connects the earlier outages to December 2026.</p></details>
 </section>;
}

export default function Atlas({layer,changeLayer,showIssuer,ids,event,events,onEvent,data,auto}:{layer:string;changeLayer:(s:string)=>void;showIssuer:(ticker:string)=>void;auto:boolean;data:Pick<typeof archive,"events"|"hits">;ids:string[];event?:string;events:string[];onEvent:(id:string)=>void}){

 const [selected,select]=useState("");
 const [jet,setJet]=useState(0),[cell,setCell]=useState(0);
 const [view,move]=useState(layer==="Jets"?[-96,36,4]:[0,0,1]);
 const drag=useRef<number[]|null>(null);
 const [cx,cy,z]=view;
 const heat=layer==="Heat map",flying=layer==="Jets";
 const flights=useAtlas("jets",auto&&flying), fires=useAtlas("heat",auto&&heat);
 const planes=flights.data?.jets??air.jets;
 const overlay=fires.data??thermal;
 const total=overlay.cells.reduce((s,c)=>s+c[2],0);
 const hits=data.hits.filter(h=>ids.includes(h.id)&&h.event===event);
 const plant=hits.find(h=>h.id===selected)??hits[0];
 const owner=plant&&owners[plant.id];
 const origin=data.events.find(e=>e.id===event);
 const j=planes[jet]??planes[0],c=overlay.cells[cell]??overlay.cells[0];
 const choose=(i:number)=>{
   if(flying){setJet(i);move([planes[i].x,planes[i].y,12]);}
   else if(heat){setCell(i);move([overlay.cells[i][0],overlay.cells[i][1],5]);}
   else {select(hits[i].id);move([...hits[i].pos,110]);}
 };
 const [px,py]=flying&&j?[j.x,j.y]:heat?c:plant?.pos??[0,0];
 const k=1/z;
 const point=(x:number,y:number)=>'translate('+x*10+' '+(-y*10)+') scale('+k+')';
 const visible=(x:number,y:number)=>Math.abs(x-cx)<=180/z&&Math.abs(y-cy)<=90/z;
 const items=flying?planes.map((a,i)=>({i,text:a.type+" · "+a.airport,value:a.distance+" km",show:visible(a.x,a.y)})):
   heat?overlay.cells.map(([x,y,n],i)=>({i,text:y+"° lat · "+x+"° lon",value:n+" hits",show:visible(x,y)})):
   hits.map((h,i)=>({i,text:h.name,value:h.distance.toFixed(1)+" km",show:true}));
 const list=items.filter(a=>a.show);
 return <section className="atlas">
 <div className="at-menu">{menu.map(([name,...buttons])=><div key={name}><small>{name}</small>{buttons.map(l=><button key={l} aria-pressed={layer===l} onClick={()=>{changeLayer(l);move(l==="Jets"?[-96,36,4]:[0,0,1]);}}>{l}</button>)}</div>)}</div>
 {layer==="Ships"?<Shipping auto={auto}/>:["Baltic AIS","Night lights","Chokepoints"].includes(layer)?<RoutesMap key={layer} auto={auto} layer={layer}/>:<>
 {(heat||flying)&&<p role="status">{heat?fires.status:flights.status}</p>}
 <div className="at-grid">
 <div className="at-map">
 <svg viewBox={[(cx-180/z)*10,(-cy-90/z)*10,3600/z,1800/z].join(" ")} role="group" aria-label={layer+" geographic map"}
 onPointerDown={e=>{if(e.target!==e.currentTarget)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current=[e.clientX,e.clientY,cx,cy];}}
 onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}
 onPointerMove={e=>{if(!drag.current)return;const [x,y,a,b]=drag.current,s=360/z/e.currentTarget.getBoundingClientRect().width;
 move([Math.max(-180,Math.min(180,a+(x-e.clientX)*s)),Math.max(-90,Math.min(90,b+(e.clientY-y)*s)),z]);}}>
 <g pointerEvents="none">
 {Array.from({length:13},(_,i)=><path key={i} d={'M'+(i*300-1800)+' -900v1800M-1800 '+(i*150-900)+'h3600'} stroke="#1b3143" strokeWidth={k*2}/>)}
 <Geography x={cx} y={cy} z={z} avoid={flying?planes:[]}/>
 </g>
 {heat?overlay.cells.map(([x,y,n],i)=><circle key={i} cx={x*10} cy={-y*10} r={Math.min(48,5+Math.sqrt(n)*4)*Math.sqrt(k)} fill={n>=50?"#fff29a":n>=10?"#ff9b43":"#ff4d47"} opacity={n>=10?.85:.55} onClick={()=>choose(i)}><title>{n} detections</title></circle>):
 flying?planes.map((a,i)=><g key={i} transform={point(a.x,a.y)} onClick={()=>choose(i)}><title>{a.type} near {a.airport}</title><circle r="46" fill="transparent"/><path transform={'rotate('+(a.track??0)+')'} fill={i===jet?"#ffe597":"#63eedb"} d="M0 -39L7 -12L35 8V16L6 8L5 26L15 34V38L0 35L-15 38V34L-5 26L-6 8L-35 16V8L-7 -12Z"/></g>):
 <>
 {data.events.map(e=><circle key={e.id} cx={e.pos[0]*10} cy={-e.pos[1]*10} r={k*(events.includes(e.id)?27:11)} fill={events.includes(e.id)?"#ffcb66":"#ff9866"} onClick={()=>{if(events.includes(e.id))onEvent(e.id)}}><title>{e.title}</title></circle>)}
 {origin&&hits.map((h,i)=><g key={h.id} onClick={()=>choose(i)}><line x1={origin.pos[0]*10} y1={-origin.pos[1]*10} x2={h.pos[0]*10} y2={-h.pos[1]*10} stroke="#64edd0" strokeWidth={k*3}/><circle cx={h.pos[0]*10} cy={-h.pos[1]*10} r={k*22} fill="#64edd0"><title>{h.name}</title></circle></g>)}
 </>}
 {(flying&&j||heat||!flying&&plant)&&<circle pointerEvents="none" cx={px*10} cy={-py*10} r={k*50} fill="none" stroke="#fff" strokeWidth={k*5}/>}
 </svg>
 <div className="at-tools"><button aria-label="Zoom in" onClick={()=>move([cx,cy,Math.min(256,z*2)])}>＋</button><button aria-label="Zoom out" onClick={()=>move([cx,cy,Math.max(1,z/2)])}>−</button>
 <button onClick={()=>move([0,0,1])}>World</button>
 {(heat||flying&&j||!flying&&plant)&&<button onClick={()=>choose(flying?planes.indexOf(j):heat?overlay.cells.indexOf(c):hits.indexOf(plant))}>Locate</button>}</div>
 <p>{heat?total.toLocaleString("en-US")+" detections · "+overlay.dates.join(" – ")+" · red 1–9 / orange 10–49 / yellow 50+":flying?planes.length+" business-type jets · "+stamp(flights.data?.at??air.at)+" UTC · "+(flights.data?.coverage??8)+"/8 regions":"Gold events have matches · Mint plants · Select a gold point or use the event list"}</p>
 </div>
 <aside><b>{heat?"Heat cells":flying?"Jets in view":"Nearby facilities"} · {list.length}</b>
 <div>{list.slice(0,60).map(a=><button key={a.i} aria-pressed={a.i===(flying?jet:heat?cell:hits.indexOf(plant))} onClick={()=>choose(a.i)}><span>{a.text}</span><small>{a.value}</small></button>)}
 {!list.length&&<p>No records in view.</p>}</div></aside>
 </div>
 <article>{heat?<><b>{c[2]} MODIS detections · {c[1]}° latitude, {c[0]}° longitude</b><p>NASA FIRMS · 2° bins · largest 60 visible cells listed. Repeated passes and industrial heat can contribute. No facility damage inferred.</p></>:flying&&!j?<p>No qualifying jets in the sampled regions.</p>:flying?<><b>{j.type} → {j.field} · {j.distance} km</b><p>Nearest medium or large airfield only. No destination, owner or corporate relationship inferred. ADS-B sample, incomplete coverage.</p></>:plant&&owner?<><b>{origin?.title} → {plant.name} → {owner[0]} → {owner[1]}</b><p>{owner[2]} · {plant.distance.toFixed(1)} km from the event point · Outage unconfirmed</p><a href={owner[3]} target="_blank" rel="noreferrer">Ownership evidence ↗</a>{(owner[1]==="NSE · NHPC"||plant.id.startsWith("USA"))&&<button onClick={()=>showIssuer(plant.id.startsWith("USA")?owner[1]:"NHPC")}>{plant.id.startsWith("USA")?owner[1]:"NHPC"} returns ↓</button>}</>:<p>No verified issuer link for this selection. See the outage registry below.</p>}</article>
 <details><summary>Map sources and coverage</summary><p>Natural Earth 1:50m coastline, simplified. Geographic context only. <a href={thermal.source}>NASA FIRMS MODIS</a> · <a href="https://adsb.lol/">ADSB.lol</a> positions under <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>, filtered and rounded · OurAirports. Jet types can have other uses. Polling while visible · jets 90 seconds, heat 30 minutes, hazards 10 minutes.</p></details></>}
 </section>;
}
