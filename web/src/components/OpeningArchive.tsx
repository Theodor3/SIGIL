import { useState } from "react";
import {
  openingComparison, methods, measures, arms, metrics,
  type ArchiveCost, type ArchiveMetric,
} from "../lib/openingArchive";
import "./OpeningArchive.css";

const fmt = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2);
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", signDisplay: "exceptZero" });
const descriptions: Record<ArchiveMetric, string> = {
  mean_net_bp: "Net result averaged over all 20 sessions. Cash days count as zero.",
  mean_per_deployed_unit_bp: "Total net result divided by units traded. A double-sized trade uses two units.",
  worst_day_bp: "Largest one-day loss for each rule. A shorter red bar means a smaller loss.",
  drawdown_bp: "Largest decline from a prior peak in cumulative results. A shorter red bar means a smaller decline.",
};

export default function OpeningArchive() {
  const [cost, setCost] = useState<ArchiveCost>(10);
  const [metric, setMetric] = useState<ArchiveMetric>("mean_net_bp");
  const [usd, setUsd] = useState(true);
  const { cases, min, max, position } = openingComparison(cost, metric);
  const zero = position(0);
  // One basis point on a fixed $10,000 unit is exactly one dollar.
  const value = (n: number) => usd ? dollars.format(n) : fmt(n) + " bp";
  return <section className="opening-archive" aria-labelledby="ibm-title">
    <p className="ia-eyebrow">01 / HISTORICAL REPLAY · IBM · JANUARY 2009 · 20 SESSIONS</p>
    <h2 id="ibm-title">Did waiting for a green open beat buying every day?</h2>
    <ol className="ia-clock" aria-label="IBM replay in New York time">
      <li><b>09:30–09:35</b>Green means IBM finished the first five minutes above its opening price.</li>
      <li><b>09:40</b>Buy on green days and hold cash otherwise. The comparison buys every day.</li>
      <li><b>15:55</b>Close each trade that afternoon. Subtract the round-trip cost for each unit traded.</li>
    </ol>
    <p className="ia-take" aria-live="polite">
      <b>{cost === 10 ? "No. Both readings trailed daily buying." : "The answer depends on the timestamp."}</b>{" "}
      At {cost} bp per trade, the green rule averaged {value(cases[0].greenGap)} per day relative to daily buying
      with start labels and {value(cases[1].greenGap)} with end labels.{" "}
      {cost === 25 && "The second reading paid for only four entries. "}
      One month with an unresolved timestamp is too little evidence to use this as a trading signal.
    </p>
    <div className="ia-heading">
      <div className="ia-toggle" role="group" aria-label="IBM round-trip cost per unit">
        {([10, 25] as const).map(n => <button key={n} type="button"
          aria-pressed={cost === n} onClick={() => setCost(n)}>{n} bp cost</button>)}
      </div>
      <div className="ia-toggle" role="group" aria-label="IBM result units">
        <button type="button" aria-pressed={usd} onClick={() => setUsd(true)}>$10,000 unit</button>
        <button type="button" aria-pressed={!usd} onClick={() => setUsd(false)}>Basis points</button>
      </div>
    </div>
    <p>A five-minute bar labeled 09:35 could start then or end then. The source leaves that unclear.
      These charts show both readings of the same 20 days. The third rule doubles the next green trade
      only if the previous session had a losing trade.</p>
    <div className="ia-toggle ia-measures" role="group" aria-label="IBM replay metric">
      {metrics.map(m => <button key={m} type="button" aria-pressed={metric === m}
        onClick={() => setMetric(m)}>{measures[m]}</button>)}
    </div>
    <div aria-live="polite" aria-atomic="true">
      <p className="ia-caption">{descriptions[metric]} {usd
        ? "Each unit is a fixed $10,000. A doubled trade uses $20,000."
        : "100 basis points (bp) equal 1% of the starting unit."} Each round trip costs {(cost / 100).toFixed(2)}%.</p>
      <div className="ia-grid">
        {cases.map(row => <figure key={row.mapping}>
          <figcaption><b>{row.mapping === "start" ? "Start labels · 09:30" : "End labels · 09:35"}</b>
            <span>{row.green.trades} green opens · {row.doubled} doubled</span></figcaption>
          {arms.map(arm => {
            const n = row[arm][metric];
            return <div className="ia-row" key={arm}>
              <span>{methods[arm]}</span>
              <span className="ia-track" aria-hidden="true">
                <i style={{left: Math.min(position(n),zero) + "%", width: Math.abs(position(n)-zero) + "%",
                  background: n < 0 ? "#f29c8c" : "#85dcb4"}} />
                <em style={{left: zero + "%"}} />
              </span>
              <strong>{usd ? value(n) : fmt(n)}</strong>
            </div>;
          })}
          <div className="ia-row ia-axis" aria-hidden="true">
            <span/><span><span>{min}</span><span>{max}</span></span><span>{usd ? "USD" : "bp"}</span>
          </div>
          <p>Green only vs. every session · {measures[metric].toLowerCase()}
            <b>{value(row.green[metric] - row.daily[metric])}</b></p>
        </figure>)}
      </div>
    </div>
    <p><b>What doubling did.</b> With start labels, the worst day went from {value(cases[0].green.worst_day_bp)}
      {" "}to {value(cases[0].green_capped.worst_day_bp)}. With end labels, no trade qualified for doubling.</p>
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
