import { useMemo, useState } from "react";
import { pair, scan } from "../../lib/relationshipMath";
import type { LagMatch, Panel, Stats } from "../../lib/relationshipMath";
import { stress } from "../../lib/relationshipNull";
import { day, direction, fmt, strength, tint, verdict } from "./display";
import { Universe } from "./Universe";

function LagChart({panel,a,match,split,limit,cutoff}:{
  panel:Panel; a:number; match:LagMatch; split:number; limit:number; cutoff:number|null
}) {
  const [over,setOver]=useState<number|null>(null);
  const b=match.peer, first=panel.symbols[a], second=panel.symbols[b];
  const series=useMemo(()=>Array.from({length:2*limit+1},(_,i)=>{
    const k=i-limit;
    return {k,...pair(panel,a,b,k,0,split)};
  }),[panel,a,b,limit,split]);
  const same=pair(panel,a,b,0,split);
  const selected=match.train.r===null ? null : match.lag;
  const cursor=over??selected;
  const point=cursor===null?null:series[limit+cursor];
  const scale=Math.max(.01,...series.map(s=>s.k===0?0:Math.abs(s.r??0)));
  const label=verdict(match,cutoff);
  const bins=[{name:"Training",s:match.train},{name:"Held out",s:match.test},{name:"Same day¹",s:same}];
  return <div className="rel-laggrid">
    <div>
      <div className="rel-heading">
        <h3>Training correlation by delay</h3>
        <span className="rel-key">{first} / {second}</span>
      </div>
      <div className="rel-bars" role="group" aria-label="Lag profile" onPointerLeave={()=>setOver(null)} onBlur={()=>setOver(null)}>
        <span className="rel-upper">{fmt(scale,2)}</span><span className="rel-lower">{fmt(-scale,2)}</span>
        {series.map(s=>{
          const up=(s.r??0)>=0;
          return s.k===0 ? <span key={0} className="rel-mid" title="Same session excluded"/> :
          <button key={s.k} type="button" aria-label={direction(first,second,s.k)+", training correlation "+fmt(s.r)}
            aria-pressed={s.k===selected} className={tint(s.r)+(cursor===s.k?" rel-hover":"")}
            onFocus={()=>setOver(s.k)} onPointerEnter={()=>setOver(s.k)} onClick={()=>setOver(s.k)}>
            {s.r!==null&&<i style={{height:Math.max(.6,Math.abs(s.r)*49/scale)+"%",[up?"bottom":"top"]:"50%"}}/>}
          </button>;
        })}
        {selected===null&&<div className="rel-empty">No estimable lag</div>}
      </div>
      <div className="rel-delay-axis"><span>−{limit} · {second} earlier</span><span>{first} earlier · +{limit}</span></div>
      <div className="rel-detail rel-probe">{point?<>
        <b>{direction(first,second,point.k)}</b><span>r {fmt(point.r)}</span><span>Cov {fmt(point.cov)} pp²</span><span>n {point.n}</span>
      </>:"No variation in the training pairs."}</div>
      <p className="rel-note">Hover or tap to inspect each training lag. The outlined bar is the training pick. The center gap excludes the same session.</p>
    </div>
    <div className="rel-result">
      <div className="rel-heading"><h3>{selected===null?"No estimated delay":direction(first,second,selected)}</h3>
        <span className={"rel-verdict "+(label==="Sign reversed"?"loss":label==="Above threshold"?"gain":"neutral")}>{label}</span></div>
      <table><thead><tr><th>Sample</th><th>r</th><th>Cov · pp²</th><th>Pairs</th></tr></thead>
        <tbody>{bins.map(({name,s})=><tr key={name}><th>{name}</th><td className={tint(s.r)}>{fmt(s.r)}</td>
          <td>{selected===null && name==="Training"?"—":fmt(s.cov)}</td><td>{selected===null&&name!=="Same day¹"?"—":s.n}</td></tr>)}</tbody>
      </table>
      <p className="rel-note">¹ Same-session returns in the later period. The arrow shows timing. Its direction says nothing about causation.</p>
    </div>
  </div>;
}

