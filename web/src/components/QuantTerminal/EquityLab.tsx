import { useState } from "react";
import archive from "./equityData.json";
import league from "../PaperLeague/directional.json";
import { assets } from "./instruments";
import { count, pct, signed, type Instrument } from "./scenario";
import type { EquityVolatility, VolBucket } from "./volatility";
import "./equity.css";

const labels = {rolling:"21 sessions",ewma:"EWMA",har:"Multi-scale"};
const methods = Object.keys(labels) as (keyof typeof labels)[];
const stocks = archive.stocks;
const winners = methods.map(m=>stocks.filter(s=>methods.every(k=>k===m||s.stats.scores[m].qlike<s.stats.scores[k].qlike)).length);
const comparisons = stocks.filter(s=>s.stats.low.n>=10&&s.stats.high.n>=10);
const bigger = comparisons.filter(s=>s.stats.high.absMove!>s.stats.low.absMove!).length;
const stronger = comparisons.filter(s=>s.stats.high.excess!>s.stats.low.excess!).length;
const earnings:Record<string,number> = league.first.models.earnings.scores;
const corr=(n:number|null)=>n===null?"—":signed(n,2);

function Magnitude({stats:s}:{stats:EquityVolatility}) {
  const limit=Math.max(.0001,s.low.absMove??0,s.high.absMove??0);
  return <>
    <h3>What happened over the next five sessions?</h3>
    <p>High means trailing volatility above {pct(s.threshold)}. The cutoff comes from earlier data.</p>
    {(["low","high"] as const).map(k=>{
      const b:VolBucket=s[k];
      return <div className="qx-bar" key={k}>
        <span>{k==="low"?"Low":"High"} · {b.n}</span>
        <i><b style={{width:100*(b.absMove??0)/limit+"%"}}/></i>
        <b>{pct(b.absMove,2)}</b>
      </div>;
    })}
    <p>Bars show average absolute price changes, including declines.</p>
    <div className="qx-line qt-label"><span>Direction</span><span>Low</span><span>High</span></div>
    {([["Stock return","signedMove"],["vs SPY¹","excess"],["Beat SPY","beatSpy"]] as const).map(([title,k])=>
      <div key={k} className="qx-line"><span>{title}</span>{[s.low,s.high].map((b,i)=>
        <b key={i}>{k==="excess"&&b[k]!==null?signed(b[k]*100,2)+" pp":pct(b[k],2)}</b>)}</div>)}
    <p>¹ Mean stock return less SPY, in percentage points. Gross returns. {Math.min(s.low.n,s.high.n)<10&&"Fewer than 10 observations in at least one group."}</p>
  </>;
}

