import { useEffect, useState } from "react";
import PathsWorker from "./paths.worker?worker&inline";
import { contenders, type ChallengeResult, type Contender } from "./challenge";
import { count, modelNames, pct, type Instrument } from "./scenario";
import { downloadJson } from "./download";
import ForecastGap from "./ForecastGap";
import { forecastGap } from "./gap";
import SeedStress from "./SeedStress";

const names:Record<Contender,string> = {flat:"No change", historical:"History", ...modelNames};

function Results({result, sample, sessions}:{result:ChallengeResult; sample:Instrument; sessions:number}) {
  const {scores,rows} = result;
  const [index,setIndex] = useState(rows.length-1);
  const [focus,setFocus] = useState<Contender>("historical");
  if (!scores) return <p className="qt-warning">{result.available
    ? "Every window exceeded the calibration limit."
    : "Need "+count(result.required)+" closes. Choose a longer test history above."}</p>;
  const ranked = [...contenders].sort((a,b)=>scores[a].pinballBps-scores[b].pinballBps);
  const maxLoss = Math.max(.01,...ranked.map(k=>scores[k].pinballBps));
  const best = ranked.filter(k=>scores[k].pinballBps===scores[ranked[0]].pinballBps);
  const row = rows[index];
  const bands = Object.values(row.predictions);
  const low = Math.min(-.001,row.actual,...bands.map(b=>b.p05));
  const high = Math.max(.001,row.actual,...bands.map(b=>b.p95));
  const pos = (v:number) => 3+94*(v-low)/(high-low);
  const pick = row.predictions[focus];
  const inside = row.actual>=pick.p05 && row.actual<=pick.p95;
  return <>
    <p className="qt-summary">{best.map(k=>names[k]).join(" / ")} had the lowest loss across {rows.length} of {result.available} complete windows.
      {" "}Latest 48 considered · {result.skipped} skipped · {rows[0].date} to {rows[rows.length-1].endDate}.</p>
    <div className="qt-research-grid">
      <div>
        <h3>Forecast loss <small>Lower is better · basis points</small></h3>
        <table aria-label="Forecast loss by model">
          <thead><tr><th>Forecast</th><th>Loss ↓</th><th>Coverage</th><th>Median error</th></tr></thead>
          <tbody>{ranked.map(k=>{
            const s=scores[k];
            return <tr key={k} data-selected={k===focus}>
              <th scope="row"><button type="button" className="qt-text" aria-pressed={k===focus}
                onClick={()=>setFocus(k)} aria-label={"Inspect "+names[k]}>{names[k]}</button></th>
              <td><div className="qt-loss"><i style={{width:s.pinballBps/maxLoss*100+"%"}}/>{s.pinballBps.toFixed(2)}</div></td>
              <td>{pct(s.coverage)}</td><td>{s.medianAEbps.toFixed(1)}</td>
            </tr>;
          })}</tbody>
        </table>
        <p>Coverage is the share inside each 90% range. Median error measures the typical absolute miss of the middle forecast. Small differences may be noise.</p>
      </div>
      <div>
        <h3>Inside one forecast <small>{row.date} → {row.endDate}</small></h3>
        <div className="qt-row qt-band-key">
          <span>5th to 95th percentile · dot at median</span>
          <b>Actual {pct(row.actual,2)}</b>
        </div>
        <div className="qt-ranges">
          {ranked.map(k=>{
            const b=row.predictions[k];
            return <button type="button" key={k} aria-pressed={focus===k} onClick={()=>setFocus(k)}
              aria-label={names[k]+" forecast range "+pct(b.p05,2)+" to "+pct(b.p95,2)}>
              <span>{names[k]}</span>
              <span className="qt-range-line">
                <i style={{left:pos(b.p05)+"%",width:(pos(b.p95)-pos(b.p05))+"%"}}/>
                <b style={{left:pos(b.p50)+"%"}}/><u style={{left:pos(row.actual)+"%"}}/>
              </span>
            </button>;
          })}
          <div className="qt-range-axis"><span>{pct(low)}</span><span>{pct(high)}</span></div>
        </div>
        <input aria-label="Inspect model window" type="range" min={1} max={rows.length} value={index+1}
          aria-valuetext={row.date+" to "+row.endDate} onChange={e=>setIndex(+e.target.value-1)}/>
        <p aria-live="polite"><b>{names[focus]}</b> · {pct(pick.p05,2)} to {pct(pick.p95,2)} · median {pct(pick.p50,2)} · <span className={inside?"qt-up":"qt-warning"}>{inside?"Inside":"Outside"}</span></p>
      </div>
    </div>
    <ForecastGap result={result} focus={focus}/>
    <SeedStress result={result} focus={focus} sample={sample} sessions={sessions}/>
  </>;
}

