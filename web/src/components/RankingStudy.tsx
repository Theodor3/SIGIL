import { useEffect, useMemo, useRef, useState } from "react";
import { fetchRankings, parseRankings, type RankingPage } from "../lib/savedRankings";
import { compareRanking, decisionDay, type RankRules } from "../lib/rankingStudy";
import { checkTape, MAX_TAPE_BYTES } from "../lib/equityTape";
import { useSharedTape } from "../hooks/useSharedTape";
import "./RankingStudy.css";

const PAGE_SIZE = 20;
const format = (value: number, unit = "%") =>
  (value > 0 ? "+" : "") + (100 * value).toFixed(2) + unit;

function FileButton({ label, load }: { label: string; load: (file: File) => Promise<void> }) {
  return <label className="rs-file">{label}
    <input type="file" accept=".json" aria-label={label} onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (file) void load(file);
      event.currentTarget.value = "";
    }}/>
  </label>;
}

function exportPage(page: RankingPage) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(page)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "sigil-rankings.json";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RankingStudy({ offline = false }: { offline?: boolean }) {
  const [tape, setTape] = useSharedTape();
  const [page, setPage] = useState<RankingPage | null>(null);
  const [query, setQuery] = useState<{ offset: number } | null>(offline ? null : { offset: 0 });
  const [loading, setLoading] = useState(!offline);
  const [error, setError] = useState("");
  const [priceError, setPriceError] = useState("");
  const [rules, setRules] = useState<RankRules>({ top: 5, horizon: 5, costBps: 10 });
  const request = useRef(0);
  const priceLoad = useRef(0);

  useEffect(() => {
    if (!query || offline) return;
    const stop = new AbortController();
    const id = ++request.current;
    setPage(null);
    setError("");
    setLoading(true);
    fetchRankings(PAGE_SIZE, query.offset, stop.signal).then(data => {
      if (request.current === id && !stop.signal.aborted) setPage(data);
    }).catch(() => {
      if (request.current === id && !stop.signal.aborted)
        setError("Could not read saved runs. Retry or load an exported ranking page.");
    }).finally(() => {
      if (request.current === id && !stop.signal.aborted) setLoading(false);
    });
    return () => stop.abort();
  }, [query, offline]);

  useEffect(() => () => { priceLoad.current++; }, []);

  async function loadRuns(file: File) {
    const id = ++request.current;
    setQuery(null);
    setPage(null);
    setError("");
    setLoading(true);
    try {
      if (file.size > 32_000_000) throw Error();
      const data = parseRankings(JSON.parse(await file.text()));
      if (id === request.current) setPage(data);
    } catch {
      if (id === request.current) setError("Use an intact saved rankings page in JSON format up to 32 MB.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  async function loadPrices(file: File) {
    const id = ++priceLoad.current;
    setPriceError("");
    try {
      if (file.size > MAX_TAPE_BYTES) throw Error();
      const input = checkTape(JSON.parse(await file.text()));
      if (id === priceLoad.current) setTape(input);
    } catch {
      if (id === priceLoad.current) setPriceError("Price import failed. Use the 253-session Equity returns JSON."
        + (tape ? " Previous prices remain active." : ""));
    }
  }

  const results = useMemo(() => (page?.runs ?? []).map(run => ({
    run, result: compareRanking(run, tape, rules),
  })), [page, tape, rules]);
  const gaps = results.flatMap(({ result }) => result.measured ? [result.gap] : []);
  const scale = Math.max(0.0001, ...gaps.map(Math.abs));
  const next = page?.next_offset;

  return <section className="ranking-study" id="ranking-study" aria-labelledby="rs-question">
    <header>
      <span className="rs-label">Sigil / Historical rankings</span>
      <h1 id="rs-question">Did the top picks beat their sector peers?</h1>
      <p>Compare each saved decision with the other eligible stocks in the same sectors. Both sides use identical dates and costs.</p>
    </header>

    <div className="rs-sources">
      <div>
        <h2>Saved rankings</h2>
        <p role="status">{loading ? "Reading rankings…" : !page ? "No rankings loaded" : query
          ? page.runs.length ? "Completed runs · " + (query.offset + 1) + "–" + (query.offset + page.runs.length) : "No completed runs on this page"
          : "Local file · unverified origin · " + page.runs.length + " runs"}</p>
        <div className="rs-actions">
          <FileButton label="Load saved runs" load={loadRuns}/>
          {!offline && <button disabled={loading} onClick={() => setQuery({ offset: 0 })}>Latest runs</button>}
          {query && page && page.runs.length > 0 && <button onClick={() => exportPage(page)}>Save page</button>}
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      <div>
        <h2>Adjusted prices</h2>
        <p>{tape ? tape.rows.length + " stocks · " + tape.rows[0].bars[0].date + " to " + tape.asOf
          : "Use the same JSON as Equity returns"}</p>
        <div className="rs-actions">
          <FileButton label="Load prices" load={loadPrices}/>
          {tape && <button onClick={() => { priceLoad.current++; setTape(null); setPriceError(""); }}>Clear prices</button>}
        </div>
        {priceError && <p role="alert">{priceError}</p>}
      </div>
    </div>

    <div className="rs-actions rs-rules">
      <label>Eligible picks<select value={rules.top} onChange={e => setRules({ ...rules, top: +e.target.value as RankRules["top"] })}>
        {[1, 3, 5].map(n => <option key={n} value={n}>Top {n}</option>)}
      </select></label>
      <label>Hold<select value={rules.horizon} onChange={e => setRules({ ...rules, horizon: +e.target.value as RankRules["horizon"] })}>
        {[1, 5, 20].map(n => <option key={n} value={n}>{n} session{n === 1 ? "" : "s"}</option>)}
      </select></label>
      <label>Round trip<select value={rules.costBps} onChange={e => setRules({ ...rules, costBps: +e.target.value as RankRules["costBps"] })}>
        {[0, 10, 25].map(n => <option key={n} value={n}>{n} bp</option>)}
      </select></label>
    </div>

    {results.length > 0 && <>
      <h2 aria-live="polite">{gaps.length} of {results.length} runs measurable
        {gaps.length > 0 && " · " + gaps.filter(g => g > 0).length + " beat peers"}
      </h2>
      <p>Open a run to inspect its saved ranks. Dates use New York time. The gap is the net return difference in percentage points. Runs may overlap.</p>
      <div className="rs-list">
        {results.map(({ run, result }) => <details key={run.run_id}>
          <summary>
            <span>{decisionDay(run.decision_at) ?? "Undated"} <small>{run.run_id.slice(0, 8)}</small></span>
            {result.measured ? <>
              <span className="rs-axis" aria-hidden="true">
                <i className={result.gap < 0 ? "rs-negative" : ""} style={{ width: Math.abs(result.gap) / scale * 50 + "%" }}/>
              </span>
              <strong>{format(result.gap, " pp")}</strong>
            </> : <span className="rs-reason">{result.reason}</span>}
          </summary>
          <p>Run {run.run_id} · Decision {run.decision_at ?? "unavailable"} · {run.row_count} ranked · {run.rows.filter(r => r.eligible).length} eligible</p>
          {result.measured ? <>
            <p>Close {result.entry} → {result.exit} · Picks {format(result.picks)} · Peers {format(result.peers)} after costs</p>
            {result.pairs.map(pair => <div className="rs-pair" key={pair.ticker}>
              <span>#{pair.rank} <b>{pair.ticker}</b> {format(pair.pickNet)}</span>
              <span>{pair.sector} · {format(pair.peerNet)}<small>{pair.peers.join(", ")}</small></span>
            </div>)}
          </> : run.score_status === "saved" && <p>Eligible leaders · {run.rows.filter(r => r.eligible).slice(0, rules.top)
            .map(r => "#" + r.rank + " " + r.ticker).join(", ") || "None"}</p>}
        </details>)}
      </div>
    </>}

    {query && <div className="rs-actions">
      {query.offset > 0 && <button disabled={loading} onClick={() => setQuery({ offset: Math.max(0, query.offset - PAGE_SIZE) })}>Newer runs</button>}
      {next != null && <button disabled={loading} onClick={() => setQuery({ offset: next })}>Older runs</button>}
    </div>}

    <details className="rs-method" open={!results.length}>
      <summary>How to reproduce this comparison</summary>
      <p>Use a saved page from this view or the full JSON response from <code>/api/research/rankings?limit=20</code>. The dashboard shortlist lacks the other ranks. Files stay in this tab. Equity returns shares the price import.</p>
      <p>Use the original eligible order and saved sectors. For each pick, equally weight every eligible non-pick in its sector. Average the picks and their matched peer groups separately. Missing sectors, peers or required prices block that entire comparison.</p>
      <p>Enter at the first observed adjusted close on a later New York date. Exit after the chosen number of subsequent price rows. Subtract the round-trip cost from both returns once. Equal costs cancel in the gap.</p>
      <p>Results depend on the supplied calendar and may reflect later price adjustments. Check exchange dates and the provenance of local files independently. Each result is a historical simulation.</p>
    </details>
  </section>;
}