type Props = {asset:Instrument;choose:(asset:Instrument)=>void;applyVol:(vol:number)=>void};
export default function EquityLab({asset,choose,applyVol}:Props) {
  const active=stocks.find(row=>asset.id==="index-"+row.ticker);
  const [ticker,setTicker]=useState(active?.ticker??"NVDA");
  const [query,setQuery]=useState("");
  const row=stocks.find(a=>a.ticker===ticker)??stocks[0];
  const s:EquityVolatility=row.stats;
  const instrument=assets.find(a=>a.id==="index-"+row.ticker)!;
  const found=stocks.filter(a=>(a.ticker+" "+a.name).toUpperCase().includes(query.trim().toUpperCase()));
  const selected=instrument===asset;
  const inLeague=league.names.includes(row.ticker);
  return <section className="qt-panel qt-equities" aria-label="Equities and volatility">
    <div className="qt-row">
      <h2>Does volatility predict size or direction?</h2>
      <span className="qt-badge">{stocks.length} equities · {archive.through}</span>
    </div>
    <p className="qt-summary">After high volatility, {bigger} of {comparisons.length} stocks had larger moves. Only {stronger} had better returns relative to SPY. Each comparison needs 10 later windows per group.</p>
    <div className="qt-row qx-tools">
      <input type="search" placeholder="Ticker or company" aria-label="Search equities" value={query}
        onChange={e=>{const value=e.target.value;setQuery(value);
          const exact=stocks.find(a=>a.ticker===value.trim().toUpperCase());
          if(exact)setTicker(exact.ticker);
        }}/>
      <select aria-label="Equity history" value={row.ticker} onChange={e=>{setTicker(e.target.value);setQuery("")}}>
        {!found.includes(row)&&<option value={row.ticker}>{row.ticker} · selected</option>}
        {found.map(a=><option key={a.ticker} value={a.ticker}>{a.ticker} · {a.name}</option>)}
      </select>
      {!found.length?<small>No match · {row.ticker} retained</small>:<small>{found.length} matches</small>}
      {!selected&&<button className="qt-text" type="button" onClick={()=>choose(instrument)}>Load {row.ticker} in simulator →</button>}
    </div>
    <h3>{row.ticker} · {row.name}</h3>
    <p>{count(row.n)} adjusted closes · {s.start} to {s.end} · Test from {s.split} through {s.testEnd} · {s.testN} windows</p>
    <div className="qx-metrics">
      <div>21-day vol<b>{pct(s.vol21)}</b></div><div>63-day vol<b>{pct(s.vol63)}</b></div>
      <div>SPY beta<b>{corr(s.beta)}</b></div><div>Oil · USO r<b>{corr(row.oilCorr)}</b></div>
      <div>Gas · UNG r<b>{corr(row.gasCorr)}</b></div>
      <div>EPS tilt<b>{earnings[row.ticker]!==undefined?corr(earnings[row.ticker]):"—"}</b></div>
    </div>
    <div className="qx-grid">
      <div><Magnitude stats={s}/></div>
      <div>
        <h3>Which forecast tracked risk?</h3>
        <p>Lower QLIKE means smaller variance forecast errors. Volatility forecasts are annualized.</p>
        <div className="qx-line qt-label"><span>Method</span><span>QLIKE ↓</span><span>Next 5</span></div>
        {methods.map(m=>{
          const v=s.scores[m];
          const best=methods.every(k=>k===m||v.qlike<s.scores[k].qlike);
          return <div key={m} className={"qx-line"+(best?" qx-best":"")}>
            <span>{labels[m]}</span><b>{v.qlike.toFixed(3)}</b>
            {selected?<button type="button" disabled={v.forecastVol>3} aria-label={"Simulate "+labels[m]+" volatility"}
              onClick={()=>applyVol(v.forecastVol)}>{pct(v.forecastVol)} ↗</button>:<b>{pct(v.forecastVol)}</b>}
          </div>;
        })}
        <p>{selected?"Choose a forecast to apply its volatility to a five-session simulation. Other scenario inputs stay in place.":"Load this stock in the simulator to use one of these forecasts. Changing instruments resets the workspace."}</p>
        <p>Lowest loss across the sample · {methods.map((m,i)=>labels[m]+" "+winners[i]).join(" · ")} stocks.</p>
      </div>
    </div>
    <details><summary>Study links, inputs and limits</summary>
      <p>SPY beta uses daily simple returns over the available history. Oil and gas show 63-session correlations with two energy funds. The funds can diverge from spot commodities. Missing values stay blank.</p>
      {inLeague?<p>Sigil’s directional paper study, {league.first.close} · {league.first.models.earnings.note} The EPS tilt measures relative earnings surprise. {league.first.models.supply.note} {league.first.models.commodity.note}</p>:
        <p>{row.ticker} is outside the original 36-name directional paper study. No earnings tilt supplied.</p>}
      <p>The EPS snapshot and energy correlations provide separate context. Neither enters the historical volatility fits. Names were selected with hindsight and histories vary by listing date. Adjusted prices can be revised. The companies share market shocks.</p>
      <p>Coverage limits · {archive.skipped.join(" · ")}. WBD lacked sufficient history. MARA and MRNA each have at least one daily move above 80% in magnitude. We retained those observations.</p>
      <p>Yahoo Finance daily adjusted closes. First 70% for training, then consecutive five-session windows. We freeze the high-volatility threshold at the training median of 21-session annualized root mean squared log returns. Later windows update only the inputs. Return comparisons use no trading costs.</p>
      <p>Following <a href="https://doi.org/10.1093/jjfinec/nbp001">Corsi’s multi-scale approach</a>, we fit nonnegative ridge regression on 1, 5 and 21-session mean squared close-to-close log returns with a 0.10 penalty on scaled slopes. These are daily proxies. EWMA uses 0.94 decay. The baseline uses 21 sessions.</p>
      <p>For <a href="https://public.econ.duke.edu/~ap172/Patton_vol_proxies_JoE_2011.pdf">variance scoring</a>, divide the realized mean square by its forecast. QLIKE averages this ratio minus its natural log minus one. Both inputs have a floor of 10⁻¹². The displayed next-five estimates are scenarios awaiting outcomes.</p>
    </details>
  </section>;
}
