import { useState } from "react";
import { Link } from "react-router-dom";
import data from "./responses.json";
import oil from "./oil.json";
import "./oil.css";

const names = ["COP","CVX","OXY","SLB","XOM"];
const ids:Record<string,number>={COP:1163165,CVX:93410,OXY:797468,SLB:87347,XOM:34088};
type EventRow=typeof data.recent[number];
type Check="rolling"|"confirmed";
type Mark={filed?:string;through:string;oilPp:number;raw:number;agree:boolean};
export type EnergyEvidence=Record<string,Mark>;
function url(r:EventRow){
  const id=r.ticker==="XOM"&&r.filed>="2026-07-01"?2115436:ids[r.ticker];
  return "https://www.sec.gov/Archives/edgar/data/"+id+"/"+r.accession.replace(/-/g,"")+"/"+r.accession+"-index.htm";
}
const signed=(n:number)=>(n>=.005?"+":"")+(Math.abs(n)<.005?0:n).toFixed(2);
const fraction=(a:number,b:number)=>b?Math.round(100*a/b)+"%":"—";
const safe=(v:number|null)=>v===null?"Pending":v>0?"Continued":v<0?"Reversed":"Flat";
const number=(v:number|null)=>v===null?"—":signed(v);
const label=(v:number)=>v>0?"gain":v<0?"loss":"";

function Rate({title,hit,total,second=false}:{title:string;hit:number;total:number;second?:boolean}){
  return <div className="ix-rate"><div className="pl-row"><span>{title}</span>
    <b>{hit} / {total} &nbsp; {fraction(hit,total)}</b></div>
    <div className="ix-track"><div style={{width:(total?100*hit/total:0)+"%",background:second?"#c2aaff":"#72ebcf"}}/></div>
  </div>;
}

export function OilMarks({energy}:{energy:EnergyEvidence}){
  return <div className="pl-scroll"><table>
    <thead><tr><th>Energy stock</th><th>Signal</th><th>Oil cutoff</th><th>USO vs SPY</th><th>Raw tilt</th></tr></thead>
    <tbody>{names.map(t=>{const m:Mark|undefined=energy[t];return <tr key={t}>
      <td>{t}</td><td>{m?signed(m.raw):"—"}</td><td>{m?.through??"—"}</td>
      <td>{m?signed(m.oilPp)+" pp":"—"}</td><td>{!m?"Inactive":m.agree?"Kept":"Removed"}</td></tr>})}</tbody>
  </table><small>Only the earnings tilt changes. Removing a tilt still leaves the stock in the portfolio.</small></div>;
}

export function OilStats({active}:{active:Check}){
  const t=oil.stats[active], gap=oil.rows[active].returnPct-oil.rows.earnings.returnPct;
  const fees=[["No fees",oil.stress["0"]],["10 bp per side",oil.rows],["25 bp per side",oil.stress["25"]],["One open later",oil.stress.late]] as const;
  return <>
    <section><h2>Did the oil filter improve on plain earnings?</h2>
      <div className="dl-note">The {active==="confirmed"?"pre-filing":"rolling"} filter {gap>0?"gained":"lost"} {Math.abs(gap).toFixed(2)} percentage points after fees. The range for its average effect includes zero.</div>
      <div className="dl-stats">
        <div><small>Changed allocations</small><b>{t.changed} / 180</b></div>
        <div><small>Wins when changed</small><b>{t.wins} / {t.changed}</b></div>
        <div><small>Mean five-day lift</small><b>{signed(t.mean)} bp</b></div>
        <div><small>95% range of mean</small><b>{signed(t.ci[0])} to {signed(t.ci[1])} bp</b></div>
      </div>
      <p>Earlier check · Jul 2013 to May 2023. Across {oil.earlier.windows} separate windows, the mean gross effect was {signed(oil.earlier.means[active])} basis points per five sessions before costs. This check uses Yahoo adjusted prices and the same retrospectively selected stocks.</p>
    </section>
    <div className="pl-grid">
      <section><h2>Increment over plain earnings</h2>
        {oil.periods.map((row,i)=><div key={i} className="dl-split"><span>{["May 2023 – Apr 2024","Apr 2024 – Mar 2025","Mar 2025 – Feb 2026","Feb – Dec 2026"][i]}</span>
          <b className={label(row[active]-row.earnings)}>{signed(row[active]-row.earnings)} pp</b></div>)}
        <p>Each period restarts with $10,000.</p>
      </section>
      <section><h2>Stress test versus earnings</h2>
        {fees.map(([title,rows])=><div className="dl-split" key={title}><span>{title}</span>
          <b>{signed(rows[active].returnPct-rows.earnings.returnPct)} pp</b></div>)}
        <p>Full-period gaps after applying the same costs or delay to both portfolios.</p>
      </section>
    </div>
  </>;
}

