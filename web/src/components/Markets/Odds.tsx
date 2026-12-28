import { useState } from "react";
import { Link } from "react-router-dom";
import study from "./odds.json";
import "./odds.css";

const { calendar, all, stress, robustness } = study;
type Clock = "week" | "day";
const horizons: [Clock,string][] = [["week","7 days"],["day","24 hours"]];
const format = (value:number) => value.toFixed(4);
const slots = calendar.reduce((s,m)=>s+m.strikes.length,0);
const stamp = (s:string) => new Date(s+"T12:00Z").toLocaleDateString("en-US",{
  month:"short", day:"numeric", year:"numeric", timeZone:"UTC"
});
const gapName: Record<string,string> = {
  Unlisted:"Not listed", Rule:"Unclear rule", Stale:"No recent bar", "One-sided":"One-sided"
};

function Bars({values,ceiling}:{values:[string,number,string][];ceiling:number}) {
  return <div className="ko-bars">
    {values.map(([label,n,tone])=><div key={label} className="ko-bar">
      <span>{label}</span>
      <div className="ko-track" aria-hidden="true"><div style={{width:n/ceiling*100+"%",background:tone}}/></div>
      <b>{format(n)}</b>
    </div>)}
    <div className="ko-scale" aria-hidden="true"><span>0</span><span>{ceiling/2}</span><span>{ceiling}</span></div>
  </div>
}

function Evidence({clock}:{clock:Clock}){
  const series=all[clock];
  const coverage: [string,number,string][]=[
    ["Scored",series.n,"var(--mx-up)"],["No recent bar",series.lost.Stale,"#8293ad"],
    ["One-sided",series.lost["One-sided"],"var(--mx-gold)"],["Not listed",series.lost.Unlisted,"#475873"],
    ["Unclear rule",series.lost.Rule,"#b69be8"]
  ];
  return <div className="ko-two">
    <section className="mx-card">
      <h3>Forecast error</h3>
      <p>Lower is better. A perfect forecast scores zero.</p>
      <Bars ceiling={.5} values={[["Kalshi midpoint",series.kalshi,"var(--mx-up)"],
        ["Always 50%",.25,"var(--mx-muted)"],["Prior decisions",series.past,"var(--mx-blue)"],
        ["Always hold",series.hold,"var(--mx-gold)"]]}/>
      <p className="ko-caption">Brier score · Each Fed meeting gets equal weight. Prior decisions use only the rate moves known before that meeting.</p>
    </section>
    <section className="mx-card">
      <h3>Which forecasts counted?</h3>
      <div className="ko-stat">{series.n} <span>of {slots} possible thresholds</span></div>
      <div className="ko-stack" aria-hidden="true">
        {coverage.map(([name,n,color])=><div key={name} style={{width:100*n/slots+"%",background:color}} />)}
      </div>
      <div className="ko-key">{coverage.map(([name,n,color])=><div key={name}>
        <span style={{background:color}}/>{name} <b>{n}</b></div>)}</div>
      <p className="ko-caption">{series.narrow} of {series.n} scored quotes had spreads of 5¢ or less. A missing quote stays unscored.</p>
    </section>
  </div>
}

function Meetings({clock}:{clock:Clock}){
  const [selected,pick]=useState(calendar.findIndex(m=>m.date==="2024-09-18"));
  const current=calendar[selected];
  const stats=all[clock].meetings[selected];
  const bp=Math.round((current.upper-current.prior)*100);
  const report=bp===0?"Hold":Math.abs(bp)+" bp "+(bp>0?"hike":"cut");
  return <section className="mx-card">
    <div className="ko-head">
      <div><h3>Inspect a meeting</h3><p>Each bar counts usable thresholds out of six. Pick a date to compare both forecasts.</p></div>
      <label>Fed meeting <select value={selected} onChange={e=>pick(Number(e.target.value))}>
        {calendar.map((m,i)=><option key={m.date} value={i}>{stamp(m.date)}</option>)}
      </select></label>
    </div>
    <div className="ko-annual" role="group" aria-label="Forecast coverage across meetings">
      {[2022,2023,2024,2025].map((year,y)=><div key={year}>
        <div className="ko-strip">{calendar.slice(y*8,y*8+8).map((m,j)=>{
          const i=y*8+j,n=all[clock].meetings[i].count;
          const label=stamp(m.date)+" · "+n+" scored";
          return <button type="button" key={m.date} aria-label={label} title={label} aria-pressed={selected===i}
            onClick={()=>pick(i)}><span style={{height:n?100*n/6+"%":"2px"}} data-empty={!n}/></button>
        })}</div><small>{year}</small>
      </div>)}
    </div>
    <div className="ko-dates"><span>Largest gains</span>{stress.dates.map(d=>{
      const index=calendar.findIndex(m=>m.date===d);
      return <button type="button" key={d} aria-pressed={selected===index} onClick={()=>pick(index)}>{stamp(d)}</button>;
    })}</div>
    <div className="ko-result" aria-live="polite">
      <b>{stamp(current.date)} · {report}</b>
      <span>Upper rate {current.prior.toFixed(2)}% → {current.upper.toFixed(2)}%</span>
      <span>{stats.count} of 6 scored · {current[clock]} UTC cutoff</span>
    </div>
    <div className="ko-ladder">
      <div><span>Above</span>{horizons.map(([k,label])=><span key={k} data-on={clock===k}>{label}</span>)}<span>Result</span></div>
      {current.strikes.map(({threshold,ticker},i)=><div key={threshold}>
        <span title={ticker??undefined}>{threshold.toFixed(2)}%</span>
        {horizons.map(([k])=>{
          const {band,gap,age}=all[k].meetings[selected].bands[i];
          return <span key={k} data-on={clock===k} title={age!=null?"Bar ended "+age+"h before cutoff":undefined}>
            {band==null?<small>{gapName[gap??""]??gap}</small>:<b>{band*10}–{band*10+10}%</b>}
          </span>
        })}
        <span>{ticker==null?"—":current.upper>threshold?"Yes":"No"}</span>
      </div>)}
    </div>
    <p className="ko-caption">Each band estimates the chance the upper rate will finish strictly above that row. A tie is No. The result uses the published Fed rate. The thresholds overlap, so adding their probabilities would double count outcomes. A dash means the archive had no matching contract.</p>
  </section>
}

