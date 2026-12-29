import { useMemo, useState } from "react";
import data from "../Markets/books.json";
import { blendStudy, type BlendPoint } from "./blend";
import { attribution, timingStudy } from "./timing";
import { selectionStudy } from "./selection";
import MixRegime from "./MixRegime";
import { regimeStudy } from "./regime";
import { signed } from "./scenario";
import { downloadJson } from "./download";

const all = data.rules.map((_,i)=>i);
const lines = [
  ["basket","Basket","var(--muted)","5 4"],
  ["blend","Fixed mix","var(--blue)",""],
  ["scaled","Risk sized","var(--gold)",""],
] as const;
const percent = (value:number) => signed(value,2)+"%";
const tone = (value:number) => value<0?"qt-down":value>0?"qt-up":"";

function PathReview({points,selected}:{points:BlendPoint[]; selected:number[]}) {
  const [index,setIndex]=useState(points.length-1);
  const row=points[index];
  const values=points.flatMap(p=>lines.map(([k])=>p[k]));
  const lo=Math.min(-.01,...values);
  const hi=Math.max(.01,...values);
  const y=(v:number)=>6+168*(hi-v)/(hi-lo);
  const x=(i:number)=>600*(i+1)/points.length;
  return <div>
    <h3>Cumulative account returns <small>{points.length} rounds</small></h3>
    <div className="qt-blend-key">
      {lines.map(([key,label,color,dash])=><span key={key}>
        <i style={{color,borderTopStyle:dash?"dashed":"solid"}}/>{label} {percent(row[key])}
      </span>)}
    </div>
    <div className="qt-blend-chart">
      <div><span>{percent(hi)}</span><span>{percent(lo)}</span></div>
      <svg role="img" aria-label="Cumulative returns at each completed exit. Use the slider to inspect exposures."
        viewBox="0 0 600 180" preserveAspectRatio="none" onClick={e=>{
          const rect=e.currentTarget.getBoundingClientRect();
          setIndex(Math.min(points.length-1,Math.max(0,Math.round((e.clientX-rect.left)*points.length/rect.width)-1)));
        }}>
        {[lo,0,hi].map(v=><line key={v} x2="600" y1={y(v)} y2={y(v)} stroke={v?"var(--line)":"#526178"}/>)}
        {lines.map(([key,,color,dash])=><polyline key={key} points={"0,"+y(0)+" "+points.map((p,i)=>x(i)+","+y(p[key])).join(" ")}
          fill="none" stroke={color} strokeWidth="2" strokeDasharray={dash} vectorEffect="non-scaling-stroke"/>)}
        <line x1={x(index)} x2={x(index)} y2="180" stroke="var(--ink)" opacity=".65"/>
      </svg>
    </div>
    <div className="qt-row qt-blend-dates"><span>{points[0].entry}</span><span>{points[points.length-1].exit}</span></div>
    <input type="range" aria-label="Inspect strategy round" value={index+1} min={1} max={points.length}
      aria-valuetext={row.date} onChange={e=>setIndex(+e.target.value-1)}/>
    <div className="qt-blend-inspect" aria-live="polite">
      <div className="qt-row"><b>Decision {row.date}</b><b className={tone(row.scaledRound)}>{percent(row.scaledRound)} sized return</b></div>
      <p>{row.entry} → {row.exit} at the open · {row.exposure.toFixed(2)}% allocated · {(selected.length**2/row.holdings.reduce((sum,h)=>sum+h.count**2,0)).toFixed(2)} effective names</p>
      <small>Account weight / share of invested capital</small>
      <div className="qt-blend-weights">
        {row.holdings.map(h=><span key={h.asset} data-stack={h.count>1} style={{flexGrow:h.count}}>
          {data.names[h.asset]} ×{h.count}<small>{h.exposure.toFixed(2)}% / {(100*h.count/selected.length).toFixed(1)}%</small>
        </span>)}
      </div>
      <p>{selected.map((rule,i)=>data.rules[rule]+" → "+data.names[row.picks[i]]).join(" · ")}</p>
      <p>{row.sd===null?row.learned+" of 12 earlier exits. Using the full stake.":
        "Prior 12 exits through "+row.lastLearned+" · volatility "+row.sd.toFixed(2)+"% · scale "+row.scale.toFixed(3)+"×"}</p>
    </div>
  </div>;
}

