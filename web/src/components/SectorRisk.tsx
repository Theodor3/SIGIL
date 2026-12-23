import { useState } from "react";
import audit from "../data/sectorAudit.json";
import report from "../data/sectorRisk.json";
import "./SectorRisk.css";

const median = (values: number[]) => [...values].sort((a,b) => a-b)[Math.floor(values.length/2)];
const pct = (value: number) => (value * 100).toFixed(2) + "%";
const pp = (value: number) => (value > 0 ? "+" : "") + (value * 100).toFixed(2) + " pp";
const labels = report.arms;
const primary = report.panels.find(p => p.cost === 10 && p.span === "all")!.rows;
const fullWins = (arm: number) => primary.filter(row => row.annual[arm] > row.annual[0]).length;
const spans = [["all","Full period"],["early","First half"],["late","Second half"]];
const rules = [
  "Rank by trailing return and split equally among six stocks.",
  "Subtract the sector average before ranking. Split equally among six stocks.",
  "Rank by trailing return. Give calmer stocks more weight.",
  "Subtract sector averages and weight the six leaders by inverse volatility.",
  "Rebalance all 36 stocks at equal weights.",
  "Hold the S&P 500 ETF and charge the same cost each cycle."
];

export default function SectorRisk() {
  const [span, setSpan] = useState("all");
  const [cost, setCost] = useState(10);
  const [base, setBase] = useState(0);
  const [offset, setOffset] = useState(0);
  const [arm, setArm] = useState(3);
  const {rows} = report.panels.find(p => p.cost === cost && p.span === span)!;
  const stats = labels.map((name, i) => {
    const gaps = rows.map(row => row.annual[i]-row.annual[base]);
    return { name, gaps, gap:median(gaps), wins:gaps.filter(v=>v>0).length,
      growth:median(rows.map(r => r.annual[i])), worst:Math.min(...rows.map(r=>r.drawdown[i])) };
  });
  const selected = stats[arm];
  const scale = Math.max(.001, ...selected.gaps.map(Math.abs));
  const row = rows[offset];
  return <article className="sgr">
    <header>
      <p className="sgr-label">36 stocks / 6 sectors / 21 start dates</p>
      <h1>Do sector and risk adjustments help?</h1>
      <p className="sgr-verdict"><b>{report.pass ? "Further study" : "Failed the test"}</b>
        At 10 bp over the full period, the combined rule beat plain momentum in {fullWins(3)} of 21 starts. Sector adjustment alone won {fullWins(1)} times, with a deeper worst drawdown.</p>
      <p>The sector-only result is a lead for further research. This historical simulation used a fixed list of surviving stocks and heavily overlapping dates.</p>
    </header>
    <div className="sgr-settings">
      <div role="group" aria-label="Period">{spans.map(([key,label]) =>
        <button type="button" key={key} aria-pressed={span===key} onClick={()=>setSpan(key)}>{label}</button>)}</div>
      <div role="group" aria-label="Round trip cost">{[10,25].map(n =>
        <button type="button" key={n} aria-pressed={cost===n} onClick={()=>setCost(n)}>{n} bp</button>)}</div>
      <label>Compare with <select value={base} onChange={e=>{
        const next = Number(e.target.value);
        if (next===arm) setArm(3);
        setBase(next);
      }}>{[0,4,5].map(i=><option key={i} value={i}>{labels[i]}</option>)}</select></label>
    </div>
    <section className="sgr-main">
      <div className="sgr-card">
        <p className="sgr-label">{span==="all" ? 120 : 60} cycles per start · {cost} bp per cycle</p>
        <h2>What changed the result?</h2>
        <p>Select a rule to inspect its 21 comparisons.</p>
        <div className="sgr-grid sgr-head"><span>Rule</span><span>Annual</span><span>Worst fall</span><span>Gap</span><span>Wins</span></div>
        {stats.map((s,i)=><button key={i} type="button" disabled={i===base} aria-pressed={i===arm}
          aria-label={"Inspect "+s.name} className="sgr-grid" onClick={()=>setArm(i)}>
          <span>{s.name}</span><span>{pct(s.growth)}</span><span>{pct(s.worst)}</span>
          <span className={s.gap>0 ? "sgr-up" : "sgr-down"}>{i===base ? "Base" : pp(s.gap)}</span>
          <span>{i===base ? "—" : s.wins}</span>
        </button>)}
        <p className="sgr-note">Annual growth is the median across starts. Gap is the median paired difference in percentage points. Worst fall uses 21-session closes and can miss deeper losses between them.</p>
      </div>
      <div className="sgr-card">
        <p className="sgr-label">{selected.name} vs {labels[base]}</p>
        <h2 aria-live="polite">{pp(selected.gap)} · {selected.wins} of 21 wins</h2>
        <p>{rules[arm]}</p>
        <div className="sgr-plot" role="group" aria-label="Annualized gap by schedule offset">
          {selected.gaps.map((value,i)=><button key={i} type="button" aria-pressed={i===offset}
            onClick={()=>setOffset(i)} aria-label={"Offset "+i+", "+pp(value)} title={rows[i].start+" · "+pp(value)}>
            <span style={{height:Math.max(.6,Math.abs(value)*47/scale)+"%", ...(value>=0 ? {bottom:"50%"} : {top:"50%"})}}
              className={value>=0?"sgr-green":"sgr-pink"}/>
          </button>)}
        </div>
        <div className="sgr-axis"><span>0</span><span>Sessions moved earlier</span><span>20</span></div>
        <div className="sgr-inspect" aria-live="polite">
          <b>Offset {offset} · {pp(selected.gaps[offset])}</b>
          <span>{row.start} → {row.end}</span>
          <span>{selected.name} {pct(row.annual[arm])} · {labels[base]} {pct(row.annual[base])} a year</span>
        </div>
      </div>
    </section>
    <section className="sgr-audit" aria-label="Sector exclusions">
      <h2>Does one sector carry the result?</h2>
      <p>Removing technology cut the sector rule’s wins from 17 to 5. The apparent lead depends on which companies were in the test.</p>
      <p>Separate follow-up at 10 bp over the full period. Both rules are compared with ordinary momentum on the same reduced list. Each gap is the median paired annualized difference in percentage points.</p>
      <div className="sgr-audit-grid"><strong>Removed</strong><strong>Sector only</strong><strong>Combined</strong>
        {audit.sensitivity.map(row=><div key={row.excluded} className="sgr-audit-row">
          <span>{row.excluded} <small>({row.stocks})</small></span>
          <span data-win={row.sectorPp>0}>{row.sectorWins}/21 · {pp(row.sectorPp/100)}</span>
          <span data-win={row.combinedPp>0}>{row.combinedWins}/21 · {pp(row.combinedPp/100)}</span>
        </div>)}
      </div>
    </section>
    <details><summary>Decision rule, sample and published research</summary>
      <p>To advance, the combined method needed 15 wins against each of momentum and the full basket over 21 dates at 10 bp. It also needed positive median gaps against each in both halves at 10 bp and across the full span at 25 bp. The controls above change the display only.</p>
      <p>Rank adjusted returns from 126 to 21 sessions before each decision. For relative strength, subtract the equal-weight return of the sector including the stock. Break ties alphabetically. Risk weights are proportional to the reciprocal of the last 63 daily returns’ sample standard deviation through the decision close. Buy six at the next close, hold 21 sessions and deduct the full fee each cycle for every rule, including SPY. Annualize by elapsed calendar days. Each half starts from equal capital.</p>
      <p>Yahoo adjusted close archives through {report.asOf} · {report.sessions.toLocaleString("en-US")} aligned sessions. The stocks and broad sector labels were selected retrospectively. Revised history and simulated costs limit interpretation. No independent holdout or verification of execution prices.</p>
      <p>This experiment adapts the ideas of <a href="https://doi.org/10.1111/0022-1082.00146" target="_blank" rel="noreferrer">Moskowitz and Grinblatt on industry momentum</a> and <a href="https://doi.org/10.1016/j.jfineco.2014.11.010" target="_blank" rel="noreferrer">Barroso and Santa-Clara on momentum risk</a>. Here the risk adjustment changes individual weights within a long-only basket.</p>
    </details>
  </article>;
}
