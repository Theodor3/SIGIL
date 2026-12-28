import { useState } from "react";
import data from "./conviction.json";
import regimes from "./regimes.json";
import "./conviction.css";

const { trail, latest } = regimes;
const last = trail.dates.length - 1;
type Ticker = keyof typeof trail.stocks;
type Era = "all" | "earlier" | "recent";
const tickers = Object.keys(trail.stocks) as Ticker[];
const points = (x: number, n=2) => (x > 0 ? "+" : "") + x.toFixed(n);
const bounds = (ci: (number | null)[], n=2) =>
  ci[0] == null || ci[1] == null ? "Too few quarters" : points(ci[0],n) + " to " + points(ci[1],n);
const initial = tickers.reduce((a,b) => trail.stocks[a][last][1] >= trail.stocks[b][last][1] ? a : b);
const volByQuarter = new Map([...regimes.earlier.waves,...regimes.recent.waves]
  .map(w => [w.quarter,w.states.vol]));
const maxMove = Math.ceil(2*Math.max(...Object.values(trail.stocks).flatMap(path=>path.map(p=>p[1]))))/2;

function Context() {
  const v = latest.values;
  return <div className="mc-snapshot" aria-label="Archived market conditions">
    <div><small>SPY volatility · 21 days</small><b>{latest.vol21.toFixed(1)}%</b>
      <small>Annualized · {latest.vol252.toFixed(1)}% over 252 days</small></div>
    <div><small>USO vs SPY · 63 days</small><b>{points(v.oil)} pp</b><small>Oil fund minus the market</small></div>
    <div><small>SPY vs 200-day average</small><b>{points(v.trend)}%</b><small>Distance from trend</small></div>
    <div><small>Energy correlation</small><b>{(v.corr/100).toFixed(2)}</b><small>10 stock pairs · 63 days</small></div>
  </div>;
}

