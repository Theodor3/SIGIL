import { useMemo, useRef, useState } from "react";
import {
  MAX_BYTES, openingStudy, parseOpeningCSV, SHORT_DAYS, syntheticOpeningCSV,
} from "../lib/openingStudy";
import type { OpeningPanel } from "../lib/openingStudy";
import { intradayComparison } from "../lib/intradayComparison";
import "./OpeningStudy.css";

type Sample = { panel: OpeningPanel; source: string; synthetic: boolean };
const pct = (fraction: number | null, suffix = "%") => {
  if (fraction === null) return "—";
  const value = Number((100 * fraction).toFixed(3));
  return (value > 0 ? "+" : "") + value.toFixed(3) + suffix;
};
const perPage = 12;

function downloadExample() {
  const url = URL.createObjectURL(new Blob([syntheticOpeningCSV()], { type: "text/csv" }));
  const link = document.createElement("a");
  link.download = "sigil-synthetic-minutes.csv";
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function HalfHourComparison({ panel, fee }: { panel: OpeningPanel; fee: number }) {
  const study = useMemo(() => intradayComparison(panel, fee), [panel, fee]);
  const count = study.pairs.length;
  const lateSignals = study.thirty.trades;
  const rules = [
    ["Five minutes", "09:36", study.five],
    ["Five minutes", "15:30", study.fiveLate],
    ["Prior close to 10:00", "15:30", study.thirty],
  ] as const;
  return <section className="os-comparison" aria-labelledby="os-half-hour">
    <h3 id="os-half-hour">Can the morning move predict the final half hour?</h3>
    <p>Compare the 10:00 price with the same stock’s previous session close. When it rises, buy at 15:30 and exit at 16:00 New York time.</p>
    <p className="os-coverage">{count} matched symbol-days · {study.short} short sessions excluded · {study.noPrior} without a complete regular prior session</p>
    {!count ? <p>Supply consecutive full sessions for the same stock. Both dates need all 390 one-minute bars.</p> : <>
      <div className="os-late">
        <div>After a positive move <b>{pct(study.lastAfterUp)}</b><small>{lateSignals} observations</small></div>
        <div>After a flat or negative move <b>{pct(study.lastAfterFlatOrDown)}</b><small>{count - lateSignals} observations</small></div>
      </div>
      <p>Average 15:30 to 16:00 return before costs. A dash means the group has no observations.</p>
      <div className="os-table" tabIndex={0} role="region" aria-label="Matched rule results">
        <table>
          <thead><tr><th>Signal</th><th>Entry ET</th><th>Trades</th><th>Filter</th><th>Always buy</th><th>Gap</th></tr></thead>
          <tbody>{rules.map(([title, time, rule]) =>
            <tr key={title + time}><td>{title}</td><td>{time}</td><td>{rule.trades}</td>
              <td>{pct(rule.strategy)}</td><td>{pct(rule.always)}</td><td>{pct(rule.gap, " pp")}</td>
            </tr>)}</tbody>
        </table>
      </div>
      <p>Each row uses the same {count} symbol-days, including cash at 0% when the signal is flat or negative.
        The benchmark buys at that row’s entry time every day. Returns include {fee} bp per trade.
        Compare the two 15:30 entries to isolate the signal.</p>
      <details>
        <summary>Check the prior close and both half-hour returns</summary>
        <div className="os-table" tabIndex={0} role="region" aria-label="Morning and closing prices">
          <table>
            <thead><tr><th>Day ET</th><th>Stock</th><th>Prior day</th><th>Prior close</th><th>10:00</th>
              <th>Morning</th><th>15:30</th><th>16:00</th><th>Final 30 min</th></tr></thead>
            <tbody>{study.pairs.map(p => <tr key={p.day + p.ticker}>
              <td>{p.day}</td><td>{p.ticker}</td><td>{p.priorDay}</td><td>{p.previousClose}</td><td>{p.tenClose}</td>
              <td>{pct(p.first)}</td><td>{p.lateOpen}</td><td>{p.exit}</td><td>{pct(p.last)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </>}
    <p>Adapted for these stocks from <a href="https://doi.org/10.1016/j.jfineco.2018.05.009" target="_blank" rel="noreferrer">Gao et al., <i>Market Intraday Momentum</i></a>.
      This long-only comparison uses the supplied minute file and does not replicate the paper.
      The morning return includes overnight changes. Check splits, dividends and source timestamps before interpreting it.
      The 09:59 bar supplies the 10:00 close.</p>
  </section>;
}

function Results({ sample }: { sample: Sample }) {
  const { panel, synthetic, source } = sample;
  const [fee, setFee] = useState(10);
  const [page, setPage] = useState(0);
  const result = useMemo(() => openingStudy(panel, fee), [panel, fee]);
  const { rows, matched, signal, skipped, strategy, edge } = result;
  const pages = Math.ceil(rows.length / perPage);
  return <>
    <p className="os-source" role="status">
      <b>{synthetic ? "Synthetic example" : "Local CSV · unverified"}</b> · {source} · {panel.first} to {panel.last}
      <br />{panel.symbols} symbols across {panel.dates} exchange dates. {matched.count} complete symbol-days,
      {" "}{panel.incomplete.length} incomplete and {panel.absent} absent from the full date grid.
    </p>
    {!!panel.incomplete.length && <details>
      <summary>Excluded symbol-days with missing bars</summary>
      <ul>{panel.incomplete.slice(0, 20).map(s =>
        <li key={s.day + s.ticker}>{s.day} · {s.ticker} · {s.missing} missing minutes</li>)}</ul>
      {panel.incomplete.length > 20 && <p>Showing the first 20 of {panel.incomplete.length}.</p>}
    </details>}
    {!matched.count ? <p role="alert">No complete sessions. Both strategies require the same complete minute data.</p> : <>
      <figure className="os-chart">
        <figcaption>How often did the price rise from entry to close?</figcaption>
        {([["Positive open", signal], ["Flat or down", skipped], ["All sessions", matched]] as const)
          .map(([label, group]) => {
            const rate = group.count ? group.up / group.count * 100 : null;
            return <div key={label}>
              <span>{label}</span>
              <span className="os-bar"><i style={{ width: (rate ?? 0) + "%" }} /></span>
              <b>{rate === null ? "—" : rate.toFixed(1) + "%"}</b>
              <span>{group.up} of {group.count}</span>
            </div>;
          })}
      </figure>
      <div className="os-controls" role="group" aria-label="Opening study round trip cost">
        <span>Cost per round trip</span>
        {[0, 5, 10, 25, 50].map(bp => <button type="button" key={bp} aria-pressed={fee === bp}
          onClick={() => setFee(bp)}>{bp} bp</button>)}
      </div>
      <dl className="os-stats" aria-live="polite">
        <div><dt>Filter · {signal.count} trades</dt><dd>{pct(strategy)}</dd></div>
        <div><dt>Always buy · {matched.count} trades</dt><dd>{pct(matched.net)}</dd></div>
        <div><dt>Filter minus always buy</dt><dd>{pct(edge, " pp")}</dd></div>
      </dl>
      {edge !== null && <p className="os-outcome" aria-live="polite">
        <b>{synthetic ? "Fictional example." : "In this file."}</b>{" "}
        {Math.abs(edge) < 0.000005
          ? "Both rules had the same average net return to three decimal places."
          : <>Buying only after a green open {edge > 0 ? "beat" : "trailed"} buying every session
            {" "}by {Math.abs(edge * 100).toFixed(3)} percentage points per symbol-day after costs.</>}
        {" "}The rule skipped {skipped.count} of {matched.count} opportunities.
        {synthetic && " These prices only demonstrate the calculation."}
      </p>}
      <p>Average net return per complete symbol-day. The filter holds cash at 0% after a flat or negative open.
        Both rules pay {fee} bp once per trade. The chart above counts price rises before costs.</p>
      {(!signal.count || !skipped.count) && <p role="status">Only one opening direction group has data. This sample cannot compare the two groups.</p>}
      <details>
        <summary>Inspect entries, closes and net returns</summary>
        <div className="os-table" tabIndex={0} role="region" aria-label="Opening study sessions">
          <table>
            <thead><tr><th>Session ET</th><th>Symbol</th><th>First 5 min</th><th>09:36 open</th>
              <th>End ET</th><th>Final price</th><th>Filter</th><th>Always buy</th></tr></thead>
            <tbody>{rows.slice(page * perPage, (page + 1) * perPage).map(row =>
              <tr key={row.ticker + row.day}><td>{row.day}</td><td>{row.ticker}</td>
                <td>{pct(row.signalClose / row.opening - 1)}</td><td>{row.entry}</td>
                <td>{SHORT_DAYS.has(row.day) ? "13:00" : "16:00"}</td><td>{row.exit}</td>
                <td>{row.buy ? pct(row.strategy) : "Cash"}</td><td>{pct(row.baseline)}</td></tr>
            )}</tbody>
          </table>
        </div>
        {pages > 1 && <div className="os-controls">
          <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          {page + 1} / {pages}
          <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </details>
      <p>Missing sessions can bias results. Symbols share market moves. Bar prices assume immediate fills and cannot verify spreads,
        reporting delays or auction prices. These averages do not compound.</p>
      <HalfHourComparison panel={panel} fee={fee}/>
    </>}
  </>;
}

export default function OpeningStudy() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sample, setSample] = useState<Sample | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(file?: File) {
    setError("");
    setSample(null);
    setBusy(true);
    try {
      if (file && file.size > MAX_BYTES) throw Error("Use a CSV up to 16 MiB.");
      const panel = parseOpeningCSV(file ? await file.text() : syntheticOpeningCSV());
      setSample({ panel, source: file?.name ?? "Fictional prices", synthetic: !file ||
        /^sigil-synthetic-minutes/i.test(file.name) || panel.sessions.some(s => s.ticker === "DEMO") });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read this CSV.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="opening-study" aria-label="First five minutes">
    <small>02 / MINUTE REPLAY · US STOCKS · NEW YORK TIME</small>
    <h2>Try the rule on your own minute data</h2>
    <p>This separate test uses one-minute bars. It buys at 09:36 after a green open and holds until the close.
      The IBM replay above enters at 09:40 and exits at 15:55. Compare each test with its own daily baseline.</p>
    <ol className="os-clock">
      <li><b>09:30–09:35</b>Measure the move</li>
      <li><b>09:36</b>Enter after a minute</li>
      <li><b>16:00</b>Exit at the close<small>13:00 on short days</small></li>
    </ol>
    <div className="os-controls">
      <input ref={fileRef} type="file" hidden accept=".csv,text/csv" aria-label="Minute bars CSV"
        onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void load(file); }} />
      <button type="button" className="os-import" disabled={busy} onClick={() => fileRef.current?.click()}>Import minute CSV</button>
      <button type="button" disabled={busy} onClick={() => void load()}>Run synthetic example</button>
      {sample && <button type="button" onClick={() => setSample(null)}>Clear</button>}
    </div>
    <details>
      <summary>CSV format and example file</summary>
      <p>One row per minute, timestamped at the start of the bar in UTC or New York with an explicit offset.
        The 09:34 bar ends at 09:35. Use regular trading hours only, positive prices and whole-share volume.</p>
      <code>symbol,timestamp,open,high,low,close,volume<br />DEMO,2025-03-07T14:30:00Z,100,101,99,100.5,500</code>
      <p>Use Sigil’s 2024–2026 stock calendar, with all 390 bars per session or 210 on short days.
        Maximum 200,000 rows and 16 MiB. Include the same symbols across the full period for balanced coverage.</p>
      <button type="button" onClick={downloadExample}>Download synthetic CSV</button>
    </details>
    {busy && <p role="status">Checking minute coverage…</p>}
    {error && <p role="alert">{error}</p>}
    {!sample && !busy && !error && <p>No minute data loaded. Daily prices cannot resolve the opening move. Files stay in this browser.</p>}
    {sample && <Results sample={sample} key={sample.source} />}
  </section>;
}
