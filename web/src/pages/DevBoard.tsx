import BoardCards, { headers, type Card } from "./BoardCards";
import { useEffect, useState } from "react";
import "./DevBoard.css";

type Stats = { n: number; mean_bps: number | null; hit_rate: number | null };
const labels = { review: "Review", rejected: "Rejected", insufficient: "Insufficient" };
type Status = keyof typeof labels;
type Result = {
  id: string; title: string; symbol: string; rule: Record<string, unknown>;
  train: Stats; holdout: Stats; status: Status; reason: string;
};
type Run = {
  id: string; created_at: string; split: string; benchmark: string;
  source?: string; input_sha256?: string; engine_sha256?: string; cost_bps: number; results: Result[];
};
type Task = Card;
type Report = { version: 1; runs: Run[]; tasks: Task[]; archive?: Card[] };
const command = "python -m research.dev_board run prices.csv --split 2024-01-01";
const statuses = Object.keys(labels) as Status[];
const string = (s: unknown) => typeof s === "string";
const stats = (s: Stats) => s && Number.isSafeInteger(s.n) && s.n >= 0
  && (s.mean_bps === null || Number.isFinite(s.mean_bps))
  && (s.hit_rate === null || (Number.isFinite(s.hit_rate) && s.hit_rate >= 0 && s.hit_rate <= 1));

function parseReport(raw: string): Report {
  const data: Report = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.tasks) || !Array.isArray(data.runs)
    || !data.tasks.every(t => t && [t.id, t.title, t.status, t.note ?? "", t.owner ?? "", t.updated_at ?? ""].every(string)
      && (string(t.scope) || (Array.isArray(t.scope) && t.scope.every(string))))
    || !data.runs.every(r => r && [r.id, r.created_at, r.split, r.benchmark].every(string)
      && [r.source??"",r.input_sha256??"",r.engine_sha256??""].every(string) && Number.isFinite(r.cost_bps) && Array.isArray(r.results)
      && r.results.every(x => x && [x.id, x.title, x.symbol, x.reason].every(string)
        && statuses.includes(x.status) && x.rule && typeof x.rule === "object"
        && stats(x.train) && stats(x.holdout)))) {
    throw new Error("Expected a Dev Board v1 report.");
  }
  if (data.archive !== undefined && (!Array.isArray(data.archive) || !data.archive.every(t=>t && [t.id,t.title,t.status,t.note,t.owner,t.updated_at].every(string) && Array.isArray(t.scope) && t.scope.every(string)))) throw Error("Invalid archive");
  if (!data.tasks.every(t=>(t.kind===undefined||string(t.kind))&&(!t.history||(Array.isArray(t.history)&&t.history.every(h=>h&&[h.at,h.actor,h.action,h.note].every(string)))))) throw Error("Invalid history");
  data.runs.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return data;
}

const bps = (v: number | null) => v === null ? "—" : (v > 0 ? "+" : "") + v.toFixed(1);
const hit = (s: Stats) => s.hit_rate === null ? "—" : (s.hit_rate * 100).toFixed(1) + "%";
const scopeText = (t: Task) => Array.isArray(t.scope) ? t.scope.join(", ") : t.scope;

function Bar({ value, max }: { value: number | null; max: number }) {
  const width = 50 * Math.abs(value ?? 0) / max;
  return <div className="db-bar"><span aria-hidden="true"><i style={{
    width: width + "%", left: (value !== null && value < 0 ? 50 - width : 50) + "%",
  }}/></span>{bps(value)}</div>;
}

