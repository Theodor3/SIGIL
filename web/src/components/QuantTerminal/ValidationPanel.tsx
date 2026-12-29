import { useMemo, useState } from "react";
import { assets, strategyHistories } from "./instruments.ts";
import { count, pct, signed, type Instrument } from "./scenario.ts";
import { validateDynamics, type DynamicsRow } from "./validation.ts";
import "./validation.css";
import ModelChallenge from "./ModelChallenge";

const histories = [...assets.filter(item => item.group === "ETF history"), ...strategyHistories];
const spy = histories.find(item => item.id === "SPY")!;
const pageSize = 36;

function LossChart({rows, selected, select}: {rows: DynamicsRow[]; selected: number; select: (i: number) => void}) {
  const { low, high, y, flat, ewma } = useMemo(() => {
    const values = rows.flatMap(r => [r.cumulativeLossGap.flat, r.cumulativeLossGap.ewma]);
    const low = Math.min(-0.001, ...values);
    const high = Math.max(0.001, ...values);
    const y = (v: number) => 5 + 100 * (high - v) / (high - low);
    const line = (model: "flat" | "ewma") => "0," + y(0) + " " + rows.map((r, i) =>
      (540 * (i+1) / rows.length).toFixed(2) + "," + y(r.cumulativeLossGap[model]).toFixed(2)
    ).join(" ");
    return { low, high, y, flat: line("flat"), ewma: line("ewma") };
  }, [rows]);
  const x = 540 * (selected + 1) / rows.length;
  return <>
    <div>Cumulative Brier loss minus past win rate loss. <b>Below zero is better.</b></div>
    <div className="qv-plot">
      <div><span>{signed(high, 3)}</span><span>{signed(low, 3)}</span></div>
      <svg viewBox="0 0 540 110" preserveAspectRatio="none" role="img"
        aria-label="Cumulative excess Brier loss over past win rate for both forecasts. Use the window slider for values."
        onClick={event => {
          const box = event.currentTarget.getBoundingClientRect();
          const step = Math.round((event.clientX - box.left) * rows.length / box.width);
          select(Math.max(0, Math.min(step - 1, rows.length - 1)));
        }}>
        <line x2="540" y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeDasharray="4 3"/>
        <line x1={x} x2={x} y2="110" stroke="var(--muted)"/>
        <polyline points={flat} fill="none" stroke="var(--blue)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
        <polyline points={ewma} fill="none" stroke="var(--gold)" strokeWidth="2" strokeDasharray="5 3" vectorEffect="non-scaling-stroke"/>
      </svg>
    </div>
    <div className="qt-row qv-axis"><span>{rows[0].date}</span><span>{rows[rows.length-1].endDate}</span></div>
  </>;
}

