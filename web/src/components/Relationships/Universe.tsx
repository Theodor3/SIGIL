import { useEffect, useState } from "react";
import { scan } from "../../lib/relationshipMath";
import type { Panel } from "../../lib/relationshipMath";
import { direction, fmt } from "./display";

type Dot = { a:number; b:number; lag:number; x:number; y:number };

function median(values:number[]) {
  if (!values.length) return null;
  const sorted=values.sort((a,b)=>a-b);
  return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
}

/** Work in small batches so changing a setting can cancel a broad scan. */
export function Universe({panel,split,limit,a,b,choose}:{
  panel:Panel;split:number;limit:number;a:number;b:number;choose:(i:number,j:number)=>void
}) {
  const [points,setPoints]=useState<Dot[]|null>(null);
  const [over,inspect]=useState<Dot|null>(null);
  const {symbols}=panel;
  const count=symbols.length*(symbols.length-1)/2;
  useEffect(()=>{
    let i=0, timer:number;
    const found:Dot[]=[];
    function step(){
      const until=performance.now()+10;
      do {
        // Score each unordered pair once, keeping the earlier column as focus.
        const slice={...panel,symbols:symbols.slice(i),returns:panel.returns.slice(i)};
        for (const m of scan(slice,0,limit,split)) {
          if (m.train.r!==null&&m.test.r!==null)found.push({a:i,b:i+m.peer,lag:m.lag,x:m.train.r,y:m.test.r});
        }
        i++;
      } while(i<symbols.length-1&&performance.now()<until);
      if(i<symbols.length-1)timer=window.setTimeout(step,0);
      else setPoints(found);
    }
    timer=window.setTimeout(step,0);
    return ()=>clearTimeout(timer);
  },[panel,symbols,limit,split]);
  if (!points) return <p role="status" className="rel-note">Checking {count} pairs…</p>;
  if (!points.length) return <p className="rel-note">No pair has a measurable correlation in both periods.</p>;
  const scale=Math.ceil(Math.max(.04,...points.map(p=>Math.max(Math.abs(p.x),Math.abs(p.y))))*20)/20;
  const pos=(v:number)=>50+v*50/scale;
  const selected=points.find(p=>(p.a===a&&p.b===b)||(p.a===b&&p.b===a));
  const active=over??selected;
  const flips=points.filter(p=>p.x*p.y<0).length, kept=points.filter(p=>p.x*p.y>0).length;
  const train=median(points.map(p=>Math.abs(p.x))), test=median(points.map(p=>Math.abs(p.y)));
  const nearest=(node:HTMLElement,x:number,y:number)=>{
    const rect=node.getBoundingClientRect();
    const dist=(p:Dot)=>Math.hypot(pos(p.x)/100*rect.width+rect.left-x,pos(-p.y)/100*rect.height+rect.top-y);
    const near=points.reduce((best,p)=>dist(p)<dist(best)?p:best);
    return dist(near)<24?near:null;
  };
  return <div className="rel-universe">
    <div>
      <h3>Did the relationship hold up?</h3>
      <div className="rel-cloud" onPointerMove={e=>{if(e.pointerType==="mouse")inspect(nearest(e.currentTarget,e.clientX,e.clientY))}}
        onPointerLeave={()=>inspect(null)}
        onClick={e=>{const p=nearest(e.currentTarget,e.clientX,e.clientY);if(p){inspect(null);choose(p.a,p.b)}}}>
        <div className="rel-quadrant"/><div className="rel-quadrant"/>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={"Training vs later correlation for "+points.length+" pairs, "+flips+" reversed sign"}>
          <path d="M0 100 L100 0" vectorEffect="non-scaling-stroke" stroke="#657690" strokeDasharray="4 4"/>
          {points.map(p=><path key={p.a+"-"+p.b} d={"M"+pos(p.x)+" "+pos(-p.y)+"h.0001"} fill="none" strokeLinecap="round"
            vectorEffect="non-scaling-stroke" strokeWidth="5" stroke={p.x*p.y<0?"#ff997f":p.x*p.y>0?"#6be4cc":"#97a7bc"} opacity=".72"/>)}
        </svg>
        {active&&<i style={{left:pos(active.x)+"%",top:pos(-active.y)+"%"}}/>}
        <span className="rel-y-top">{fmt(scale,2)}</span><span className="rel-y-axis">Later r</span><span className="rel-y-end">{fmt(-scale,2)}</span>
        <div className="rel-ticks"><span>{fmt(-scale,2)}</span><span>Training r</span><span>{fmt(scale,2)}</span></div>
      </div>
      <div className="rel-detail rel-probe">{active?<><b>{direction(symbols[active.a],symbols[active.b],active.lag)}</b>
        <span>Train {fmt(active.x)}</span><span>Later {fmt(active.y)}</span></>:"Select a dot to inspect a pair."}</div>
    </div>
    <div className="rel-counts">
      <h3>All {count.toLocaleString("en-US")} pairs · ±{limit} sessions</h3>
      <p className="rel-note">Median absolute correlation</p>
      <strong>{train?.toFixed(3)} <span>→</span> {test?.toFixed(3)}</strong>
      <div className="rel-distribution"><i style={{width:100*kept/count+"%"}}/><i style={{width:100*flips/count+"%"}}/></div>
      <div className="rel-detail"><span className="gain">{kept} kept sign</span><span className="loss">{flips} flipped</span></div>
      {count>kept+flips&&<p className="rel-note">{count-kept-flips} with zero or missing direction.</p>}
      <p className="rel-note">Each dot is one pair at its training pick. The dashed line marks an unchanged correlation. Click a dot or choose a pair below. Inspecting later results makes this exploratory.</p>
      <select aria-label="Inspect a pair" value={selected?selected.a+"-"+selected.b:""} onChange={e=>{
        const p=points.find(item=>item.a+"-"+item.b===e.target.value);
        if(p){inspect(null);choose(p.a,p.b)}
      }}>
        <option value="" disabled>Inspect a pair</option>
        {points.map(p=><option key={p.a+"-"+p.b} value={p.a+"-"+p.b}>{symbols[p.a]} / {symbols[p.b]}</option>)}
      </select>
    </div>
  </div>;
}
