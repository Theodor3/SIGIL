import { useState } from "react";
import {
  openingComparison, methods, measures, arms, metrics,
  type ArchiveCost, type ArchiveMetric,
} from "../lib/openingArchive";
import "./OpeningArchive.css";

const fmt = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2);
const descriptions: Record<ArchiveMetric, string> = {
  mean_net_bp: "Net result averaged over all 20 sessions. Cash days count as zero.",
  mean_per_deployed_unit_bp: "Total net result divided by units traded. The end labels select just four trades.",
  worst_day_bp: "Largest one-day loss in units of starting capital. Doubling increases the amount at risk.",
  drawdown_bp: "Largest peak-to-trough decline in cumulative daily results, measured against one starting unit.",
};

export default function OpeningArchive() {
  const [cost, setCost] = useState<ArchiveCost>(10);
  const [metric, setMetric] = useState<ArchiveMetric>("mean_net_bp");
  const { cases, min, max, position } = openingComparison(cost, metric);
  const zero = position(0);
  return <section className="opening-archive" aria-labelledby="ibm-title">
    <div className="ia-heading">
      <div>
        <p className="ia-eyebrow">IBM · JAN 2009 · 20 SESSIONS</p>
        <h2 id="ibm-title">The timestamp changes the trade</h2>
      </div>
      <div className="ia-toggle" role="group" aria-label="IBM round-trip cost per unit">
        {([10, 25] as const).map(n => <button key={n} type="button"
          aria-pressed={cost === n} onClick={() => setCost(n)}>{n} bp cost</button>)}
      </div>
    </div>
    <p>Reading the timestamp as the start of the bar produces {cases[0].green.trades} green opens.
      Reading it as the end produces {cases[1].green.trades}. The original feed’s convention remains unverified.</p>
    <div className="ia-toggle ia-measures" role="group" aria-label="IBM replay metric">
      {metrics.map(m => <button key={m} type="button" aria-pressed={metric === m}
        onClick={() => setMetric(m)}>{measures[m]}</button>)}
    </div>
    <div aria-live="polite" aria-atomic="true">
      <p className="ia-caption">{descriptions[metric]} All values in basis points after a {cost} bp round trip per unit. 100 bp = 1%.</p>
      <div className="ia-grid">
        {cases.map(row => <figure key={row.mapping}>
          <figcaption><b>{row.mapping === "start" ? "Start labels" : "End labels"}</b>
            <span>{row.green.trades} entries · {row.doubled} doubled</span></figcaption>
          {arms.map(arm => {
            const n = row[arm][metric];
            return <div className="ia-row" key={arm}>
              <span>{methods[arm]}</span>
              <span className="ia-track" aria-hidden="true">
                <i style={{left: Math.min(position(n),zero) + "%", width: Math.abs(position(n)-zero) + "%",
                  background: n < 0 ? "#f29c8c" : "#85dcb4"}} />
                <em style={{left: zero + "%"}} />
              </span>
              <strong>{fmt(n)}</strong>
            </div>;
          })}
          <div className="ia-row ia-axis" aria-hidden="true">
            <span/><span><span>{min}</span><span>{max}</span></span><span>bp</span>
          </div>
          <p>Green only vs. every session <b>{fmt(row.greenGap)} bp/day</b></p>
        </figure>)}
      </div>
    </div>
    <p className="ia-take">{cost === 10
      ? "Both green filters trailed buying every day. With start labels, doubling changed the worst day from "
        + fmt(cases[0].green.worst_day_bp) + " to " + fmt(cases[0].green_capped.worst_day_bp) + " bp."
      : "Only the end-label filter beat daily buying at this cost. It paid for four entries instead of 20. The conclusion depends on the timestamp."}</p>
    <details>
      <summary>How this historical pilot differs from the minute test</summary>
      <p>Sigil Paper Lab 01 used Alpha Vantage’s five-minute IBM example for January 2009.
        One stock and month were chosen for data availability. This was outside the Sigil screener and has no independent holdout.</p>
      <p>The first five minutes had to finish above the open. Entry used the 09:40 open and exit used the 15:55 close in New York.
        Start labels select 09:30, 09:40 and 15:50. End labels select 09:35, 09:45 and 15:55.
        The separate minute test below uses a different entry and exit.</p>
      <p>The capped version doubles a qualifying entry after a losing trade in the previous session, with a two-unit maximum.
        Costs apply per traded unit. The results use fixed starting units without compounding.
        Bar prices approximate executions and reveal no fill quality or second-by-second timing advantage.</p>
    </details>
  </section>;
}