export default function ModelChallenge({sample,sessions}:{sample:Instrument;sessions:number}) {
  const [result,setResult] = useState<ChallengeResult|null>(null);
  const [error,setError] = useState("");
  // Parent keys this panel by history and horizon. Changing either aborts the old worker.
  useEffect(()=>{
    let worker:Worker|undefined;
    function fail(){worker?.terminate();setError("Cannot run this comparison in the local worker.")}
    const timer=setTimeout(()=>{
      try {
        worker=new PathsWorker();
        worker.onmessage=({data}:{data:{result?:ChallengeResult;error?:string}})=>{
          if(data.result)setResult(data.result);
          else setError(data.error||"Comparison failed.");
          worker?.terminate();
        };
        worker.onerror=fail;
        worker.postMessage({dates:sample.dates,closes:sample.closes,sessions});
      } catch { fail() }
    },100);
    return ()=>{clearTimeout(timer);worker?.terminate()};
  },[sample,sessions]);
  return <section className="qt-panel qt-challenge" aria-label="Model comparison" aria-busy={!result&&!error}>
    <div className="qt-row">
      <h2>Which model captured the range?</h2>
      <button type="button" disabled={!result?.scores} onClick={()=>downloadJson("sigil-model-scores.json",{
        schema:"sigil.quant.challenge.v1",paperOnly:true,instrument:sample.id,source:sample.source,
        sessions,units:"Decimal returns, annual volatility, loss and median absolute error in bp",result,
        comparison:result && forecastGap(result),
      })}>Export model scores</button>
    </div>
    <p><strong>{sample.ticker} · {sessions} sessions</strong> · Uses the test history above. {sample.group==="Sigil strategies"?"Returns include portfolio costs.":"Gross returns with fixed assumptions."} Scenario sliders and extra trading costs do not enter this comparison.</p>
    {error?<p role="alert">{error}</p>:result?<Results result={result} sample={sample} sessions={sessions}/>:<p role="status">Replaying past forecasts…</p>}
    <details><summary>How forecasts are scored</summary>
      <p>Each test starts after 252 sessions of history and moves forward by a full horizon. History uses every overlapping return of that length in the prior 252 sessions. No change predicts zero for all percentiles. Outcomes never overlap. We retain the latest 48 complete windows and skip any with starting volatility over 300% for every model.</p>
      <p>Each model runs 1,536 paths per window with a date seed, zero drift input, no catalyst and annualized volatility from 63 prior returns. Log OU reverts to the geometric mean of 63 closes. Heston uses the same starting and long-run volatility, correlation −0.6 and volatility of variance 0.5. Both reversion speeds are 4 per year. Merton uses three jumps per year with mean log jump −4% and standard deviation 8%.</p>
      <p>Pinball loss scores the 5th, 50th and 95th percentiles equally. At percentile q, an actual return above the forecast costs q times the gap, and one below costs (1 − q) times the gap. This measures forecast accuracy. Trading profitability requires a separate test.</p>
    </details>
  </section>;
}