export default function DevBoard() {
  const [report, setReport] = useState<Report>();
  const [selected, setSelected] = useState("");
  const index = Math.max(0, report?.runs.findIndex(r=>r.id===selected) ?? 0);
  const setIndex = (i:number) => setSelected(report?.runs[i]?.id ?? "");
  const [offline,setOffline] = useState(false);
  const [sync,setSync] = useState("Connecting…");
  const [tick,setTick] = useState(0);
  useEffect(()=>{
    if(offline)return;
    let active=true;
    let timer:number|undefined;
    const controller=new AbortController();
    async function refresh(){
      try {
        const res=await fetch("/api/dev-board",{headers,signal:controller.signal,cache:"no-store"});
        if(!res.ok)throw Error();
        const next=parseReport(await res.text());
        if(active){setReport(next);setSync("Connected · "+new Date().toLocaleTimeString())}
      }catch{
        if(active)setSync("Disconnected · showing last available data")
      }finally{
        if(active)timer=window.setTimeout(refresh,5000)
      }
    }
    void refresh();
    return ()=>{active=false;controller.abort();window.clearTimeout(timer)};
  },[offline,tick]);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [limit, setLimit] = useState(40);
  const run = report?.runs[index];
  const tasks = report?.tasks ?? [];
  const results = run?.results ?? [];
  const matching = results.filter(x => (filter === "all" || x.status === filter)
    && [x.symbol, x.title, x.reason, x.id].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const max = results.reduce((m, x) => Math.max(m, Math.abs(x.train.mean_bps ?? 0),
    Math.abs(x.holdout.mean_bps ?? 0)), 1);

  function reset() {
    setFilter("all"); setQuery(""); setLimit(40); setMessage("");
  }
  async function load(file: File) {
    setLoading(true);
    try {
      const next = parseReport(await file.text());
      setOffline(true); setReport(next); setSelected(""); reset();
      setMessage("Loaded " + file.name + " locally.");
    } catch {
      setMessage("Could not read this file. Select a Dev Board v1 JSON export."
        + (report ? " The previous report is still displayed." : ""));
    } finally { setLoading(false); }
  }
  async function copy() {
    const lines = ["Sigil Dev Board · Research only", ...tasks.map(t =>
      `[${t.status}] ${t.id} · ${t.title} · ${t.owner || "Unassigned"} · ${scopeText(t)} · ${t.note || ""}`)];
    if (run) {
      lines.push(`Run ${run.id} · split ${run.split} · ${run.benchmark} · ${run.cost_bps} bps cost`,
        `${matching.length} of ${results.length} hypotheses match the current filters. Review requires independent validation.`,
        ...matching.slice(0, limit).map(x =>
          `[${x.status}] ${x.id} · ${x.symbol} ${x.title} · holdout ${bps(x.holdout.mean_bps)} bps (n=${x.holdout.n}) · ${x.reason}`));
      if (matching.length > limit) lines.push(`Only first ${limit} matches shown. See full report.`);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setMessage("Copied task ownership and visible results.");
    } catch { setMessage("Clipboard access unavailable. Select and copy the board text manually."); }
  }

  return <section className="sigil-db">
    <header><div><small>Sigil / Engineering</small><h1>Dev Board</h1></div>
      <div className="db-controls">
        {offline && <button onClick={()=>{setOffline(false);setReport(undefined);setMessage("");setSync("Connecting…");setSelected("")}}>Return to live board</button>}
        {report && <button onClick={copy}>Copy handoff</button>}
        <label className="db-import">{loading ? "Reading…" : "Open report"}
          <input type="file" accept=".json,application/json" disabled={loading} onChange={e => {
            const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file);
          }}/>
        </label>
      </div>
    </header>
    <p role="status">{offline?"Read-only snapshot":sync} {message}</p>
    <BoardCards key={offline?"snapshot":"live"} tasks={tasks} archive={report?.archive??[]}
      live={!offline&&sync.startsWith("Connected")} refresh={()=>setTick(n=>n+1)}/>
    {(!report || !run) && <div className="db-panel">
      <h2>{report ? "No research runs yet" : "Bring in your research history"}</h2>
      <p>Run a batch from the Sigil root. The live board reads its shared ledger.</p>
      <pre>{command}</pre>
    </div>}
    {run && <div className="db-panel">
      <header><h2>Research history</h2>
        <select aria-label="Research run" value={index} onChange={e => {setIndex(Number(e.target.value)); reset();}}>
          {report?.runs.map((r, i) => <option key={r.id} value={i}>{r.created_at} · {r.id.slice(0, 10)}</option>)}
        </select>
      </header>
      <p>Holdout from {run.split} · Benchmark {run.benchmark} · Cost {run.cost_bps} bps</p>
      <details><summary>Data and engine versions</summary>
        <p>{run.source||"Source not recorded"}</p><code>Input · {run.input_sha256||"Unknown"}</code><br/>
        <code>Engine · {run.engine_sha256||"Unknown"}</code>
      </details>
      <div className="db-controls">
        {(["all", ...statuses] as const).map(s => <button key={s} aria-pressed={filter === s}
          onClick={() => {setFilter(s); setLimit(40);}}>
          {s === "all" ? "All" : labels[s]} <b>{s === "all" ? results.length : results.filter(x => x.status === s).length}</b>
        </button>)}
        <input aria-label="Filter hypotheses" placeholder="Symbol, rule title or reason" value={query}
          onChange={e => {setQuery(e.target.value); setLimit(40);}}/>
      </div>
      <p>Mean excess return per trade in basis points. The center line marks zero. Review candidates need independent validation.</p>
      <div className="db-row db-head"><span>Hypothesis</span><span>Training</span><span>Holdout</span><span>Decision</span></div>
      {!matching.length && <p>No matching hypotheses.</p>}
      {matching.slice(0, limit).map(x => <details key={run.id + "/" + x.id}>
        <summary className="db-row">
          <div><b>{x.symbol}</b> {x.title}</div>
          <div className="db-train"><small>Training</small><Bar value={x.train.mean_bps} max={max}/></div>
          <div><small>Holdout</small><Bar value={x.holdout.mean_bps} max={max}/></div>
          <strong className={"db-" + x.status}>{labels[x.status]}</strong>
        </summary>
        <div className="db-detail"><b>{x.reason}</b>
          <p>Training · {x.train.n} trades · {hit(x.train)} hit rate</p>
          <p>Holdout · {x.holdout.n} trades · {hit(x.holdout)} hit rate</p>
          <code>{x.id}</code><pre>{JSON.stringify(x.rule, null, 2)}</pre>
        </div>
      </details>)}
      {matching.length > limit && <button onClick={() => setLimit(limit + 40)}>Show more · {matching.length - limit} remaining</button>}
    </div>}
  </section>;
}