function Network({panel,a,b,matches,select,baseline,contemporaneous}:{
  panel:Panel; a:number; b:number; matches:LagMatch[]; select:(i:number)=>void; baseline:Stats[]; contemporaneous:Stats[]
}) {
  const left=matches.filter(m=>m.lag<0 && m.train.r!==null).slice(0,3);
  const right=matches.filter(m=>m.lag>0 && m.train.r!==null).slice(0,3);
  const name=panel.symbols[a];
  const middle=matches.filter(m=>contemporaneous[m.peer].r!==null)
    .sort((m,n)=>strength(contemporaneous[n.peer])-strength(contemporaneous[m.peer])||m.peer-n.peer).slice(0,3);
  function side(group:LagMatch[],before:boolean) {
    return <div className="rel-neighbors">
      <h3>{before?"Before "+name:"After "+name}</h3>
      {group.length===0&&<small>No training picks</small>}
      {group.map(m=><button key={m.peer} onClick={()=>select(m.peer)} aria-pressed={b===m.peer}>
        <b>{panel.symbols[m.peer]}</b><span>{Math.abs(m.lag)} s</span>
        <span className={tint(m.test.r)}>{fmt(m.test.r)}</span>
      </button>)}
    </div>;
  }
  return <div className="rel-network">
    {side(left,true)}
    <div className="rel-bridge">
      <svg viewBox="0 0 100 180" preserveAspectRatio="none" aria-hidden="true">{left.map((m,i)=>
        <path key={m.peer} d={"M0 "+(30+i*60)+" C55 "+(30+i*60)+" 45 90 100 90"} className={tint(m.test.r)}/>)}</svg>
      <div><small>FOCUS</small><strong>{name}</strong></div>
      <svg viewBox="0 0 100 180" preserveAspectRatio="none" aria-hidden="true">{right.map((m,i)=>
        <path key={m.peer} d={"M0 90 C55 90 45 "+(30+i*60)+" 100 "+(30+i*60)} className={tint(m.test.r)}/>)}</svg>
    </div>
    {side(right,false)}
    <div className="rel-concurrent"><b>Same session</b>{middle.length?middle.map(m=><button key={m.peer} onClick={()=>select(m.peer)} aria-pressed={b===m.peer}>
      {panel.symbols[m.peer]} <span className={tint(baseline[m.peer].r)}>{fmt(baseline[m.peer].r)}</span>
    </button>):<span>No estimates</span>}</div>
  </div>;
}