export default function StrategyBlend(){
  const [schedule,setSchedule]=useState<"weekly"|"fed">("weekly");
  const [period,setPeriod]=useState(0);
  const [cost,setCost]=useState(10);
  const [selected,setSelected]=useState(all);
  const source=data[schedule];
  const selection=useMemo(()=>selectionStudy(source,cost),[source,cost]);
  const {review,timing,effects}=useMemo(()=>{
    const review=blendStudy(source,selected,cost,period);
    return {review,timing:timingStudy(review.points),effects:attribution(source,selected,cost,review.points)};
  },[source,selected,cost,period]);
  const summaries = [
    ["Equal basket",review.basket],["Fixed mix",review.blend],["Risk sized",review.scaled],
    ["Sized basket",review.scaledBasket],["Mean stake¹",review.matched],
  ] as const;
  const cuts=review.points.filter(p=>p.scale<1).length;
  return <section className="qt-panel qt-blend" aria-label="Strategy mix">
    <div className="qt-row">
      <h2>What happens when the rules trade together?</h2>
      <button type="button" onClick={()=>downloadJson("sigil-strategy-mix.json",{
        schema:"sigil.quant.mix.v1",paperOnly:true,archive:data.edition,through:data.through,
        schedule,period:data.periods[period],rules:selected.map(i=>data.rules[i]),assets:data.names,
        costBpsPerSide:cost,units:"Returns and exposure in percent, effects in percentage points, scale in fractions",
        review,effects,timing,selection,regimes:regimeStudy(review.points),ruleOrder:data.rules,
      })}>Export mix</button>
    </div>
    <p>Sigil paper strategies · Separate five-session replay · Split a 25% account stake evenly across the selected rules. Repeated picks add exposure to the same name.</p>
    <div className="qt-blend-select" role="group" aria-label="Included strategies">
      {data.rules.map((rule,i)=>{
        const active=selected.includes(i);
        return <button key={rule} type="button" aria-pressed={active} disabled={active&&selected.length===1}
          onClick={()=>setSelected(active?selected.filter(j=>i!==j):all.filter(j=>selected.includes(j)||i===j))}>{rule}</button>;
      })}
      <button type="button" className="qt-text" onClick={()=>setSelected(all)}>All rules</button>
    </div>
    <div className="qt-row qt-blend-tools">
      <label>Schedule<select aria-label="Mix schedule" value={schedule} onChange={e=>setSchedule(e.target.value==="fed"?"fed":"weekly")}>
        <option value="weekly">Every five sessions</option><option value="fed">Fed decisions</option>
      </select></label>
      <label>Period<select aria-label="Mix period" value={period} onChange={e=>setPeriod(+e.target.value)}>
        {data.periods.map((name,i)=><option key={name} value={i}>{name}</option>)}
      </select></label>
      <label>Per side<select aria-label="Mix cost per side" value={cost} onChange={e=>setCost(+e.target.value)}>
        {source.tests.map(t=><option key={t.bps} value={t.bps}>{t.bps} bp</option>)}
      </select></label>
    </div>
    <div className="qt-research-grid">
      <PathReview key={schedule+period} points={review.points} selected={selected}/>
      <div>
        <h3>Did timing help? <small>{cuts} exposure cuts</small></h3>
        <table aria-label="Strategy mix benchmarks">
          <thead><tr><th>Portfolio</th><th>Return</th><th>Worst drawdown</th><th>Mean stake</th></tr></thead>
          <tbody>{summaries.map(([label,s])=><tr key={label} data-selected={s===review.scaled}>
            <th scope="row">{label}</th><td className={tone(s.result)}>{percent(s.result)}</td>
            <td>{percent(s.draw)}</td><td>{s.exposure.toFixed(2)}%</td>
          </tr>)}</tbody>
        </table>
        <p>¹ The same mix held at its average sized stake. This uses hindsight to isolate how much the timing mattered.</p>
        <p className="qt-summary">{timing.constant?"Exposure stayed constant. No timing effect to test.":
          "Sizing changed the result by "+signed(review.vsMatched,2)+" pp vs the mean stake. "+timing.above+" of "+timing.rotations+
          " shifted schedules did better than the actual timing ("+timing.tied+" tied)."}</p>
        <h3>From basket to risk-sized mix</h3>
        <div className="qt-effects">
          {([["Selection",effects.selection],["Repeat picks",effects.duplication],["Sizing",effects.sizing]] as const).map(([name,v])=>
            <div key={name}>{name}<b className={tone(v)}>{signed(v,2)} pp</b></div>)}
        </div>
        <p>{effects.duplicateRounds} rounds with repeated picks · {effects.effectiveNames.toFixed(2)} effective names on average · total gap {signed(effects.total,2)} pp.</p>
      </div>
    </div>
    <MixRegime points={review.points}/>
    {selection&&<div className="qt-blend-inspect">
      <div className="qt-row"><h3>Did the early winner hold up?</h3>
        <button type="button" onClick={()=>{setSelected(selection.leader.selected);setPeriod(2)}}>Replay early winner from 2024</button>
      </div>
      <p><b>{selection.leader.selected.map(i=>data.rules[i]).join(" + ")}</b> vs basket · through 2023{" "}
        <b className={tone(selection.leader.earlyGap)}>{signed(selection.leader.earlyGap,2)} pp</b> · from 2024{" "}
        <b className={tone(selection.leader.laterGap)}>{signed(selection.leader.laterGap,2)} pp</b></p>
      <p>Of all 31 fixed mixes, {selection.aheadBefore} beat the basket early, {selection.aheadAfter} later and {selection.both} in both periods. Choose using {selection.mature} exits before 2024, then hold the rule choice for {selection.later} later decisions. {selection.excluded} spanning the cutoff excluded. This is a retrospective split. It uses the schedule and costs above, independently of your selected mix.</p>
    </div>}
    <details><summary>Exposure, costs and timing controls</summary>
      <p>Sigil’s Paper strategies archive uses Yahoo adjusted opens through {data.through}. Trades start at the next open after each decision and close five sessions later. Names were selected retrospectively. Cash earns zero. Each round pays both sides even on repeat picks. Drawdowns use completed exits and may miss larger interim losses.</p>
      <p>The fixed mix and the eight-name basket invest 25%. After 12 exits strictly before a decision, divide 1% by the sample standard deviation of the last 12 full-stake account returns. Cap the multiplier at one and keep full size for zero volatility. The sized basket uses exactly the same cuts. Changing the period resets wealth and retains earlier training.</p>
      <p>Selection compares equal stakes in distinct picks with the eight-name basket. Repeat picks changes that portfolio to equal rule weights. Sizing changes only the amount invested. These sequential differences in compound returns explain the gap in percentage points (pp). The effective count is one divided by the sum of squared weights within the invested portion.</p>
      <p>Each placebo rotates the complete sizing schedule by a different nonzero number of rounds, keeping the same exposures and returns. This is a descriptive timing check. The schedules overlap and the choices are exploratory. Picking a winning combination here needs fresh evidence before use.</p>
    </details>
  </section>;
}
