import {Link,useSearchParams} from "react-router-dom";
import {useAtlas} from "./useAtlas";
import Outages from "./Outages";
import Atlas,{Reactions,menu} from "./Atlas";
import {useState} from "react";
import snapshot from "./hazards.json";
import "./exposure.css";

type EventRow={id:string;kind:string};
const date=(t:number)=>new Date(t).toISOString().slice(0,16).replace("T"," ");
const url=(e:EventRow)=>(e.kind==="quake"?"https://earthquake.usgs.gov/earthquakes/eventpage/":"https://eonet.gsfc.nasa.gov/api/v3/events/")+encodeURIComponent(e.id);

export default function Exposure(){
  const [params,setParams]=useSearchParams();
  const layer=menu.flatMap(([, ...items])=>items).find(s=>s===params.get("layer"))??"Connections";
  function changeLayer(value:string){
    const next=new URLSearchParams(params);
    next.set("layer",value);next.delete("mode");setParams(next,{replace:true});
  }
  const [issuer,link]=useState({symbol:"US",version:0});
  const [auto,toggle]=useState(true);
  const feed=useAtlas("connections",auto);
  const data=feed.data??snapshot;
  const {events,hits,end,latest,assets}=data;
  const [radius,setRadius]=useState(50);
  const [fuel,setFuel]=useState("");
  const [focus,setFocus]=useState("");
  const filtered=hits.filter(h=>h.distance<=radius&&(!fuel||fuel===h.fuel));
  const groups=events.map(e=>({...e,rows:filtered.filter(h=>h.event===e.id)}))
    .filter(e=>e.rows.length).sort((a,b)=>b.rows.length-a.rows.length||b.time-a.time);
  const active=groups.find(g=>g.id===focus)??groups[0];
  const lag=latest===null?null:Math.floor((end-latest)/3600000);
  return <section className="hz">
    <span className="mx-label">Research / Geography</span>
    <h2>Market atlas</h2>
    <button aria-pressed={auto} onClick={()=>toggle(!auto)}>{auto?"Use archive":"Resume updates"}</button> {layer==="Connections"&&<><span role="status">{feed.status}</span><p>Week ending {date(end)} UTC · {assets.toLocaleString("en-US")} WRI records</p></>}
    <Link to="/experiments?kind=Map">All study maps ↗</Link>
    <Atlas layer={layer} changeLayer={changeLayer} showIssuer={s=>{link({symbol:s,version:issuer.version+1});document.getElementById("expanded-outages")?.scrollIntoView();}} auto={auto} data={data} events={groups.map(g=>g.id)} onEvent={setFocus} event={active?.id} ids={active?.rows.map(r=>r.id)??[]}/>
    {layer==="Connections"&&<><h3>Plants near hazards</h3>
    <div className="hz-controls">
      <label>Radius <b>{radius} km</b><input aria-label="Radius" type="range" min="5" max="50" step="5" value={radius} onChange={e=>setRadius(+e.target.value)}/></label>
      <label>Fuel <select value={fuel} onChange={e=>setFuel(e.target.value)}>
        <option value="">All fuels</option>
        {Array.from(new Set(hits.map(h=>h.fuel))).sort().map(f=><option key={f}>{f}</option>)}
      </select></label>
      <button onClick={()=>{setRadius(50);setFuel("");setFocus("")}}>Reset</button>
    </div>
    <div className="hz-stats" aria-live="polite">
      <div><strong>{new Set(filtered.map(h=>h.id)).size}</strong>Distinct plants</div>
      <div><strong>{groups.length} / {events.length}</strong>Events with matches</div>
      <div><strong>{filtered.length}</strong>Event–plant pairs</div>
    </div>
    <p className="hz-note">Outages unknown · No trading signal · {lag===null?"NASA point data missing":"Latest NASA point "+lag+"h before cutoff"+(lag>24?" (stale)":"")}</p>
    {!active?<p role="status">No nearby records match these filters. Try a wider radius.</p>:
    <div className="hz-grid">
      <div><h3>Events by plant count</h3>
        {groups.map(g=><button key={g.id} className="hz-event" aria-pressed={active.id===g.id} onClick={()=>setFocus(g.id)}>
          <span>{g.title}</span><b>{g.rows.length}</b>
          <i style={{width:100*g.rows.length/groups[0].rows.length+"%"}}/>
        </button>)}
      </div>
      <div><h3>{active.title}</h3>
        <a href={url(active)} target="_blank" rel="noreferrer">{date(active.time)} UTC · {active.kind==="quake"?"USGS":"NASA"} ↗</a>
        <p>Distance from event point · km</p>
        {active.rows.map(h=><div className="hz-row" key={h.id}>
          <span>{h.name}<small>{h.country} · {h.fuel} · {h.id}</small></span>
          <span className="hz-bar"><i style={{width:100*h.distance/radius+"%"}}/></span>
          <b>{h.distance.toFixed(1)}</b>
        </div>)}
      </div>
    </div>}
    </>}<Outages key={issuer.version} initial={issuer.symbol}/>
    <details><summary>Original Chamera comparisons · overlaps the expanded sample</summary><Reactions/></details>
    <details><summary>Coverage and sources</summary>
      <p>USGS earthquakes M5+ and the latest point for each open NASA EONET wildfire, severe storm or volcano within the window. Surface distance excludes depth, shaking and storm footprint. Repeated plants count once in the total. This snapshot cannot establish historical availability or operating status.</p>
      <a href="https://github.com/wri/global-power-plant-database">World Resources Institute and partners · Global Power Plant Database</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · Filtered and matched by Sigil.
      {Object.entries(snapshot.inputs).map(([name,s])=><p key={name}><a href={s.url}>{name} ↗</a> · Archive SHA-256 {s.sha256}</p>)}
    </details>
  </section>;
}