export function Scanner({panel,a,b,choose}:{panel:Panel;a:number;b:number;choose:(i:number,j:number)=>void}) {
  function select(j:number) {
    choose(a,j);
    document.querySelector(".rel-laggrid")?.scrollIntoView({block:"center"});
  }
  const split=Math.floor(panel.dates.length*.7), size=panel.dates.length-split;
  const limits=[5,20,60,90].filter(k=>k<=size-12);
  const [limit,setLimit]=useState(size>=80?20:5);
  const [all,setAll]=useState(false);
  const [filter,setFilter]=useState("all");
  const rows=useMemo(()=>scan(panel,a,limit,split).sort((l,r)=>strength(r.train)-strength(l.train)||l.peer-r.peer),[panel,a,limit,split]);
  const {cutoff,shifts}=useMemo(()=>stress(panel,a,split,limit,rows),[panel,a,split,limit,rows]);
  const baseline=useMemo(()=>panel.symbols.map((_,j)=>pair(panel,a,j,0,split)),[panel,a,split]);
  const contemporaneous=useMemo(()=>panel.symbols.map((_,j)=>pair(panel,a,j,0,0,split)),[panel,a,split]);
  const match=rows.find(m=>m.peer===b)!;
  const above=rows.filter(row=>verdict(row,cutoff)==="Above threshold").length;
  const filtered=rows.filter(m=>filter==="all" || (filter==="reversed"?verdict(m,cutoff)==="Sign reversed":
    filter==="above"?verdict(m,cutoff)==="Above threshold":m.train.r!==null && (filter==="before"?m.lag<0:m.lag>0)));
  function exportScan(){
    const file={focus:panel.symbols[a],maxLag:limit,returns:"daily percentage points",covariance:"sample pp^2",
      rule:"Positive lag compares focus[t] with peer[t+lag]. Select |r| on training only. Retrospective research.",
      training:[panel.dates[0],panel.dates[split-1]],heldOut:[panel.dates[split],panel.dates[panel.dates.length-1]],
      focusShift95:cutoff,shifts,rows:rows.map(m=>({peer:panel.symbols[m.peer],lag:m.train.r===null?null:m.lag,
        train:m.train.r===null?null:m.train,test:m.train.r===null?null:m.test,sameDayTest:baseline[m.peer],status:verdict(m,cutoff)}))};
    const url=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)],{type:"application/json"}));
    const link=document.createElement("a");link.download="Sigil-"+file.focus+"-lags.json";link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  return <>
    <section className="rel-card" aria-label="Lead-lag scanner">
      <div className="rel-heading"><div><h2>Lead–lag scanner</h2>
        <p className="rel-note">Does a move in one ticker tend to come first?</p></div>
        <label className="rel-limits">Search
          <select aria-label="Search range" value={limit} onChange={e=>setLimit(Number(e.target.value))}>{limits.map(k=><option key={k} value={k}>±{k} sessions</option>)}</select>
        </label>
      </div>
      <div className="rel-split"><span>Training · 70% · through {day(panel.dates[split-1])}</span><span>Held out · 30% · from {day(panel.dates[split])}</span></div>
      <LagChart key={[a,b,limit].join("-")} panel={panel} a={a} match={match} limit={limit} split={split} cutoff={cutoff}/>
      <div className="rel-benchmark">
        <b>{cutoff===null?"Chance check unavailable":above+" of "+rows.length+" clear the chance check"}</b>
        <span>{cutoff===null?(size-2*limit-1<39?"Too few distinct shifts. Use more history or a shorter search range.":"A required correlation is missing."): "Same sign and held-out |r| above "+cutoff.toFixed(4)+", the 95th percentile of the strongest peer match across "+shifts+" time shifts."} {(rows.length*limit*2).toLocaleString("en-US")} candidate delays for {panel.symbols[a]}. Repeated searches can still find coincidences.</span>
      </div>
      <Universe key={limit} {...{panel,split,limit,a,b,choose}}/>
    </section>
    <section className="rel-card" aria-label="Relationship map">
      <div className="rel-heading"><h2>Relationship map</h2><button className="rel-link" onClick={exportScan}>Export scan ↓</button></div>
      <p className="rel-note">Up to three strongest training picks per side. Numbers show held-out r and delays in sessions (s). Same-session peers use training rank too. Select a ticker to change the pair above.</p>
      <Network panel={panel} a={a} b={b} matches={rows} select={select} baseline={baseline} contemporaneous={contemporaneous}/>
      <div className="rel-heading"><h3>All peers · ranked by training |r|</h3>
        <select aria-label="Filter peers" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">All relationships</option><option value="before">Before {panel.symbols[a]}</option>
          <option value="after">After {panel.symbols[a]}</option><option value="reversed">Sign reversed</option>
          <option value="above">Above threshold</option></select>
      </div>
      <div className="rel-tablewrap"><table className="rel-ranks"><thead><tr><th>Earlier → later</th><th>Train r</th><th>Held-out r</th><th>Same day r</th><th>Held-out pairs</th><th>Result</th></tr></thead>
        <tbody>{filtered.slice(0,all?undefined:8).map(m=><tr key={m.peer} className={m.peer===b?"rel-picked":""}>
          <th><button onClick={()=>select(m.peer)} aria-pressed={m.peer===b}>{m.train.r===null?panel.symbols[m.peer]+" · no lag":direction(panel.symbols[a],panel.symbols[m.peer],m.lag)}</button></th>
          <td>{fmt(m.train.r)}</td><td className={tint(m.test.r)}>{fmt(m.test.r)}</td><td>{fmt(baseline[m.peer].r)}</td>
          <td>{m.test.n||"—"}</td><td>{verdict(m,cutoff)}</td>
        </tr>)}</tbody>
      </table></div>
      {!filtered.length&&<p className="rel-note">No peers match this filter.</p>}
      {filtered.length>8 && <button className="rel-link rel-more" onClick={()=>setAll(!all)}>{all?"Show fewer":"Show all "+filtered.length+" peers"}</button>}
    </section>
  </>;
}
