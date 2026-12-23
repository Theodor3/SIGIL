import { useEffect, useId, useMemo, useState } from "react";
import {
  allExpired, failedGates, fetchHorizons, formatInstant, HorizonError, horizonKey, horizonLabel, horizonUnits, horizonView,
  isExpired, matchesSymbol, symbolKey, ruleCoverage, ruleOverview, unitHeading,
  type HorizonErrorKind, type HorizonGroup, type HorizonRow, type HorizonSnapshot, type HorizonStatus, type ScopedSignal, type SignalRecord,
} from "../lib/signalHorizons";
import { formatSavedScore } from "../lib/savedScores";
import "./SignalHorizons.css";

const PAGE_SIZE = 20;
const TIMEOUT_MS = 15000;

type Load =
  | { state: "loading" }
  | { state: "ready"; snapshot: HorizonSnapshot; loadedAt: number }
  | { state: "error"; kind: HorizonErrorKind; detail: string };

const emptyCopy: Record<HorizonStatus, [string, string]> = {
  no_run: ["No completed run yet", "Horizon rankings appear after a pipeline run finishes."],
  legacy_unavailable: ["Older run without saved scores", "The latest run has no saved scores, so it has no horizon rankings."],
  invalid_snapshot: ["Saved scores could not be used", "The latest run's score snapshot is invalid. No ranking is shown in its place."],
  serialization_unavailable: ["Scores were not stored", "The latest run could not store its score snapshot. No ranking is shown in its place."],
  unscoped: ["No explicit horizons in this run", "This is normal when a run uses legacy rules. Their scores are not assigned to a horizon here."],
  saved: ["No horizon rankings in this run", "The run was saved without any horizon groups."],
};
const errorCopy: Record<HorizonErrorKind, [string, string]> = {
  unsupported: ["Horizon rankings are not available on this server", "It may be running an older version. The rest of this page is unaffected."],
  auth: ["Sign-in needed", "The server refused this request. Reload the page to sign in again."],
  malformed: ["Horizon rankings could not be verified", "The response did not match the expected format, so nothing from it is shown."],
  unavailable: ["Horizon rankings could not be loaded", "Try again in a moment."],
};

function Instant({ value }: { value: string }) {
  return <time dateTime={value}>{formatInstant(value)}</time>;
}

function RankRow({ row, clocks, loadedAt, reasons }: { row: HorizonRow; clocks?: Map<string,SignalRecord>; loadedAt: number; reasons?: string[] }) {
  const scores = Object.entries(row.signal_scores);
  const gates = failedGates(row);
  return <li>
    {reasons?.map(reason => <p key={reason} className="horizon-reason">{reason}</p>)}
    <details>
      <summary>
        <span className="horizon-rank"><span className="horizon-sr">Saved rank </span>{row.rank}</span>
        <span className="horizon-symbol"><strong>{row.ticker}</strong> <small>{row.sector?.trim() || "Sector not recorded"} · {scores.length===1 ? scores[0][0] : scores.length+" rules"}</small></span>
        <span className="horizon-value"><small>Score × 100</small> {formatSavedScore(row.final_score)}</span>
        <span className="horizon-value"><small>Confidence</small> {formatSavedScore(row.confidence, 0, "%")}</span>
      </summary>
      <div className="horizon-evidence">
        <ul>{scores.map(([name, score]) => {
          const record = clocks?.get(name);
          return <li key={name}>
            <strong>{name}</strong> <span>rule score {Number(score.toFixed(4))}</span>
            {record && <p>Available <Instant value={record.available_at} />, {isExpired(record, loadedAt) ? "expired" : "expires"} <Instant value={record.expires_at} /></p>}
          </li>;
        })}</ul>
        {gates.length > 0 && <p>Other gates not met: {gates.join(", ")}</p>}
        <p>Market cap: {row.market_cap === null ? "not recorded" : `${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(row.market_cap)} (currency not recorded)`}</p>
      </div>
    </details>
  </li>;
}