export function OilStudy(){
  const [windowIndex,pick]=useState(1);
  const [long,extend]=useState(false);
  const [peer,match]=useState(false);
  const [ticker,select]=useState("All");
  const [side,sign]=useState("Both");
  const [outcome,choose]=useState("All outcomes");
  const [limit,more]=useState(10);
  const events:EventRow[]=long?data.extended:data.recent;
  const eligible=events.filter(r=>(ticker==="All"||ticker===r.ticker)&&(side==="Both"||(side==="Positive"?r.score>0:r.score<0)));
  const value=(r:EventRow)=>(peer?r.peers:r.spy)[windowIndex];
  const closed=eligible.filter(r=>value(r)!==null);
  const stats=(align:boolean,rows:EventRow[]=closed)=>{
    const v=rows.filter(r=>r.aligned===align).map(r=>value(r)!);
    return {n:v.length,hit:v.filter(n=>n>0).length,rev:v.filter(n=>n<0).length,
      mean:v.length?v.reduce((a,b)=>a+b,0)/v.length:null};
  };
  const a=stats(true),b=stats(false);
  const gap=a.mean===null||b.mean===null?null:a.mean-b.mean;
  const ci=(long?data.longCI:data.uncertainty)[windowIndex];
  const all=ticker==="All"&&side==="Both"&&!peer;
  const list=eligible.filter(r=>outcome==="All outcomes"||safe(value(r))===outcome).reverse();
  const d=data.forecast,q=data.oil, f=data.fundamentals.yahoo;
  return <div className="paper-lab dl ix">
    <header><div className="pl-row"><span className="pl-kicker">Paper league &nbsp; / &nbsp; Energy research</span><Link to="/paper-league?group=signals&book=confirmed">See the competing portfolios ↗</Link></div>
      <h1>Does oil confirm earnings?</h1>
      <p>Oil helped explain reported earnings at five energy companies. It gave a much less reliable answer about their next quarter or their stock returns.</p>
    </header>
    <div className="pl-grid">
      <section><h2>1 · What showed up in earnings?</h2>
        <p>Positive seasonal surprises by the change in average WTI crude prices from the same quarter a year earlier.</p>
        <Rate title="Oil rose" hit={q.higher.positive} total={q.higher.reports}/>
        <Rate title="Oil fell" hit={q.lower.positive} total={q.lower.reports} second/>
        <p>Across {d.quarters} quarters from 2015 to 2026, adding crude and natural gas to a market-only model raised sign accuracy from {d.baselineSignPct.toFixed(1)}% to {d.signPct.toFixed(1)}%. Five companies share each quarter’s oil move.</p>
        <details><summary>How much did gas add?</summary>
          <p>Average absolute error on the surprise score fell from {d.marketMae.toFixed(4)} to {d.oilMae.toFixed(4)} with oil, and to {d.bothMae.toFixed(4)} with both. We trained on earlier reports only. Revised spot histories make this an explanatory test. The simple oil split above was checked afterwards.</p>
        </details>
      </section>
      <section><h2>2 · Did the next quarter repeat?</h2>
        <p>Share of consecutive quarters where the surprise kept its sign. Oil agreement compares USO with SPY over 21 sessions ending before the first 10-Q filing.</p>
        <Rate title="Oil agreed" hit={f.same[0]} total={f.same[0]+f.same[1]}/>
        <Rate title="Oil disagreed" hit={f.opposite[0]} total={f.opposite[0]+f.opposite[1]} second/>
        <p>116 of 150 signs repeated across 2012–26. The difference between groups was only two points. A year-by-year resampling check put it between −14.6 and +18.0 points.</p>
        <small>Only Q1 to Q2 and Q2 to Q3 are consecutive in the 10-Q data. No fourth-quarter estimate is inferred.</small>
      </section>
    </div>
    <section>
      <h2>3 · Did the stock follow the news?</h2>
      <p>Continuation means a positive surprise beat the benchmark or a negative surprise lagged it. Reversal means the opposite. Measure from the open after one complete session following the filing.</p>
      <div className="ix-filters">
        <label>Sample<select value={long?"long":"recent"} onChange={e=>extend(e.target.value==="long")}>
          <option value="recent">IEX · 2020–26</option><option value="long">Yahoo · 2011–26</option></select></label>
        <label>Benchmark<select value={peer?"peers":"spy"} onChange={e=>match(e.target.value==="peers")}>
          <option value="spy">SPY</option><option value="peers">Other four energy stocks</option></select></label>
        <label>Company<select value={ticker} onChange={e=>select(e.target.value)}>{["All",...names].map(n=><option key={n}>{n}</option>)}</select></label>
        <label>Surprise<select value={side} onChange={e=>sign(e.target.value)}>{["Both","Positive","Negative"].map(n=><option key={n}>{n}</option>)}</select></label>
      </div>
      <div className="pl-modes">{[5,21,63].map((h,i)=><button key={h} aria-pressed={windowIndex===i} onClick={()=>pick(i)}>{h} sessions</button>)}</div>
      <div className="ix-pair">
        <div><Rate title="Oil agreed" hit={a.hit} total={a.n}/><small>{a.rev} reversed · Mean signed excess {number(a.mean)} pp</small></div>
        <div><Rate title="Oil disagreed" hit={b.hit} total={b.n} second/><small>{b.rev} reversed · Mean signed excess {number(b.mean)} pp</small></div>
      </div>
      <div className="dl-note">{closed.length} completed · {eligible.length-closed.length} pending · {new Set(closed.map(r=>r.quarter)).size} reporting quarters.
        {gap!==null?" Difference in mean signed excess "+signed(gap)+" pp.":" Need both groups to compare."}
        {all&&" 95% range "+signed(ci[0])+" to "+signed(ci[1])+" pp."}</div>
      <p>Positive signed excess means continuation. The two sources overlap. The 63-session windows can overlap for the same company. Filtered groups are descriptive and can be tiny.</p>
      <div className="ix-tape" aria-label="Report outcomes by company">
        {names.filter(n=>n===ticker||ticker==="All").map(n=><div className="ix-line" key={n}><b>{n}</b>
          <div>{eligible.filter(r=>r.ticker===n).map(r=><span key={r.filed} title={n+" · "+r.filed+" · "+safe(value(r))+" · "+number(value(r))+" pp"}
            className={"ix-dot ix-"+safe(value(r))}>{safe(value(r))==="Continued"?"+":safe(value(r))==="Reversed"?"−":"·"}</span>)}</div>
        </div>)}
      </div>
      <small>Oldest to newest within each company. + continued &nbsp; − reversed &nbsp; · pending or flat.</small>
      <details><summary>Inspect individual reports</summary>
        <label>Outcome <select value={outcome} onChange={e=>{choose(e.target.value);more(10)}}>{["All outcomes","Continued","Reversed","Pending","Flat"].map(v=><option key={v}>{v}</option>)}</select></label>
        <div className="pl-scroll"><table><thead><tr>{["10-Q","Filed","8-K candidate","Score","Oil gap","Entry","Exit","Signed pp","Stock","Next EPS"].map(n=><th key={n}>{n}</th>)}</tr></thead>
          <tbody>{list.slice(0,limit).map(r=><tr key={r.accession}><td><a href={url(r)} target="_blank" rel="noreferrer">{r.ticker} {r.quarter} ↗</a></td><td>{r.filed}</td>
            <td>{r.candidate??"Unclear"}</td><td>{signed(r.score)}</td><td>{signed(r.oil)} pp</td>
            <td>{r.entry}</td><td>{r.exit[windowIndex]??"—"}</td><td>{number(value(r))}</td><td>{safe(value(r))}</td><td>{r.repeat===null?"—":r.repeat?"Repeated":"Flipped"}</td></tr>)}</tbody>
        </table></div>
        {!list.length?<p>No reports in this selection.</p>:list.length>limit&&<button className="pl-btn" onClick={()=>more(limit+25)}>Show more reports</button>}
      </details>
    </section>
    <section><h2>Did the market know earlier?</h2>
      <p>For {data.matched} IEX reports we found a single earlier earnings-related 8-K on a prior date. Ending the oil window before that filing changed {data.cutoff.switched} labels. With the same stock entries, the 21-session advantage moved from {signed(data.cutoff.original.mean)} to {signed(data.cutoff.earlier.mean)} points.</p>
      <small>This fixed check uses SPY and the matched subset. An 8-K acceptance time can differ from the first public release. Neither interval rules out zero.</small>
    </section>
    <footer>Seasonal surprise compares reported diluted GAAP EPS with the same quarter last year and eight prior seasonal changes. No analyst consensus. Event returns exclude costs. Competition returns include costs. All signals stay in simulation.
      <p><a href="https://github.com/Theodor3/SIGIL/blob/main/research/paper_league/interaction.md" target="_blank" rel="noreferrer">Methods and source notes ↗</a></p>
    </footer>
  </div>;
}
