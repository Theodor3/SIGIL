import { useMemo, useState } from "react";
import type { Panel } from "../../lib/relationshipMath";
import { rolling } from "../../lib/relationshipMath";
import { caption, day, fmt, shortDate, tint } from "./display";
import type { Measure } from "./display";

export function Rolling({panel, a, b, measure, span, end, setEnd}: {
  panel:Panel; a:number; b:number; measure:Measure; span:number; end:number; setEnd:(n:number)=>void
}) {
  const [hover,setHover]=useState<number|null>(null);
  const points=useMemo(()=>rolling(panel,a,b,span),[panel,a,b,span]);
  const chart=useMemo(()=>{
    const values=points.map(p=>p[measure]).filter((x):x is number=>x!==null);
    const low=values.length ? Math.min(...values) : 0;
    const high=values.length ? Math.max(...values) : 0;
    const range=Math.max(1e-12,high-low);
    const step=Math.pow(10,Math.floor(Math.log10(range/4)));
    const unit=([1,2,2.5,5,10].find(k=>4*k*step>=range)??10)*step;
    let floor=Math.floor(low/unit)*unit,ceil=Math.ceil(high/unit)*unit;
    if (ceil-floor<1e-10) {const pad=Math.abs(high)*.2||.01;floor=low-pad;ceil=high+pad;}
    if (measure==="r") {floor=Math.max(-1,floor);ceil=Math.min(1,ceil);}
    const y=(v:number)=>100-100*(v-floor)/(ceil-floor);
    const x=(i:number)=>100*i/Math.max(1,points.length-1);
    let line="",area="",open=false,first=0;
    for (let i=0;i<points.length;i++) {
      const v=points[i][measure];
      if (v!==null) {
        const cmd=(open?"L":"M")+x(i).toFixed(3)+" "+y(v).toFixed(3);
        if (!open) first=i;
        line+=cmd; area+=cmd; open=true;
      }
      if (open && (i===points.length-1 || points[i+1][measure]===null)) {
        area+="L"+x(i)+" 100 L"+x(first)+" 100Z"; open=false;
      }
    }
    return {line,area,y,x,low,high,ceil,floor};
  },[points,measure]);
  const i=Math.min(points.length-1,hover??(end-span));
  const active=points[i],value=active[measure], left=chart.x(i);
  const at=(node:HTMLElement,x:number)=>{
    const box=node.getBoundingClientRect();
    return Math.max(0,Math.min(points.length-1,Math.round((x-box.left)/box.width*(points.length-1))));
  };
  const selected=points[end-span][measure],prev=points[end-span-span]?.[measure]??null;
  const delta=selected!==null && prev!==null ? selected-prev : null;
  return <section className="rel-card rel-rolling" aria-label="Rolling history">
    <div className="rel-heading"><h2>Rolling {caption(measure).toLowerCase()}</h2>
      <span className="rel-key">{panel.symbols[a]} / {panel.symbols[b]}</span></div>
    <div className="rel-now">
      <strong className={tint(value)}>{fmt(value)}</strong>
      <div><b>{day(active.date)}</b><div>{span} sessions · {measure==="r"?"same day":"pp² per day"}</div></div>
    </div>
    <div className="rel-plot" onPointerMove={e=>{if(e.pointerType==="mouse")setHover(at(e.currentTarget,e.clientX))}}
      onPointerLeave={()=>setHover(null)} onClick={e=>setEnd(span+at(e.currentTarget,e.clientX))}>
      {[0,1,2,3,4].map(k=>{
        const v=chart.ceil-(chart.ceil-chart.floor)*k/4;
        return <div key={k} className="rel-gridline" style={{top:k*25+"%"}}><span>{Math.abs(v)<1e-12 ? "0" : fmt(v,chart.ceil-chart.floor<.1?3:2)}</span></div>;
      })}
      {chart.floor<0 && chart.ceil>0 && <div className="rel-zero" style={{top:chart.y(0)+"%"}}/>}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
        aria-label={caption(measure)+" of daily returns over "+span+" sessions. "+(chart.line?"Low "+fmt(chart.low)+", high "+fmt(chart.high):"No estimate")}>
        <defs><linearGradient id="rel-wash" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4bd9c3" stopOpacity=".34"/><stop offset="100%" stopColor="#4bd9c3" stopOpacity=".02"/>
        </linearGradient></defs>
        <path d={chart.area} fill="url(#rel-wash)"/>
        <path d={chart.line} vectorEffect="non-scaling-stroke" stroke="#66e3ce" strokeWidth="1.6" fill="none" strokeLinejoin="round" />
      </svg>
      {!chart.line && <div className="rel-empty">No variation in this pair</div>}
      <div className="rel-cursor" style={{left:left+"%"}}>{value!==null && <i style={{top:chart.y(value)+"%"}}/>}</div>
      <div className="rel-ticks">{(points.length===1?[0]:points.length<150?[0,1]:[0,.25,.5,.75,1]).map(x=><span key={x}>{points.length<150?day(points[Math.round(x*(points.length-1))].date):shortDate(points[Math.round(x*(points.length-1))].date)}</span>)}</div>
    </div>
    <div className="rel-replay"><span>As of</span><input type="range" min={span} max={panel.dates.length} value={end}
      aria-label="Matrix and chart end session" aria-valuetext={day(panel.dates[end-1])}
      onChange={e=>{setHover(null);setEnd(Number(e.target.value))}}/>
      <button disabled={end===panel.dates.length} onClick={()=>setEnd(panel.dates.length)}>Latest</button></div>
    <div className="rel-note">{delta===null?"No prior complete window for comparison.":<>
      <span className={tint(delta)}>{fmt(delta)}</span> vs. the previous {span} sessions · {fmt(prev)} to {fmt(selected)}
    </>}</div>
  </section>;
}