function HorizonPanel({ group, groups, loadedAt, signals, query, onQuery }: {
  group: HorizonGroup; groups: HorizonGroup[]; loadedAt: number;
  signals: ScopedSignal[]; query: string; onQuery: (value: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [rule, filterRule] = useState("");
  const view = useMemo(() => horizonView(group, signals), [group, signals]);
  const coverage = useMemo(() => ruleCoverage(group, signals), [group, signals]);
  // Index once per run instead of scanning all clocks for every contributor on each keypress.
  const clocks = useMemo(() => {
    const index = new Map<string,Map<string,SignalRecord>>();
    for (const record of group.signals) {
      const row = index.get(record.ticker) ?? new Map<string,SignalRecord>();
      row.set(record.name,record);
      index.set(record.ticker,row);
    }
    return index;
  }, [group]);
  const matches = (row:HorizonRow) => matchesSymbol(row.ticker,query) &&
    (!rule || Object.prototype.hasOwnProperty.call(row.signal_scores,rule));
  const label = horizonLabel(group.unit, group.count);
  const ranked = view.ranked.filter(matches);
  const withheld = view.withheld.filter(({row})=>matches(row));
  const visible = showAll ? ranked : ranked.slice(0, PAGE_SIZE);
  const searching = query.trim() !== "" || !!rule;
  const elsewhere = searching && !ranked.length && !withheld.length
    ? groups.filter(other => other !== group && other.rows.some(matches)) : [];

  return <div className="horizon-panel">
    <div className="horizon-panel-head">
      <h3>{label} <span className="horizon-badge">Research only</span></h3>
      <label>Signal<select value={rule} onChange={e=>{filterRule(e.target.value);setShowAll(false)}}>
        <option value="">All signals</option>
        {coverage.filter(r=>r.scoredRows>0).map(r=><option key={r.name} value={r.name}>{r.name} · {r.scoredRows} {r.scoredRows===1?"stock":"stocks"}</option>)}
      </select></label>
      <label>Find a symbol<input type="search" value={query} onChange={event => onQuery(event.target.value)} placeholder="e.g. CSX" autoComplete="off" spellCheck={false} /></label>
    </div>
    <p className="horizon-note">{rule
      ? "Showing stocks that used this signal. Each keeps its full score and original rank."
      : "Stocks may use different signals. Open any row to check its sources and times."}</p>
    {coverage.some(r=>r.name===rule && r.scoredRows===1) && <p className="horizon-warning">Only one stock received this signal. There is no peer ranking for this signal alone.</p>}
    {allExpired(group, loadedAt) && <p className="horizon-warning">Every rule record in this horizon had expired when this page loaded it. Treat this as a past ranking.</p>}
    <p className="horizon-note" role="status">
      {searching ? `${ranked.length} of ${view.ranked.length} ranked symbols match in ${label}.` : `${view.ranked.length} ranked in ${label}.`}
      {withheld.length > 0 && ` ${withheld.length} withheld.`}
      {elsewhere.length > 0 && ` Also check ${elsewhere.map(other => horizonLabel(other.unit, other.count)).join(", ")}.`}
    </p>
    {visible.length > 0 && <ol className="horizon-rows" aria-label={`Ranking for ${label}`}>{visible.map(row => <RankRow key={row.ticker} row={row} clocks={clocks.get(row.ticker)} loadedAt={loadedAt} />)}</ol>}
    {ranked.length > PAGE_SIZE && <button type="button" onClick={() => setShowAll(value => !value)}>{showAll ? `Show first ${PAGE_SIZE}` : `Show all ${ranked.length}`}</button>}
    {withheld.length > 0 && <details className="horizon-more">
      <summary>Withheld from the ranking ({withheld.length})</summary>
      <p className="horizon-note">A rule behind the score no longer matches this horizon or symbol in the current rule list. It may have changed since the run. Other ranks keep their saved numbers.</p>
      <ul className="horizon-rows">{withheld.map(({ row, reasons }) => <RankRow key={row.ticker} row={row} clocks={clocks.get(row.ticker)} loadedAt={loadedAt} reasons={reasons} />)}</ul>
    </details>}
    <details className="horizon-more">
      <summary>Rule coverage ({coverage.length})</summary>
      {coverage.length === 0 ? <p className="horizon-note">No rules are recorded for this horizon.</p>
        : <dl className="horizon-coverage">{coverage.map(rule => <div key={rule.name}>
          <dt>{rule.name}</dt>
          <dd>{rule.standing}</dd>
          <dd>Tickers: {rule.tickers}</dd>
          <dd>Timing records for {rule.recordTickers} {rule.recordTickers === 1 ? "symbol" : "symbols"}, scores in {rule.scoredRows} of {group.rows.length} saved rows</dd>
        </div>)}</dl>}
    </details>
  </div>;
}

function RuleModes({ signals, groups }: { signals: ScopedSignal[]; groups: HorizonGroup[] }) {
  const { legacy, incomplete, unreported, declared } = ruleOverview(signals);
  const saved = new Set(groups.map(horizonKey));
  const unsaved = declared.filter(item => !saved.has(horizonKey(item)));
  return <details className="horizon-more">
    <summary>Current rules and their horizons ({signals.length})</summary>
    {signals.length === 0 && <p className="horizon-note">The current rule list is empty or did not load. Saved ranks cannot be checked against current rules.</p>}
    <dl className="horizon-coverage">
      {legacy.length > 0 && <div><dt>Legacy ({legacy.length})</dt><dd>No default horizon. Individual outputs may specify one.</dd><dd>{legacy.join(", ")}</dd></div>}
      {declared.filter(item => saved.has(horizonKey(item))).map(item => <div key={horizonKey(item)}><dt>{horizonLabel(item.unit, item.count)}</dt><dd>{item.names.join(", ")}</dd></div>)}
      {unsaved.map(item => <div key={horizonKey(item)}><dt>{horizonLabel(item.unit, item.count)}</dt><dd>Declared, but no ranking for it is available.</dd><dd>{item.names.join(", ")}</dd></div>)}
      {incomplete.length > 0 && <div><dt>Incomplete scope ({incomplete.length})</dt><dd>Marked as research, but the horizon or ticker list is missing or invalid.</dd><dd>{incomplete.join(", ")}</dd></div>}
      {unreported.length > 0 && <div><dt>Scope not reported ({unreported.length})</dt><dd>The server did not say whether these are legacy or research rules.</dd><dd>{unreported.join(", ")}</dd></div>}
    </dl>
  </details>;
}

export default function SignalHorizons({ signals, runId }: { signals: ScopedSignal[]; runId?: string }) {
  const id = useId();
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT_MS);
    // Clear first, so an earlier ranking never sits under a newer failure.
    setLoad({ state: "loading" });
    fetchHorizons(controller.signal, fetch, runId)
      .then(snapshot => { if (current) setLoad({ state: "ready", snapshot, loadedAt: Date.now() }); })
      .catch((error: unknown) => {
        if (!current) return;
        if (error instanceof HorizonError) setLoad({ state: "error", kind: error.kind, detail: error.message });
        else setLoad({ state: "error", kind: "unavailable", detail: timedOut ? "The request timed out." : "Unexpected error." });
      })
      .finally(() => clearTimeout(timeout));
    return () => { current = false; clearTimeout(timeout); controller.abort(); };
  }, [attempt, runId]);

  const snapshot = load.state === "ready" ? load.snapshot : null;
  const groups = snapshot?.groups ?? [];
  const group = groups.find(item => horizonKey(item) === chosen) ?? groups[0];
  const rejected = Object.entries(snapshot?.rejected ?? {}).filter(([, count]) => count > 0);

  return <section className="signal-horizons" aria-labelledby={`${id}-title`}>
    <div className="horizon-head">
      <h2 id={`${id}-title`}>Signal horizons</h2>
      <button type="button" onClick={() => setAttempt(value => value + 1)} disabled={load.state === "loading"}>{load.state === "error" ? "Try again" : "Refresh"}</button>
    </div>
    <p className="horizon-note">Compare scores within one horizon. Each score reflects the model’s ranking.</p>
    {load.state === "loading" && <p className="horizon-note" role="status">Loading horizon rankings…</p>}
    {load.state === "error" && <div className="horizon-empty" role="alert">
      <h3>{errorCopy[load.kind][0]}</h3><p>{errorCopy[load.kind][1]}</p>
      {(load.kind === "malformed" || load.kind === "unavailable") && <p>{load.detail}</p>}
    </div>}
    {load.state === "ready" && snapshot && <>
      {(snapshot.run_id || snapshot.decision_at) && <dl className="horizon-run">
        <div><dt>Decision time</dt><dd>{snapshot.decision_at ? <Instant value={snapshot.decision_at} /> : "Not recorded"}</dd></div>
        <div><dt>Run</dt><dd>{snapshot.run_id ?? "Not recorded"}</dd></div>
        <div><dt>Loaded</dt><dd><Instant value={`${new Date(load.loadedAt).toISOString().slice(0, 19)}Z`} /></dd></div>
      </dl>}
      {!group ? <div className="horizon-empty"><h3>{emptyCopy[snapshot.score_status][0]}</h3><p>{emptyCopy[snapshot.score_status][1]}</p></div> : <>
        <div className="horizon-picker" role="group" aria-label="Choose one horizon">
          {horizonUnits.map(unit => {
            const members = groups.filter(item => item.unit === unit);
            return members.length > 0 && <fieldset key={unit}>
              <legend>{unitHeading(unit)}</legend>
              {members.map(item => <label key={item.count}>
                <input type="radio" name={`${id}-horizon`} checked={item === group} onChange={() => setChosen(horizonKey(item))} />
                <span>{item.count}<span className="horizon-sr"> {unitHeading(unit).toLowerCase()}</span></span>
              </label>)}
            </fieldset>;
          })}
        </div>
        {query.trim() && <div className="horizon-symbol-links">
          {groups.filter(g=>g.rows.some(row=>symbolKey(row.ticker)===symbolKey(query))).map(g=>
            <button type="button" aria-pressed={g===group} key={horizonKey(g)} onClick={()=>setChosen(horizonKey(g))}>
              {symbolKey(query)} · {horizonLabel(g.unit,g.count)}
            </button>
          )}
        </div>}
        <HorizonPanel key={horizonKey(group)} group={group} groups={groups} loadedAt={load.loadedAt} signals={signals} query={query} onQuery={setQuery} />
      </>}
      {rejected.length > 0 && <details className="horizon-more">
        <summary>Rejected by the server ({rejected.reduce((sum, [, count]) => sum + count, 0)})</summary>
        <p className="horizon-note">Excluded before these rankings were built, by recorded reason.</p>
        <dl className="horizon-coverage">{rejected.map(([reason, count]) => <div key={reason}><dt>{reason.replace(/_/g, " ").trim() || "No reason recorded"}</dt><dd>{count}</dd></div>)}</dl>
      </details>}
    </>}
    {load.state !== "loading" && <RuleModes signals={signals} groups={groups} />}
  </section>;
}
