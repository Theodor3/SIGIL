import { useMemo, useState, type CSSProperties } from "react";
import type { BookEvent } from "./book";
import { pressureStudy, type PressureHorizon, type PressureSample } from "./pressure";
import { count, pct, signed } from "./scenario";
import FlowForecast from "./FlowForecast";
import "./pressure.css";

const samples = {earlier:"First half", later:"Second half", all:"Both halves"};
type Split = keyof typeof samples;
const bp = (n:number|null) => n===null?"—":signed(n,2)+" bp";
function tone(n:number|null){return !n?"":n>0?"qt-up":"qt-down"}

function CostBreakdown({sample:s}:{sample:PressureSample}){
  const limit=Math.max(.01,...[s.grossBps,s.costBps,s.netBps].map(n=>Math.abs(n??0)));
  const rows:[string,number|null][]=[
    ["Midpoint move",s.grossBps],["Crossing costs",s.costBps===null?null:-s.costBps],["After spreads",s.netBps],
  ];
  return <div className="qt-signal-cost">
    <h3>What survives the spread?</h3>
    <p>{s.hits} correct directions in {s.signals} signals · {s.signalFlat} unchanged</p>
    {rows.map(([label,v])=><div className="qt-cost-line" key={label}>
      <span>{label}</span>
      <div className="qt-diverge">
        {v!==null&&v!==0&&<i style={{width:50*Math.abs(v)/limit+"%",[v>0?"left":"right"]:"50%"}} className={tone(v)}/>}
      </div>
      <b className={tone(v)}>{bp(v)}</b>
    </div>)}
    <p>{s.netBps===null?"No completed signals yet. Advance the replay or use a longer tape.":
      s.grossBps!>0&&s.netBps<=0?"The direction helped, but crossing both spreads erased the gain.":
      s.netBps>0?"Positive on this sample before fees and latency. Fills remain hypothetical.":
      "The rule did not earn a positive average after spreads."}</p>
  </div>;
}

export default function PressureStudy({events,index,imported,seek}:{events:BookEvent[];index:number;imported:boolean;seek:(i:number)=>void}){
  const [horizon,setHorizon]=useState<PressureHorizon>(5);
  const [which,setWhich]=useState<Split>("all");
  const study=useMemo(()=>pressureStudy(events,index,horizon),[events,index,horizon]);
  const s=study[which];
  const limit=Math.max(.01,...s.bins.map(b=>Math.abs(b.moveBps??0)));
  return <section className="qt-panel qt-pressure-study" aria-label="Pressure study">
    <div className="qt-row">
      <h2>Does queue pressure predict the next move?</h2>
      <span className="qt-badge">{imported?"Local CSV · unverified":"Synthetic exercise"}</span>
    </div>
    <p>The rule tests one share when the gap between the best bid and ask sizes is at least 20% of their sum. A 60-share bid against a 40-share ask triggers a buy. The reverse triggers a sell.</p>
    <div className="qt-row qt-study-tools">
      <div className="qt-switch" role="group" aria-label="Events ahead">
        {([1,5,10] as const).map(h=><button key={h} type="button" aria-pressed={h===horizon} onClick={()=>setHorizon(h)}>{h} event{h===1?"":"s"}</button>)}
      </div>
      <div className="qt-switch" role="group" aria-label="Sample period">
        {(Object.keys(samples) as Split[]).map(k=><button key={k} type="button" aria-pressed={k===which} onClick={()=>setWhich(k)}>{samples[k]}</button>)}
      </div>
      <button type="button" disabled={index===events.length-1} onClick={()=>seek(events.length-1)}>Use full tape</button>
    </div>
    <div className="qt-row qt-study-scrub">
      <span>Replay {count(index+1)} / {count(events.length)}</span>
      <input aria-label="Pressure replay event" aria-valuetext={"Event "+(index+1)+" of "+events.length} type="range"
        min={0} max={events.length-1} value={index} disabled={events.length===1} onChange={e=>seek(+e.target.value)}/>
      <span>{count(s.n)} windows · {s.signals?pct(s.hits/s.signals)+" correct":"No signals"}</span>
    </div>
    <div className="qt-research-grid">
      <div>
        <h3>Mean change in midpoint</h3>
        <p>From ask-heavy to bid-heavy · {horizon} event{horizon===1?"":"s"} later</p>
        <div className="qt-binchart" role="list" aria-label="Average midpoint move in basis points by queue imbalance">
          {s.bins.map(b=>{
            const v=b.moveBps;
            return <div key={b.label} role="listitem">
              <b className={tone(v)}>{v===null?"—":signed(v,2)}</b>
              <div className="qt-binstem" aria-hidden="true">{v!==null&&v!==0&&<i className={tone(v)}
                style={{"--qt-fill":Math.abs(v)*48/limit+"%"} as CSSProperties}/>}</div>
              <span>{b.label}</span><small>n={b.n}</small>
            </div>;
          })}
        </div>
        <p>Changes in bp · {s.flat} flat windows · dashes mean no data.</p>
      </div>
      <CostBreakdown sample={s}/>
    </div>
    <details><summary>Rule, timing and limitations</summary>
      <p>Subtract ask size from bid size, then divide by their sum. At +20% or higher, buy at the current ask and sell at the future bid. At −20% or lower, reverse the sides. Ties at 20% and 60% in either direction enter the more extreme group. Neutral observations stay in the chart. Unchanged prices count as misses. The cost panel averages only triggered directions, in basis points of the starting midpoint.</p>
      <p>Only events up to the replay cursor count. The halfway point moves as the replay advances. Each half uses its own non-overlapping windows. This is a descriptive comparison. Events can be irregularly spaced. Fees, latency, borrow, queue priority and actual fills are unknown.</p>
    </details>
    <FlowForecast events={events} index={index} imported={imported}/>
  </section>;
}