function Robustness(){
  const { full, lessTwo, day, week }=robustness;
  const count=(n:number)=>n.toLocaleString("en-US");
  const comparison=(row:typeof full)=>[
    row.meetings+" / "+row.n, format(row.mid), format(row.bid), format(row.ask),
    format(row.low)+" to "+format(row.high),
    count(row.flip.extreme)+" of "+count(row.flip.permutations)
  ];
  const labels=["Meetings / thresholds","Midpoints","Bids only","Asks only","Endpoint range","Sign flips as extreme"];
  const a=comparison(full),b=comparison(lessTwo);
  return <div className="ko-robust">
    <h3>How sensitive was the improvement?</h3>
    <p>We subtract the 24-hour error from the seven-day error. Positive values favor the later forecast. The last column removes the two meetings with the largest gains.</p>
    <table>
      <thead><tr><th scope="col">Paired checks</th><th scope="col">All pairs</th><th scope="col">Drop two</th></tr></thead>
      <tbody>{labels.map((label,i)=><tr key={label}>
        <th scope="row">{label}</th><td>{a[i]}</td><td>{b[i]}</td>
      </tr>)}</tbody>
    </table>
    <p>The endpoint range lets every forecast vary from bid to ask, choosing the least and most favorable error gaps after seeing the outcome. These bounds describe quote sensitivity only.</p>
    <p>We swapped the two forecast times for entire meetings in every combination, counting absolute changes at least as large as observed. We skipped {full.flip.ties} ties in each sample. This reference assumes independent, interchangeable errors. Linked policy decisions, selective coverage and choosing dates to drop after scoring limit that assumption.</p>
    <p>Raising a threshold should never increase its chance of being exceeded. We found {week.violations.length} reversals in {week.checked} comparisons at seven days and {day.violations.length} in {day.checked} at 24 hours. Quotes can have different timestamps.</p>
  </div>
}

export default function Odds(){
  const [clock,setClock]=useState<Clock>("day");
  const chosen=all[clock], pair=all.paired;
  return <div className="ko-study">
    <div className="ko-head">
      <div><h2>How well did Kalshi anticipate the Fed?</h2>
        <p>32 meetings · 2022–2025 · Historical forecasts reconstructed from the Kalshi archive</p></div>
      <div className="ko-switch" role="group" aria-label="Time before decision">{horizons.map(([key,label])=>
        <button key={key} type="button" aria-pressed={clock===key} onClick={()=>setClock(key)}>{label}</button>)}</div>
    </div>
    <div className="ko-note" aria-live="polite">
      <b>{chosen.aligned} of {chosen.n} threshold forecasts leaned the right way.</b>{" "}
      We could score {chosen.used} of {calendar.length} meetings. Among the forecasts that put at least 90% on one side,
      {" "}{chosen.reliable} of {chosen.strong} were right. Coverage is selective, and several thresholds can settle together.
    </div>
    <Evidence clock={clock}/>
    <section className="mx-card ko-pair">
      <div>
        <h3>Did forecasts improve in the last week?</h3>
        <p>Same {pair.day.n} thresholds at both times · {pair.day.used} meetings</p>
        <Bars ceiling={.1} values={[["7 days",pair.week.kalshi,"var(--mx-blue)"],["24 hours",pair.day.kalshi,"var(--mx-up)"]]}/>
      </div>
      <div className="ko-impact">
        <b>Two meetings explain {(100*stress.share).toFixed(1)}% of the improvement</b>
        <p>The Brier score improved at {stress.improved} meetings and worsened at {stress.worse}. Dropping {stamp(stress.dates[0])} and {stamp(stress.dates[1])} reduces the average gain to {format(stress.lessTwo)}. We selected those dates after scoring.</p>
      </div>
    </section>
    <Meetings clock={clock}/>
    <details className="mx-card"><summary>Audit the forecast rules</summary>
      <p>For each meeting, we checked six levels from 75 basis points below the previous upper rate through 50 basis points above it, in steps of 25. We verified wording, settlement and Fed outcomes. Ambiguous wording, unavailable strikes and stale or one-sided quotes are excluded.</p>
      <p>We took the last hourly bar ending no more than six hours before each cutoff. A positive bid and an ask below $1 were required. The midpoint is a proxy for market expectations. Timestamps describe bars, and neither quote freshness nor available size is guaranteed. Archive retrieved {study.archived}.</p>
      <p>We averaged squared forecast errors first within meetings and then across them. The prior-decisions forecast adds one yes and one no to earlier outcomes at that same distance from the prior rate. The hold forecast assumes the previous rate persists. These scores measure event prediction. They say nothing about an achievable investment return.</p>
      <Robustness/>
      <div className="ko-links">
        <a href="https://docs.kalshi.com/api-reference/historical/get-historical-market-candlesticks" target="_blank" rel="noreferrer">Kalshi archive ↗</a>
        <Link to="/experiments/replay/fed">Fed sources and returns</Link>
        <Link to="/experiments/replay/odds">Order book study</Link>
      </div>
    </details>
  </div>
}
