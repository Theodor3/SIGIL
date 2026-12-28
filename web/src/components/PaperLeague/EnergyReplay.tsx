import { useState } from "react";
import data from "./energyReplay.json";

const labels = {reversal:"Reversal", equal:"Equal weight", momentum:"Momentum", eps:"EPS sign"};
type Book = keyof typeof labels;
type Source = "iex" | "earlier" | "yahooRecent";
const strategies = Object.keys(labels) as Book[];
const colors = {reversal:"#7ae6d3", momentum:"#f5c277", eps:"#c0a8ff", equal:"#b5bed3"};
const cash = (n:number) => n.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
const signed = (n:number) => (n>0?"+":"")+n.toFixed(2);

function WealthChart({source}:{source: Source}) {
  const {curves, dates} = data[source];
  const [at, choose] = useState(dates.length-1);
  const relative = (key: Book, index:number) => 100*(curves[key][index]/curves.equal[index]-1);
  const range = Math.max(5,5*Math.ceil(Math.max(...strategies.flatMap(k =>
    dates.map((_,i)=>Math.abs(relative(k,i)))))/5));
  const x = (i:number) => 100*i/(dates.length-1);
  const y = (v:number) => 50-50*v/range;
  return <figure className="pi-wealth">
    <div className="pl-row"><h3>Wealth relative to equal weight</h3><b>{dates[at]}</b></div>
    <div className="pl-plot" onPointerMove={e=>{
      if(e.pointerType !== "mouse")return;
      const box=e.currentTarget.getBoundingClientRect();
      choose(Math.max(0,Math.min(dates.length-1,Math.round((e.clientX-box.left)/box.width*(dates.length-1)))));
    }}>
      {[range,range/2,0,-range/2,-range].map(v=>
        <div className="pl-rule" key={v} style={{top:y(v)+"%"}}><span>{v}%</span></div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {[...strategies].reverse().map(key=>
          <polyline key={key} vectorEffect="non-scaling-stroke" stroke={colors[key]}
            strokeWidth={key==="reversal"?2.5:1.5} strokeDasharray={key==="equal"?"4 3":undefined}
            fill="none" points={dates.map((_,i)=>x(i)+","+y(relative(key,i))).join(" ")}/>)}
      </svg>
      <div className="pl-cross" style={{left:x(at)+"%"}}/>
    </div>
    <input type="range" min={0} max={dates.length-1} value={at} aria-label="Energy replay date"
      aria-valuetext={dates[at]} onChange={e=>choose(Number(e.target.value))}/>
    <div className="pl-row"><small>{dates[0]}</small><small>{dates[dates.length-1]}</small></div>
    <div className="pi-readout" aria-live="polite">{strategies.map(key=>
      <span key={key}><i style={{background:colors[key]}}/>{labels[key]} <b>{signed(relative(key,at))}%</b></span>)}</div>
    <figcaption>Each line compares account value with equal weighting on the same date. Slide through the monthly marks. The table always shows final results.</figcaption>
  </figure>;
}

export default function EnergyReplay() {
  const [source, select]=useState<Source>("iex");
  const sample=data[source];
  const {rows}=sample;
  const delta=rows.reversal.equity-rows.equal.equity;
  const omitted=Object.values(sample.omission);
  return <section className="pi-energy" id="energy-replay">
    <div className="pl-row">
      <h2>What if we trade the reversal using prices alone?</h2>
      <div className="pi-controls"><label>Portfolio sample
        <select value={source} onChange={e=>select(e.target.value as Source)}>
          <option value="iex">IEX · recent</option><option value="earlier">Yahoo · earlier only</option>
          <option value="yahooRecent">Yahoo · recent cross-check</option>
        </select>
      </label></div>
    </div>
    <p>Each simulated account starts with {cash(data.initial)} split across five energy stocks. Reversal gives more weight to stocks that lagged their peers before the filing and less to leaders. Momentum does the opposite.</p>
    <div className="pi-highlight">
      <strong className={delta>=0?"gain":"loss"}>{signed(100*delta/rows.equal.equity)}%</strong>
      <div>Reversal finished {cash(Math.abs(delta))} {delta>=0?"ahead of":"behind"} equal weighting after costs. The result changed direction across periods. We chose this test after seeing the event results.</div>
    </div>
    <div className="pi-pair">
      <WealthChart key={source} source={source}/>
      <div>
        <h3>Final balances · {sample.reports} filings</h3>
        {strategies.map(key=><div className="pi-row" key={key}>
          <span><i style={{background:colors[key]}}/>{labels[key]}<br/>
            <small>{rows[key].maxDrawdownPct.toFixed(1)}% drawdown · {cash(rows[key].cost)} costs</small></span>
          <span><b>{cash(rows[key].equity)}</b><br/><small>{signed(rows[key].returnPct)}%</small></span>
        </div>)}
        <p>Separate from the 36-stock contest. All four portfolios hold only these five energy stocks. Large sector moves affect every result.</p>
      </div>
    </div>
    <details><summary>Inspect the reversal rules and cost sensitivity</summary>
      <p>At the first full close after a 10-Q, we compare each stock with the four peers over 21 sessions ending before its earlier 8-K candidate. Reversal and momentum use the direction of that move. Only the EPS comparison uses the earnings number.</p>
      <p>Scores last 21 sessions. All portfolios rebalance at the next open on the same {sample.reviews} review dates. Costs are {data.bps} basis points per purchase or sale. No shorting, borrowing or final liquidation.</p>
      <p>Reversal minus equal weight in cumulative return was {signed(sample.gap)} percentage points. Charging 25 basis points per side gave {signed(sample.stress)} points. Removing one of {sample.waves} reporting quarters at a time gave {signed(Math.min(...omitted))} to {signed(Math.max(...omitted))} points.</p>
      <p>The issuer list and period boundaries come from the earlier earnings study. Both recent samples cover the same dates.
        {" "}<a href="https://github.com/Theodor3/SIGIL/blob/main/research/paper_league/reversal_replay.md" target="_blank" rel="noreferrer">Replay methods ↗</a></p>
    </details>
  </section>;
}