function Outcomes({ rows }: { rows: DynamicsRow[] }) {
  const [selected, setSelected] = useState(rows.length - 1);
  const [showLoss, setShowLoss] = useState(true);
  const row = rows[selected];
  // Page from the end so the latest comparison always has a full chart if possible.
  const end = rows.length - Math.floor((rows.length - 1 - selected) / pageSize) * pageSize;
  const start = Math.max(0, end - pageSize);
  const view = rows.slice(start, end);
  const low = Math.min(-0.001, ...view.map(r => Math.min(r.ewma.p05, r.netReturn)));
  const high = Math.max(0.001, ...view.map(r => Math.max(r.ewma.p95, r.netReturn)));
  const y = (value: number) => 5 + 100 * (high - value) / (high - low);
  const dx = 540 / view.length;
  const dateLabel = row.date + " → " + row.endDate;
  return <div className="qv-outcomes">
    <div className="qt-row">
      <div className="qv-choice" role="group" aria-label="Validation chart">
        <button type="button" aria-pressed={showLoss} onClick={() => setShowLoss(true)}>Brier gap</button>
        <button type="button" aria-pressed={!showLoss} onClick={() => setShowLoss(false)}>Net returns</button>
      </div>
      {showLoss ? <span><i className="qv-solid"/> 63-session <i className="qv-dashed"/> EWMA</span> :
        <span><i className="qv-band"/> EWMA 5–95% <i className="qv-dot"/> Actual</span>}
    </div>
    {showLoss ? <LossChart rows={rows} selected={selected} select={setSelected}/> : <>
    <div className="qv-plot">
      <div><span>{pct(high)}</span><span>{pct(low)}</span></div>
      <svg viewBox="0 0 540 110" preserveAspectRatio="none" role="img"
        aria-label={`Net returns for windows ${start+1} to ${end}. Use the window slider to inspect each outcome.`}
        onClick={event => {
          const box = event.currentTarget.getBoundingClientRect();
          const index = Math.floor((event.clientX - box.left) * view.length / box.width);
          setSelected(start + Math.max(0, Math.min(index, view.length - 1)));
        }}>
        <rect x={(selected-start)*dx} width={dx} height="110" fill="var(--blue)" opacity=".12"/>
        {[high, 0, low].map(v => <line key={v} x2="540" y1={y(v)} y2={y(v)}
          stroke={v === 0 ? "var(--muted)" : "var(--line)"} strokeDasharray={v === 0 ? "4 3" : undefined}/>)}
        {view.map((r, i) => <g key={r.date} transform={`translate(${(i+.5)*dx} 0)`}>
          <title>{r.endDate + " · " + pct(r.netReturn, 2)}</title>
          <line y1={y(r.ewma.p05)} y2={y(r.ewma.p95)} stroke="var(--blue)"
            strokeWidth="4" opacity={selected === start+i ? 1 : .55} vectorEffect="non-scaling-stroke"/>
          <line y1={y(r.netReturn)} y2={y(r.netReturn)} x1="-1" x2="1" strokeLinecap="round"
            stroke={r.win ? "var(--up)" : "var(--down)"} strokeWidth="5" vectorEffect="non-scaling-stroke"/>
        </g>)}
      </svg>
    </div>
    <div className="qt-row qv-axis"><span>{view[0].endDate}</span>{view.length > 1 && <span>{view[view.length-1].endDate}</span>}</div>
    </>}
    {rows.length > 1 && <div className="qv-scrub">
      <button type="button" aria-label="Previous forecast" disabled={!selected} onClick={() => setSelected(selected-1)}>‹</button>
      <input aria-label="Inspect historical forecast" type="range" min={1} max={rows.length} value={selected+1}
        aria-valuetext={dateLabel} onChange={event => setSelected(+event.target.value-1)}/>
      <button type="button" aria-label="Next forecast" disabled={selected === rows.length-1} onClick={() => setSelected(selected+1)}>›</button>
    </div>}
    <div className="qv-inspect" aria-live="polite">
      <div className="qt-row"><b>{dateLabel}</b><b className={row.win ? "qt-up" : "qt-down"}>{signed(row.netReturn*100, 2)}% net</b></div>
      <div>Chance of gain · 63-session {pct(row.flat.probability)} · EWMA {pct(row.ewma.probability)} · Past wins {pct(row.pastProbability)}</div>
      {showLoss ? <div>Gap through window {count(selected+1)} · 63-session {signed(row.cumulativeLossGap.flat, 4)} · EWMA {signed(row.cumulativeLossGap.ewma, 4)}</div> :
        <div>EWMA range {pct(row.ewma.p05)} to {pct(row.ewma.p95)}</div>}
    </div>
  </div>;
}

type Props = {asset: Instrument; sessions: number; costBps: number};

