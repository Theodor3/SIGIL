import {RouteLines,TradeStudy} from "./Shipping";
import {Geography} from "./Geography";
import {useEffect,useRef,useState} from "react";
import {useAtlas} from "./useAtlas";
import fleet from "./ships.json";
import transits from "./flows.json";

import fallback from "./nightFallback";
const day=86400000;
const iso=(t:number)=>new Date(t).toISOString().slice(0,10);
const presets:[string,number,number,number][]=[
 ["New York",-74,40.7,32],["Pearl River Delta",113.6,22.7,32],["Gulf Coast",-94,29.7,18],
 ["Hormuz",56.3,26.6,24],["Northern India",76,31,17],["North Sea",3.5,52,15],["Baltic",23,60,15]
];
const colors:Record<string,string>={Cargo:"#70e3ce",Passenger:"#a2bfff",Tanker:"#ffb572"};
const source="https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_NOAA20_GapFilled_BRDF_Corrected_DayNightBand_Radiance/default/";
type Tile={url:string;x:number;y:number;size:number};
function visibleTiles(x:number,y:number,z:number,date:string){
 const level=Math.min(8,Math.max(1,Math.round(Math.log2(z))+1));
 const size=288/2**level,tiles:Tile[]=[];
 for(let r=Math.max(0,Math.floor((90-y-90/z)/size));r*size<Math.min(180,90-y+90/z);r++)
 for(let c=Math.max(0,Math.floor((x+180-180/z)/size));c*size<Math.min(360,x+180+180/z);c++)
  tiles.push({url:source+date+"/500m/"+level+"/"+r+"/"+c+".png",x:-180+c*size,y:-90+r*size,size});
 return tiles;
}
function useLights(enabled:boolean,date:string,x:number,y:number,z:number){
 const [frame,set]=useState<{date:string;tiles:Tile[];key:string}>();
 const [error,fail]=useState(false);
 const tiles=visibleTiles(x,y,z,date);
 const key=tiles.map(t=>t.url).join("|");
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  let active=true;
  const timer=setTimeout(async()=>{
   try{
    const ready=await Promise.all(tiles.map(async t=>{
     const response=await fetch(t.url,{signal:controller.signal,referrerPolicy:"no-referrer"});
     if(!response.ok||!response.headers.get("content-type")?.includes("image/png")||
       response.headers.get("layer-time-actual")?.slice(0,10)!==date)throw Error("Unavailable tile");
     const blob=await response.blob();
     const url=await new Promise<string>((resolve,reject)=>{
       const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(blob);
     });
     return {...t,url};
    }));
    if(active){set({date,tiles:ready,key});fail(false);}
   }catch{if(active)fail(true);}
  },350);
  return ()=>{active=false;clearTimeout(timer);controller.abort();};
 },[enabled,key,date]);
 return enabled&&frame?.key===key?{date:frame.date,tiles:frame.tiles,status:"NASA daily"}:
 {date:"2026-12-26",tiles:[],status:enabled?(error?"Tiles unavailable · archive":"Loading · archive"):"Archive"};
}
export default function RoutesMap({layer,auto}:{layer:string;auto:boolean}){
 const sea=layer==="Baltic AIS",lights=layer==="Night lights";
 const fleetFeed=useAtlas("ships",auto&&sea),flowFeed=useAtlas("flows",auto&&!sea&&!lights);
 const ships=fleetFeed.data?.ships??fleet.ships;
 const flows=flowFeed.data??transits;
 const [view,move]=useState(sea?[24,60.5,12]:[0,0,1]);
 const [x,y,z]=view;
 const [filter,setFilter]=useState("All");
 const [index,setIndex]=useState(0);
 const [channelId,setChannel]=useState(transits.rows[0].id);
 const choice=sea?index:Math.max(0,flows.rows.findIndex(r=>r.id===channelId));
 function select(i:number){if(sea)setIndex(i);else setChannel(flows.rows[i].id);}
 const [offset,compare]=useState(0);
 const [clock,tick]=useState(Date.now);
 useEffect(()=>{const timer=setInterval(()=>tick(Date.now()),3600000);return()=>clearInterval(timer);},[]);
 const requested=iso(clock-(2+offset)*day);
 const frame=useLights(auto&&lights,requested,x,y,z);
 const drag=useRef<number[]|null>(null);
 const inside=(u:number,v:number)=>Math.abs(u-x)<=180/z&&Math.abs(v-y)<=90/z;
 const selected=ships[choice]??ships[0],channel=flows.rows[choice]??flows.rows[0];
 const candidates=ships.map((s,i)=>({...s,i})).filter(s=>filter==="All"||filter===s.type);
 const list=candidates.filter(s=>inside(s.x,s.y));
 const speed=(n:number|null)=>n===null?"Unknown":n.toFixed(1)+" kn";
 const locate=(i:number)=>{
  select(i);const p=sea?ships[i]:flows.rows[i];
  move([p.x,p.y,sea?45:10]);
 };
 const date=new Date(fleetFeed.data?.at??fleet.at).toISOString().slice(0,16).replace("T"," ");
 const diff=(v:number|null)=>v===null?"—":(v>0?"+":"")+v.toFixed(1)+"%";
 return <>
  <p role="status">{lights?frame.status+" · "+frame.date+" · NOAA-20 VIIRS":sea?fleetFeed.status+" · AIS "+date+" UTC":flowFeed.status+" · week ending "+flows.end+" · "+Math.floor((clock-Date.parse(flows.end))/day)+" days behind UTC today"}</p>
  {lights&&auto&&<div className="at-tools">{[0,30].map(n=><button key={n} aria-pressed={offset===n} onClick={()=>compare(n)}>{n?"30 days earlier":"Recent night"} · {iso(clock-(n+2)*day)}</button>)}</div>}
  {sea&&<div className="at-tools">{["All",...Object.keys(colors)].map(f=><button key={f} style={{color:colors[f]}} aria-pressed={filter===f} onClick={()=>{setFilter(f);select(Math.max(0,ships.findIndex(s=>f==="All"||s.type===f)));}}>{f}</button>)}</div>}
  <div className="at-grid">
   <div className="at-map">
    <svg role="group" aria-label={layer+" geographic map"} viewBox={[(x-180/z)*10,(-y-90/z)*10,3600/z,1800/z].join(" ")}
     onPointerDown={e=>{if(e.target!==e.currentTarget)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current=[e.clientX,e.clientY,x,y];}}
     onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}
     onPointerMove={e=>{if(!drag.current)return;const [a,b,u,v]=drag.current,q=360/z/e.currentTarget.getBoundingClientRect().width;
      move([Math.max(-180,Math.min(180,u+(a-e.clientX)*q)),Math.max(-90,Math.min(90,v+(e.clientY-b)*q)),z]);}}>
     <g pointerEvents="none">
      {lights&&<g style={{filter:"brightness(1.8) contrast(1.05)"}}>
       {frame.tiles.length?frame.tiles.map(t=><image key={t.x+","+t.y} x={t.x*10} y={t.y*10} width={t.size*10} height={t.size*10} href={t.url}/>):<image x={-1800} y={-900} width={3600} height={1800} href={fallback}/>}
      </g>}
      <Geography x={x} y={y} z={z} dark={lights} avoid={sea?list:lights?[]:flows.rows}/>
      {!sea&&!lights&&<RouteLines id={channel.id} z={z}/>}
     </g>
     {sea?list.map(s=><g key={s.i} onClick={()=>select(s.i)} transform={'translate('+s.x*10+' '+(-s.y*10)+') scale('+1/z+') rotate('+(s.track??0)+')'}>
      <title>{s.type+" · "+speed(s.speed)}</title>
      {choice===s.i&&<circle r="34" stroke="white" strokeWidth="4" fill="none"/>}
      <path d={s.track===null||!s.speed?"M-10 -10h20v20h-20Z":"M0 -23L13 14H-13Z"} fill={colors[s.type]} stroke="#08111b" strokeWidth="2"/>
     </g>):!lights&&flows.rows.map((s,i)=><circle key={s.id} cx={s.x*10} cy={-s.y*10} r={(17+Math.sqrt(s.current)*.86)/z} fill={(s.changePct??0)<0?"#ff967e":"#6de5ce"} stroke={i===choice?"white":"#091321"} strokeWidth={4/z} onClick={()=>select(i)}><title>{s.name} · {s.current}</title></circle>)}
    </svg>
    <div className="at-tools">
     <button aria-label="Zoom in" onClick={()=>move([x,y,Math.min(128,z*2)])}>＋</button>
     <button aria-label="Zoom out" onClick={()=>move([x,y,Math.max(1,z/2)])}>−</button>
     <button onClick={()=>move([0,0,1])}>World</button>
     {sea&&<button onClick={()=>move([24,60.5,12])}>Baltic</button>}
    </div>
    <p>{sea?"Baltic coverage · course arrows and stationary or unknown-course squares":lights?"Gap-filled daily radiance · coastlines approximate · display contrast enhanced":"Size shows passages · salmon below prior week · mint flat or higher"}</p>
   </div>
   <aside><b>{sea?list.length+" vessels in view":lights?"Jump to a region":flows.rows.length+" chokepoints"}</b>
    <div>{sea?list.slice(0,100).map(s=><button key={s.i} aria-pressed={choice===s.i} onClick={()=>locate(s.i)}><span>{s.type} · {s.y.toFixed(2)}°N</span><small>{speed(s.speed)}</small></button>):
     lights?presets.map(([name,u,v,q])=><button key={name} onClick={()=>move([u,v,q])}>{name}</button>):
     flows.rows.map((s,i)=><button key={s.id} aria-pressed={choice===i} onClick={()=>locate(i)}><span>{s.name}</span><small>{diff(s.changePct)}</small></button>)}</div>
   </aside>
  </div>
  <article>{lights?<><b>Night lights · {frame.date}</b><p>NASA GIBS · NOAA-20 VIIRS gap-filled, corrected radiance. Requested {auto?requested:"archive"}. Gaps may be filled with earlier observations. Dark areas alone cannot establish an outage.</p><a href="https://viirsland.gsfc.nasa.gov/Products/NASA/BlackMarble.html">NASA Black Marble ↗</a></>:
   sea?<><b>{selected.type} · {speed(selected.speed)} · {selected.y}°N {selected.x}°E</b><p>{new Date(selected.time).toISOString().slice(11,19)} UTC · {ships.length} regional observations. Positions up to 15 minutes old at collection. Newest 100 in view listed. Filters cover selected commercial AIS codes only.</p><a href="https://www.digitraffic.fi/en/marine-traffic/ais/">Fintraffic / digitraffic.fi</a> · <a href={fleet.license}>CC BY 4.0</a> · filtered and rounded</>:
   <><b>{channel.name} · {channel.current} passages vs {channel.prior} last week · {diff(channel.changePct)}</b><p>{channel.tankers} tankers · {channel.containers} container ships. Counts represent transits, not cargo volumes or unique vessels.</p><a href={transits.url}>IMF PortWatch ↗</a></>}
  </article>
  {!sea&&!lights&&<TradeStudy key={channel.id} id={channel.id} name={channel.name}/>}
 </>;
}
