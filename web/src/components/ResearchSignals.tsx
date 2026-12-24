import { useState } from "react";
import { Link } from "react-router-dom";
import corn from "../data/cornReplay.json";
import fed from "../data/fedEvents.json";
import rides from "../data/transitRows.json";
import volume from "../data/volumeHistory.json";
import { errorReduction, plantingSignal, policySignal, weatherAdjustment } from "../lib/researchSignals";
import Plot from "./ReplayChart";
import "../pages/Replay.css";

const fmt=(x:number,places=2)=>x.toLocaleString("en-US",{maximumFractionDigits:places,minimumFractionDigits:places});
const signed=(x:number,places=2)=>(x>0?"+":"")+fmt(x,places);
const crop=errorReduction(corn.rows.map(r=>({actual:r.actual,model:r.predicted,baseline:r.benchmark})))!;
const weather=errorReduction(rides.map(r=>({actual:r.rides,model:r.with_precip,baseline:r.calendar_only})))!;
const decisions=fed.events.filter(r=>r.signed_basket_pct!==null);
const basket=decisions.reduce((n,e)=>n+e.signed_basket_pct!,0)/decisions.length;
const schedules=volume.timing.slice().sort((a,b)=>a.end.localeCompare(b.end));
const wins=schedules.filter(s=>s.deltaMomentum>0).length;
const experiments=[
  {
    name:"Planting pace",link:"corn",label:"Forecast gap",unit:" pp",kind:"events",
    question:"Does the crop’s current progress improve next week’s planting forecast?",
    rule:"The signal is the progress-based forecast minus the calendar forecast in percentage points. A positive gap means faster planting than the calendar suggests.",
    metric:fmt(crop.percent!,1)+"% lower error", comparison:fmt(crop.model)+" vs "+fmt(crop.baseline)+" pp",
    decision:"The rule lost to the calendar in each season from 2023 to 2026. The full-sample gain does not predict the CORN fund. First-public timestamps are unresolved.",
    points:corn.rows.map(r=>({date:r.asOf,value:plantingSignal(r),input:r.predicted+"% expected vs "+r.benchmark+"% by calendar",outcome:r.actual+"% planted by "+r.targetWeek})),
  },{
    name:"Fed direction",link:"fed",label:"Policy direction",unit:"",kind:"events",
    question:"Did the dollar and stocks move in the direction implied by the rate decision?",
    rule:"A hike is +1 for dollar strength and weaker SPY. A cut reverses both signs. Holds are zero and excluded from the result. Measure the basket for five observations after entry.",
    metric:signed(basket)+"% mean",comparison:decisions.length+" changes vs zero",
    decision:"Keep this rule out of rankings. It failed across rate changes. The replay lacks expectations and execution costs.",
    points:fed.events.map(r=>({date:r.date,value:policySignal(r.action)!,input:r.action+" · target "+r.lower_pct+"–"+r.upper_pct+"%",outcome:r.signed_basket_pct===null?"No position":signed(r.signed_basket_pct)+"% signed basket move"})),
  },{
    name:"Subway demand",link:"transit",label:"Weather adjustment (rides)",unit:"",kind:"series",
    question:"Did adding precipitation improve the 2025 ridership estimate?",
    rule:"The signal is the change in predicted trips when the model adds observed rain to the calendar estimate. It uses actual weather, so this is a diagnostic only.",
    metric:fmt(-weather.percent!,2)+"% higher error",comparison:fmt(weather.model,0)+" vs "+fmt(weather.baseline,0)+" rides",
    decision:"Keep the calendar baseline. A forecast test needs weather issued before the decision. Citywide rides cannot identify a company’s customers.",
    points:rides.map(r=>({date:r.date,value:Math.round(weatherAdjustment(r)),input:r.mm+" mm · calendar "+fmt(r.calendar_only,0)+" rides",outcome:fmt(r.rides,0)+" observed rides"})),
  },{
    name:"Volume confirmation",link:"volume",label:"Annualized gap",unit:" pp",kind:"comparison",
    question:"Did a volume filter improve momentum when the rebalance date moved?",
    rule:"Subtract the momentum return from the combined rule’s annualized return on each of 21 schedules. Each schedule uses 100 periods. These are sensitivity checks, not advance signals.",
    metric:wins+" of "+schedules.length+" ahead",comparison:"Combined vs momentum",
    decision:"The apparent advantage depends on the date. Schedules overlap and the 36-stock universe is subject to survivorship bias.",
    points:schedules.map(r=>({date:r.end,value:100*r.deltaMomentum,input:r.offset+" sessions earlier · start "+r.start,outcome:signed(100*r.deltaBasket)+" pp vs equal-weight basket"})),
  },
] as const;

export default function ResearchSignals(){
  const [index,choose]=useState(0);
  const entry=experiments[index];
  return <section className="rp signal-research">
    <div className="rp-meta"><Link to="/experiments">← All studies</Link><span>Historical only · no effect on rankings or trades</span></div>
    <h1 className="mt-6">Research signals</h1>
    <p>Choose a rule to inspect its readings and the outcome. All dates refer to saved samples. None of these rules has cleared a live trading test.</p>
    <div className="rp-switch" role="group" aria-label="Signal">{experiments.map((x,i)=>
      <button key={x.link} aria-pressed={index===i} onClick={()=>choose(i)}>{x.name}</button>)}</div>
    <h2>{entry.question}</h2>
    <dl className="rp-stats break-words">
      <div><dt>Result</dt><dd>{entry.metric}</dd></div>
      <div><dt>Comparison</dt><dd>{entry.comparison}</dd></div>
      <div><dt>Observations</dt><dd>{entry.points.length}</dd></div>
    </dl>
    <p>{entry.rule}</p>
    <Plot key={entry.link} kind={entry.kind} description={entry.label+" · "+entry.points[0].date+" to "+entry.points[entry.points.length-1].date}
      series={[{name:entry.label,values:entry.points.map(p=>p.value)}]} dates={entry.points.map(p=>p.date)} unit={entry.unit} />
    <p className="rp-note">{entry.decision}</p>
    <Link className="rp-link" to={"/experiments/replay/"+entry.link}>Open the full study and sources →</Link>
    {entry.link==="corn" && <Link className="rp-link" to="/experiments/corn-chain">Follow the weather, planting reports and company feed costs →</Link>}
    <details key={entry.name}><summary>Inspect all {entry.points.length} observations</summary>
      <div className="rp-scroll" tabIndex={0}><table><thead><tr><th>Date</th><th>Input</th><th>{entry.label}</th><th>Observed result</th></tr></thead>
        <tbody>{entry.points.map(p=><tr key={p.date}><td>{p.date}</td><td>{p.input}</td>
          <td>{signed(p.value,entry.kind==="comparison"?2:0)}{entry.unit}</td><td>{p.outcome}</td></tr>)}</tbody></table></div>
    </details>
    <p><Link to="/experiments/diversified-strategy?focus=factor-blend">Test a combined factor signal →</Link></p>
  </section>;
}