export default function Validation({ asset, sessions, costBps }: Props) {
  const [choice, choose] = useState("auto");
  const required = 64 + sessions;
  const short = asset.closes.length < required;
  const options = histories.some(item => item.id === asset.id) ? histories : [asset, ...histories];
  const sample = options.find(item => item.id === choice) ?? (short&&asset.group!=="Equities" ? spy : asset);
  const strategy = sample.group === "Sigil strategies";
  const testCost = strategy ? 0 : costBps;
  const result = useMemo(() => validateDynamics(sample.dates, sample.closes, sessions, testCost),
    [sample, sessions, testCost]);
  const { n, flat, ewma, ratio } = result;
  return <><section className="qt-panel qv" aria-label="Walk-forward validation">
    <div className="qt-row">
      <strong>Walk-forward validation</strong>
      <label>Test history <select value={sample.id} onChange={event => choose(event.target.value)}>
        {options.map(item => <option key={item.id} value={item.id}>
          {item.ticker} · {item.group}
        </option>)}
      </select></label>
    </div>
    {sample.id !== asset.id && <div className="qv-notice">
      Testing {sample.ticker} separately from {asset.ticker}{asset.indexed && " indexed"}.
      {short && ` The selected series has ${count(asset.closes.length)} of ${required} required closes.`}
    </div>}
    <div className="qv-caption">{sample.source} · {sample.dates[0]} – {sample.dates[sample.dates.length-1]} · {sessions} sessions · {strategy?"No additional costs":testCost+" bp round trip"}</div>
    {n === 0 ? <div className="qv-notice">
      {sample.ticker} needs {required} closes for one test. Only {sample.closes.length} available in the simulator. {asset.group==="Equities"&&"The equity study above uses the longer archive. Import closes to run a custom replay."}{" "}
      <button type="button" onClick={() => choose("SPY")}>Use SPY history</button>
    </div> : <div className="qv-grid">
      <div>
        <div className="qt-row"><strong>{count(result.wins)} of {count(n)} profitable</strong><b>{pct(result.winRate)}</b></div>
        <table aria-label="Historical probability and interval scores">
          <thead><tr><th scope="col">Forecast</th><th scope="col">Brier ↓</th><th scope="col">Coverage</th></tr></thead>
          <tbody>
            <tr><th scope="row">63-session</th><td>{flat.brier?.toFixed(4)}</td><td>{pct(flat.coverage)}</td></tr>
            <tr><th scope="row">EWMA</th><td>{ewma.brier?.toFixed(4)}</td><td>{pct(ewma.coverage)}</td></tr>
            <tr><th scope="row">Past win rate</th><td>{result.pastBrier?.toFixed(4)}</td><td>—</td></tr>
            <tr><th scope="row">Fixed 50%</th><td>{result.coinBrier?.toFixed(4)}</td><td>—</td></tr>
          </tbody>
        </table>
        <div>Lower Brier is better. Coverage targets 90%.</div>
        {n < 100 && <div className="qv-notice">Short sample · Exploratory results only.</div>}
        <div className="qv-vol">
          <div className="qt-row"><span className="qt-label">Latest volatility</span><b>{result.regime}{ratio !== null && " · "+ratio.toFixed(2)+"×"}</b></div>
          21 sessions {pct(result.vol21)} · 63 sessions {pct(result.vol63)} · EWMA {pct(result.ewmaVol)}
        </div>
      </div>
      <Outcomes key={sample.id+"-"+sessions+"-"+n} rows={result.rows}/>
    </div>}
    <details>
      <summary>What this tests</summary>
      <p>At each close after the first 63 returns, forecast the chance of a gain after costs, then advance one full horizon. Count completed, non-overlapping windows only. These baseline tests use the horizon and cost above. They exclude custom shocks, drift and scenario settings.</p>
      <p>Both forecasts use geometric Brownian motion with zero expected price growth. One uses the last 63 log returns’ sample volatility. The exponentially weighted moving average (EWMA) gives each earlier squared return 94% of the next one’s weight. Both use 252 sessions per year.</p>
      <p>Past win rate starts at 50%. Each forecast divides 10 plus earlier profitable windows by 20 plus all earlier completed windows. Only outcomes known at the forecast close count. Both comparison rates predict direction only.</p>
      <p>Brier is the mean squared gap between forecast probability and outcome (1 for profit, 0 otherwise). The chart adds up each model’s squared error minus the past win rate’s squared error over those same windows. Negative values mean lower total error.</p>
      <p>Coverage counts results within the central 90% interval. The latest 21-to-63-session volatility ratio is elevated at 1.25× or above and subdued at 0.80× or below.</p>
    </details>
  </section>
  <ModelChallenge key={sample.id+":"+sessions} sample={sample} sessions={sessions}/>
  </>;
}
