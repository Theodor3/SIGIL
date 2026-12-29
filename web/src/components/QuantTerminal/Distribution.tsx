import { useState } from "react";
import { count, pct, price, signed, modelNames } from "./scenario";
import type { SimulationInput, SimulationResult } from "./simulation";

export type Run = {input: SimulationInput; result: SimulationResult};
type Band = SimulationResult["bands"][number];
type Bound = Exclude<keyof Band,"step">;

function Fan({run, pin, indexed}: {run:Run; pin: Run | null; indexed:boolean}) {
  const { bands, samples } = run.result;
  const { sessions, target, barrier, logShock, shockStep, spot } = run.input;
  const [at, setAt] = useState<number | null>(null);
  const [lines, setLines] = useState(true);
  const b = bands[Math.min(sessions,at ?? sessions)];
  const comp = pin?.result.bands;
  const prices = [...bands.flatMap(row => [row.p05,row.p95]), target, barrier,
    ...comp?.map(row => row.p50) ?? [], ...(lines ? samples.flat() : [])];
  const low = Math.min(...prices), high = Math.max(...prices);
  const span = Math.max(high-low,spot*.01);
  const min = Math.max(0,low - span*.08), max = high + span*.08;
  const x = (step:number) => step/sessions * 1000;
  const y = (price:number) => 300 * (max-price)/(max-min);
  const xy = (i:number, p:number) => x(i).toFixed(2)+","+y(p).toFixed(2);
  const path = (data:Band[],key:Bound) => data.map(row=>xy(row.step,row[key])).join(" ");
  const area = (upper:Bound,lower:Bound) => path(bands,upper)+" "+path([...bands].reverse(),lower);
  const fmt = (value:number) => price(value,indexed);
  return <>
    <div className="qt-row qt-legend">
      <div><i className="qt-swatch qt-inner"/>25–75% <i className="qt-swatch qt-outer"/>5–95% <i className="qt-swatch qt-med"/>Median
        {comp && <><i className="qt-swatch qt-comp"/>Pinned</>}</div>
      <button type="button" aria-pressed={lines} onClick={()=>setLines(!lines)}>10 paths</button>
    </div>
    <div className="qt-fan" onPointerMove={e=>{
      const rect=e.currentTarget.getBoundingClientRect();
      setAt(Math.round(Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*sessions));
    }} onPointerLeave={e=>{if(e.pointerType==="mouse")setAt(null)}}>
      {[0,.25,.5,.75,1].map(k=><div key={k} className="qt-rule" style={{top:k*100+"%"}}>
        <span>{fmt(max-(max-min)*k)}</span>
      </div>)}
      <svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={area("p95","p05")} fill="#2965ac" opacity=".28"/>
        <polygon points={area("p75","p25")} fill="#4c96e4" opacity=".38"/>
        {lines && samples.map((sample,i)=><polyline key={i} points={sample.map((p,j)=>xy(j,p)).join(" ")}
            stroke="#9ccaff" opacity=".38" strokeWidth="1"/>)}
        <line x1={0} x2={1000} y1={y(target)} y2={y(target)} stroke="var(--up)" strokeDasharray="5 4"/>
        <line x1={0} x2={1000} y1={y(barrier)} y2={y(barrier)} stroke="var(--down)" strokeDasharray="5 4"/>
        {logShock!==0 && <line x1={x(shockStep)} x2={x(shockStep)} y1={0} y2={300} stroke="var(--gold)" strokeDasharray="2 3"/>}
        {comp && <polyline points={path(comp,"p50")} stroke="var(--gold)" strokeDasharray="6 4" strokeWidth={2}/>}
        <polyline points={path(bands,"p50")} stroke="#ecf6ff" strokeWidth={2.2}/>
        <line x1={x(b.step)} x2={x(b.step)} y1={0} y2={300} stroke="var(--blue)" opacity=".7"/>
      </svg>
      <i className="qt-dot" style={{left:x(b.step)/10+"%",top:y(b.p50)/3+"%"}}/>
      <input type="range" min={0} max={sessions} value={b.step} aria-label="Inspect simulation session"
        aria-valuetext={"Session "+b.step+", median "+fmt(b.p50)} onChange={e=>setAt(+e.target.value)}/>
      <div className="qt-axis">{[0,.2,.4,.6,.8,1].map(n=><span key={n}>{n===0?"Start":"+"+Math.round(n*sessions)}</span>)}</div>
    </div>
    <div className="qt-readout"><b>Day {b.step}</b>
      <span>P05 <strong>{fmt(b.p05)}</strong></span><span>Median <strong>{fmt(b.p50)}</strong></span>
      <span>P95 <strong>{fmt(b.p95)}</strong></span></div>
  </>;
}

function Histogram({run,indexed}:{run:Run;indexed:boolean}){
  const [at,setAt]=useState<number|null>(null);
  const bins=run.result.histogram;
  const largest=Math.max(...bins.map(b=>b.count));
  const bin=at===null?undefined:bins[at];
  const fmt=(x:number)=>price(x,indexed);
  const breakEven=run.input.spot*(1+run.input.costBps/10000);
  return <div className="qt-hist">
    <div className="qt-row"><h3>Terminal distribution</h3>
      {bin?<span>{fmt(bin.low)} – {fmt(bin.high)} · {pct(bin.count/run.input.paths)}</span>:
      <span>Break-even {fmt(breakEven)}</span>}</div>
    <div className="qt-bars" onPointerLeave={()=>setAt(null)}>
      {bins.map((v,i)=><button key={i} type="button" aria-label={fmt(v.low)+" to "+fmt(v.high)+", "+count(v.count)+" paths"}
        onPointerEnter={()=>setAt(i)} onFocus={()=>setAt(i)} onBlur={()=>setAt(null)} onClick={()=>setAt(i)}>
        <i style={{height:100*v.count/largest+"%",background:v.high<breakEven?"var(--down)":v.low>breakEven?"var(--up)":"var(--gold)"}}/>
      </button>)}
    </div>
    <div className="qt-row qt-mono"><span>{fmt(bins[0].low)}</span>
      <span>{count(run.input.paths)} paths</span><span>{fmt(bins[bins.length-1].high)}</span></div>
  </div>;
}

export default function Distribution({run,pin,indexed}:{run:Run;pin:Run|null;indexed:boolean}){
  const {input:p,result:r}=run;
  const fmt=(x:number)=>price(x,indexed);
  return <>
    <div className="qt-stats" aria-live="polite">
      <div><small>Mean finish</small><b>{fmt(r.mean)}</b><small>{signed(100*(r.mean/p.spot-1),2)}% gross</small></div>
      <div><small>Chance of gain</small><b>{pct(r.probProfit)}</b><small>{p.costBps} bp cost</small></div>
      <div><small>Finish above</small><b className="qt-up">{pct(r.probAbove)}</b><small>{fmt(p.target)} target</small></div>
      <div><small>Touch or below</small><b className="qt-down">{pct(r.probTouch)}</b><small>{fmt(p.barrier)} barrier</small></div>
    </div>
    {pin && <p className="qt-pinned">vs pinned {modelNames[pin.input.model]} · {signed(r.mean-pin.result.mean,2)} mean price change · {signed(100*(r.probProfit-pin.result.probProfit),2)} pp profit probability</p>}
    <Fan run={run} pin={pin} indexed={indexed}/>
    <Histogram run={run} indexed={indexed}/>
    <p className="qt-caption">Simulation error (1 SE) · {fmt(r.meanSE)} mean · {(100*r.profitSE).toFixed(2)} pp profit probability. Barrier checks use closes only. Even 0% and 100% describe just this sample.</p>
  </>;
}