function PriceHistory() {
  const [name, pick] = useState<Ticker>(initial);
  const [at, seek] = useState(last);
  const path = trail.stocks[name];
  const [move,size,aligned,strong] = path[at];
  const x = (i:number) => 100*i/last;
  const y = (v:number) => 50-50*v/maxMove;
  const norm = (r:number[])=>Math.sign(r[0])*r[1];
  return <div className="mc-grid">
    <div>
      <div className="pl-row"><h3>21-session move vs peers</h3><b>{trail.dates[at]}</b></div>
      <div className="mc-stock pl-caption"><span>Stock</span><span>Gap</span><span>Size</span><span>Days</span></div>
      {tickers.map(t => {
        const [gap, units, count, flag] = trail.stocks[t][at];
        return <button type="button" key={t} className="mc-stock" aria-label={"Track "+t}
          aria-pressed={t===name} onClick={()=>pick(t)}>
          <b>{t}{flag===1 && <span className="mc-dot" aria-label="strong"> ●</span>}</b>
          <span>{points(gap)} pp</span><span>{units.toFixed(2)}×</span><span>{count}/21</span>
        </button>;
      })}
      <p>Select a stock to follow it through time. A dot marks moves at least 1× their usual size with 12 or more days moving the same way.</p>
    </div>
    <figure>
      <div className="pl-row"><h3>{name} · Relative move in typical swings</h3>
        <button className="mc-reset" type="button" onClick={()=>seek(last)} disabled={at===last}>Latest close</button></div>
      <div className="pl-plot mc-plot" onPointerMove={e=>{
        if(e.pointerType!=="mouse")return;
        const box=e.currentTarget.getBoundingClientRect();
        seek(Math.min(last,Math.max(0,Math.round(last*(e.clientX-box.left)/box.width))));
      }}>
        {[-2,-1,0,1,2].filter(v=>Math.abs(v)<=maxMove).map(v=>
          <div key={v} className={"pl-rule"+(v===0?" mc-zero":"")} style={{top:y(v)+"%"}}><span>{v}×</span></div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline fill="none" stroke="#95bafb" strokeWidth={2} vectorEffect="non-scaling-stroke"
            points={path.map((r,i)=>x(i)+","+y(norm(r))).join(" ")}/>
        </svg>
        {path.map((r,i)=>r[3]===1 && <span key={i} className="mc-marker" aria-hidden="true"
          style={{left:x(i)+"%",top:y(norm(r))+"%"}}/>)}
        <div className="pl-cross" style={{left:x(at)+"%"}}/>
        <span className="mc-marker current" style={{left:x(at)+"%",top:y(norm(path[at]))+"%"}}/>
      </div>
      <input type="range" aria-label="Conviction date" aria-valuetext={trail.dates[at]} min="0" max={last}
        value={at} onChange={e=>seek(Number(e.target.value))}/>
      <div className="pl-row"><small>{trail.dates[0]}</small><small>{trail.dates[last]}</small></div>
      <figcaption aria-live="polite"><b>{name} · {strong===1?"Strong":"Below threshold"}</b>
        {" "}· {points(move)} pp against peers, {size.toFixed(2)}× its typical swing, {aligned} of 21 days aligned.
      </figcaption>
    </figure>
  </div>;
}

function HistoryTest() {
  const [era, change]=useState<Era>("all");
  const s=data[era], score=s.calibration;
  const events = data.events.filter(r=>era==="all" || r.era===era);
  return <section className="mc-test">
    <div className="pl-row"><h2>Did conviction make the market more accurate?</h2>
      <label>Conviction sample <select value={era} onChange={e=>change(e.target.value as Era)}>
        <option value="all">All reports</option><option value="earlier">2012–20 · earlier</option>
        <option value="recent">2020–26 · recent</option>
      </select></label></div>
    <p>We checked {s.n} reports in {s.waves} fiscal quarters. Did the stock’s direction against peers before its 8-K agree with the subsequent seasonal earnings surprise?</p>
    <div className="mc-grid">
      <div>
        {([["Strong",s.strong],["Other",s.other]] as const).map(([label,group])=>
          <div className="mc-cohort" key={label}>
            <div className="pl-row"><span>{label} · {group.hits} of {group.n} agreed</span><b>{group.hitPct.toFixed(1)}%</b></div>
            <div className="mc-track"><div style={{width:group.hitPct+"%"}}/></div>
          </div>)}
        <small>The vertical mark is 50%. Strong minus other was {points(s.hitGapPp)} pp. The 95% range was {bounds(s.hitCI)} pp.</small>
      </div>
      <div>
        <h3>How far did prices reverse after the report?</h3>
        <div className="rg-row"><span>Strong moves</span><b>{points(s.strong.reversalPp)} pp</b></div>
        <div className="rg-row"><span>Other moves</span><b>{points(s.other.reversalPp)} pp</b></div>
        <small>Strong minus other · {points(s.reversalGapPp)} pp. The 95% range was {bounds(s.reversalCI)} pp. Positive outcomes mean the prior move reversed against peers over the next 21 sessions.</small>
      </div>
    </div>
    <p>The strong group was more accurate in the older sample and less accurate recently. The difference is uncertain in both periods.</p>
    <details><summary>Check confidence by volatility and forecast accuracy</summary>
      <p>Each cell counts reports where the stock’s direction agreed with the EPS surprise. The volatility label is fixed at the fiscal quarter end. Small groups can swing on a handful of reports.</p>
      {[true,false].map(high=><div className="rg-row" key={String(high)}>
        <span>{high?"Elevated volatility":"Normal or lower volatility"}</span>
        <div>{[true,false].map(flag=>{
          const subset=events.filter(r=>volByQuarter.get(r.wave)===high && r.strong===flag);
          return <div key={String(flag)}>{flag?"Strong":"Other"} · {subset.filter(r=>r.hit).length}/{subset.length}</div>;
        })}</div>
      </div>)}
      <p>After eight quarters of history we estimated the chance of agreement using only earlier reports. For {score.n} forecasts we compared direction alone against direction plus strength. The Brier score averages squared probability errors. Lower is better.</p>
      <div className="rg-row"><span>Always 50%</span><b>0.2500</b></div>
      <div className="rg-row"><span>Direction only</span><b>{score.directionBrier.toFixed(4)}</b></div>
      <div className="rg-row"><span>Direction and strength</span><b>{score.convictionBrier.toFixed(4)}</b></div>
      <p>Improvement · {points(score.gain,4)}. The 95% range was {bounds(score.ci,4)}. The model updates between quarters. We resampled adjacent pairs of reporting quarters 5,000 times.</p>
    </details>
    <details><summary>Inspect conviction before individual reports</summary>
      <div className="pl-scroll" tabIndex={0} role="region" aria-label="Conviction observations"><table>
        <thead><tr>{["Report","Last close","Gap","Size","Days","Strong","EPS sign","Agreed","Reversal"].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{events.slice().reverse().map(r=><tr key={r.ticker+r.period}>
          <td>{r.ticker} {r.wave}</td><td>{r.through}</td><td>{points(r.movePp)} pp</td><td>{r.size.toFixed(2)}×</td>
          <td>{r.aligned}/21</td><td>{r.strong?"Yes":"No"}</td><td>{r.epsSign>0?"Positive":"Negative"}</td>
          <td>{r.hit?"Yes":"No"}</td><td>{points(r.reversalPp)} pp</td>
        </tr>)}</tbody>
      </table></div>
    </details>
    <small>We compare seasonal GAAP earnings per share with the company’s own history. We have no analyst consensus or direct measure of investor beliefs. <a href="https://github.com/Theodor3/SIGIL/blob/main/research/paper_league/market_conviction.md" target="_blank" rel="noreferrer">Conviction methods ↗</a></small>
  </section>;
}

export default function Conviction() {
  return <>
    <section id="market-conviction" className="mc-panel">
      <div className="pl-row"><h2>Market conviction</h2><small>Archived through {latest.through} · Yahoo adjusted closes</small></div>
      <Context/>
      <p>These market readings stay fixed at {latest.through}. Below, track how far each stock moved against its four peers and how steadily it moved. The last {trail.dates.length} sessions are historical observations, independent of any upcoming report.</p>
      <PriceHistory/>
      <small>One typical swing is the volatility of the stock’s daily gap against peers over the previous 126 sessions, scaled to 21 sessions. The two windows share no returns. Strength describes the move. We test its accuracy separately below.</small>
    </section>
    <HistoryTest/>
  </>;
}
