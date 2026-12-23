import { useMemo, useState } from "react";
import { rules, volumeStudy } from "../lib/volumeStudy";
import type { Tape } from "../lib/equityTape";
import "./VolumePanel.css";

const pct=(v:number)=>(v>0?"+":"")+(v*100).toFixed(2)+"%";
const pp=(v:number)=>(v>0?"+":"")+(v*100).toFixed(2)+" pp";
export default function VolumePanel({tape}:{tape:Tape}){
  const [cost,charge]=useState<0|10|25>(10);
  const result=useMemo(()=>volumeStudy(tape,cost),[tape,cost]);
  const [pos,move]=useState(0);
  if(!result)return null;
  const {windows,total,beats}=result;
  const xs=windows.map(w=>w.net("Combined")-w.net("Momentum"));
  const max=Math.max(.001,...xs.map(Math.abs));
  const row=windows[pos];
  const omit=(rule:typeof rules[number])=>windows.reduce((s,w,i)=>i===pos?s:s*(1+w.net(rule)),1)-1;
  return <section id="volume-replay" className="volume-replay" aria-label="Momentum and volume test" tabIndex={-1}>
    <small>EXPLORATORY / 36 LOADED STOCKS / {windows[0].entry} — {windows[windows.length-1].exit}</small>
    <h2>Did volume improve the ranking?</h2>
    <p>Rank the basket after the close. Buy the top six at the next close, hold for 21 trading sessions, then repeat. Compare with owning all 36. The map filters above have no effect here.</p>
    <div className="volume-cost" role="group" aria-label="Round-trip costs">Round trip {([0,10,25] as const).map(bp=><button key={bp} onClick={()=>charge(bp)} aria-pressed={cost===bp}>{bp} bp</button>)}</div>
    <div className="volume-cards">{rules.map(rule=><div key={rule}><span>{rule}</span><b>{pct(total(rule))}</b><span>{rule==="Basket"?"All 36, equal weight":beats(rule,"Basket")+" of "+windows.length+" beat basket"}</span></div>)}</div>
    <p>Compounded returns after costs. The combined ranking beat momentum in <b>{beats("Combined","Momentum")} of {windows.length}</b> periods. Its total lead was <b>{pp(total("Combined")-total("Momentum"))}</b>. Select a period to see how much it mattered.</p>
    <div className="volume-plot" role="group" aria-label="Combined minus momentum by period">
      {windows.map((w,i)=><button key={w.date} aria-pressed={pos===i} aria-label={w.entry+" to "+w.exit+", "+pp(xs[i])} title={w.entry+" to "+w.exit+", "+pp(xs[i])} onClick={()=>move(i)}>
        <i style={{height:Math.abs(xs[i])/max*38+"%",[xs[i]<0?"top":"bottom"]:"50%",background:xs[i]<0?"#f2aa83":"#98d6a4"}}/>
        <span>{i+1}</span></button>)}
    </div>
    <article className="volume-row"><b>Period {pos+1} / {pp(xs[pos])} vs. momentum</b>
      <p>Ranked {row.date} · Entered {row.entry} · Exited {row.exit}</p>
      {rules.map(rule=><div key={rule}><b>{rule}</b><span>{rule==="Basket"?"All 36":row.picks[rule].join("  ")}</span><b>{pct(row.net(rule))}</b></div>)}
      <p>Removing just this period changes the full comparison to <b>{pp(omit("Combined")-omit("Momentum"))}</b>. This sensitivity check keeps every other period intact.</p>
    </article>
    <details><summary>Ranking formula and limits</summary><p>Momentum uses 21-session adjusted returns. Relative volume is the latest share volume divided by the preceding 20-session average. Sort each from highest to lowest. The lowest sum of the two ranks wins. Break ties alphabetically. Weight names equally. Every period pays the chosen cost once, even for recurring names. The periods share closing prices at the boundaries.</p>
    <p>{windows.length} periods from one loaded watchlist cannot establish a durable advantage. Survivor bias, corporate actions, spread, market impact and shared exposures can change the result. These are historical scenarios independent of Sigil’s saved rankings. No trades are sent.</p></details>
  </section>;
}
