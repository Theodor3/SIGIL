import { useState } from "react";
import results from "./study.json";
import "./study.css";

const bands=["Under 0.05","0.05 to <0.10","0.10 to <0.15","0.15 to <0.20","0.20 and up"];
const signed=(v:number)=>(v<0?"−":"+")+Math.abs(v).toFixed(3);
const {train,later,pairs,xom}=results;

export default function RelationshipStudy(){
  const [percent,setPercent]=useState(false);
  const show=(n:number)=>percent?(100*n/pairs).toFixed(1)+"%":String(n);
  return <section className="ll-study" aria-label="Historical lead-lag results">
    <div className="ll-intro">
      <div>
        <p className="ll-kicker">39 tickers · December 2016 – February 2026</p>
        <h2>Most of the correlation faded</h2>
        <p>We chose each pair’s strongest delay in the first 70% of the data. When we tested those delays on later returns, {later.counts[0]} of {pairs} pairs had an absolute correlation below 0.05.</p>
      </div>
      <div className="ll-stat">
        <p>Median absolute correlation</p>
        <strong>{train.median.toFixed(3)} <span>→</span> {later.median.toFixed(3)}</strong>
        <p>{results.retained} kept their sign · {results.reversed} reversed</p>
      </div>
    </div>
    <div className="ll-grid">
      <figure>
        <div className="ll-heading">
          <h3>Strength by period</h3>
          <div role="group" aria-label="Chart units">
            <button aria-pressed={!percent} onClick={()=>setPercent(false)}>Pairs</button>
            <button aria-pressed={percent} onClick={()=>setPercent(true)}>Percent</button>
          </div>
        </div>
        <div className="ll-legend"><span>Training</span><span>Held out</span></div>
        {bands.map((label,i)=><div className="ll-row" key={label}>
          <span>{label}</span>
          <div>{[train,later].map((group,j)=>
            <div className="ll-track" key={j}>
              <i style={{width:100*group.counts[i]/pairs+"%"}}/>
              <strong><span className="sr-only">{j===0?"Training":"Held out"} </span>{show(group.counts[i])}</strong>
            </div>)}</div>
        </div>)}
        <figcaption>Bars share a scale of {percent?"0 to 100%":"0 to 741 pairs"}. We grouped correlations by magnitude, regardless of sign.</figcaption>
      </figure>
      <figure>
        <h3>Exxon and Chevron moved together</h3>
        <p>Exxon’s apparent seven-session lead disappeared. The same-day relationship stayed strong.</p>
        <table>
          <thead><tr><th>Return timing</th><th>r</th><th>Cov (pp²)</th></tr></thead>
          <tbody>{([
            ["7 sessions · training",xom.train],["7 sessions · later",xom.later],["Same day · later",xom.same]
          ] as const).map(([label,stat])=>
            <tr key={label}><th>{label}</th>
              <td className={stat.r<0?"ll-red":""}>{signed(stat.r)}</td><td>{signed(stat.cov)}</td></tr>
          )}</tbody>
        </table>
        <figcaption>Correlation (r) ranges from −1 to +1. Covariance uses squared percentage points (pp²).</figcaption>
        <p className="ll-check"><b>{xom.passed} of {xom.peers}</b> Exxon comparisons cleared the time-shift check.</p>
      </figure>
    </div>
    <p className="ll-foot">These figures use a fixed historical basket. The scanner opens with a separate five-ETF example and accepts local price files.</p>
  </section>;
}
