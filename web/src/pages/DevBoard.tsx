import { useEffect, useState, type FormEvent } from "react";
import {
  actionsFor, categories, matches, readBoard, states,
  type Board, type Card, type Category, type Filter,
} from "../lib/devBoard";
import "./DevBoard.css";

const endpoint = "/api/dev-board";
const headers = { "X-Sigil-Board": "1" };
const labels: Record<string, string> = {
  take: "Take", update: "Update", block: "Block", fail: "Log failure",
  handoff: "Hand off", done: "Complete", resolve: "Resolve",
};
function when(stamp: string) {
  const date = new Date(stamp);
  return Number.isNaN(date.getTime()) ? stamp : date.toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

export default function DevBoard() {
  const [board, setBoard] = useState<Board>();
  const [file, setFile] = useState("");
  const [online, setOnline] = useState(false);
  const [denied, setDenied] = useState<401 | 403>();
  const [status, setStatus] = useState("Connecting…");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Category | "all">("all");
  const [edit, setEdit] = useState<Card | "new">();
  const [category, setCategory] = useState<Category>("work");

  // A successful poll cannot establish write access after a rejected save.
  // Clear the protected view immediately and let a reload recheck the session.
  function restrict(code: 401 | 403) {
    setDenied(code);
    setOnline(false);
    setBoard(undefined);
    setEdit(undefined);
    setError("");
    setOwner("");
    setQuery("");
  }

  useEffect(() => {
    if (file || busy || denied) return;
    let active = true;
    let timer = 0;
    let controller: AbortController;
    async function poll() {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch(endpoint, { cache: "no-store", headers,
          signal: controller.signal, mode: "same-origin", redirect: "error" });
        if (!active) return;
        if (res.status === 401 || res.status === 403) {
          restrict(res.status);
          return;
        }
        if (!res.ok) throw Error();
        const next = readBoard(await res.json());
        if (active) {
          setBoard(next);
          setOnline(true);
          setStatus("Connected · " + new Date().toLocaleTimeString());
        }
      } catch {
        if (active) {
          setOnline(false);
          setStatus("Disconnected · Changes paused");
        }
      } finally {
        window.clearTimeout(timeout);
        if (active) timer = window.setTimeout(poll, 5000);
      }
    }
    void poll();
    return () => { active = false; controller?.abort(); window.clearTimeout(timer); };
  }, [file, busy, denied]);

  function switchSource(name: string, next?: Board) {
    setEdit(undefined);
    setOnline(false);
    setFile(name);
    setBoard(next);
    setError("");
    setQuery("");
    setFilter("all");
    setKind("all");
    setStatus(name ? "Read-only · " + name : "Connecting…");
  }

  async function preview(input: HTMLInputElement) {
    const selected = input.files?.[0];
    input.value = "";
    if (!selected) return;
    setBusy(true);
    try {
      if (selected.size > 20_000_000) throw Error();
      switchSource(selected.name, readBoard(JSON.parse(await selected.text()), true));
    } catch {
      setError("Choose a Sigil Dev Board JSON export under 20 MB.");
    } finally {
      setBusy(false);
    }
  }

  const cards = board?.tasks ?? [];
  const filtered = cards.filter(c => (kind === "all" || c.kind === kind) && matches(c, query));
  const visible = filtered.filter(c => filter === "all" || c.status === filter);
  const writable = !file && !denied && online && !busy;
  const existing = edit && edit !== "new" ? edit : undefined;
  const stale = existing && cards.find(c => c.id === existing.id)?.revision !== existing.revision;
  const actions = existing ? actionsFor(existing, owner) : [];
  const canSave = writable && owner.trim() && !stale && (!existing || actions.length > 0);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || !edit) return;
    const fields = new FormData(event.currentTarget);
    const field = (key: string) => String(fields.get(key) ?? "").trim();
    const cmd = field("cmd");
    const target = existing ? { id: existing.id, revision: existing.revision } : {
      title: field("title"), kind: category,
      scope: field("scope").split(/\r?\n/).map(s => s.trim()).filter(Boolean),
    };
    setBusy(true);
    setError("");
    try {
      const res = await fetch(endpoint, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ ...target, cmd, owner: owner.trim(), note: field("note") }),
      });
      if (res.status === 401 || res.status === 403) {
        restrict(res.status);
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(typeof body?.detail === "string" ? body.detail : "Check the card fields and your session.");
        return;
      }
      setEdit(undefined);
      setFilter("all");
      setKind("all");
      setQuery("");
    } catch {
      setError("Save unconfirmed. Check the card history before trying again.");
    } finally {
      setOnline(false);
      setStatus("Refreshing…");
      setBusy(false);
    }
  }

  return <div className="dev-board">
    <header className="db-row">
      <div><h1>Dev Board</h1><p>Agent assignments, file claims and handoffs</p></div>
      <div className="db-source">
        <span className={online ? "db-live" : ""}>{!file && denied ? "Restricted" : status}</span>
        {file ? <button onClick={() => switchSource("")}>Return to board</button> :
          <label className="db-import">Open snapshot
            <input type="file" accept=".json,application/json" disabled={busy || !!edit}
              onChange={e => void preview(e.currentTarget)} />
          </label>}
      </div>
    </header>

    {!file && denied && <div className="db-row">
      <p role="alert">{denied === 401
        ? "Sign-in required. Reload the board to check your session."
        : "Access denied. Open the board from the Sigil dashboard and check your permissions."}</p>
      <button type="button" onClick={() => window.location.reload()}>Reload board</button>
    </div>}
    <div className="db-tools">
      <input aria-label="Search tasks" type="search" placeholder="Find a task, owner or path"
        value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="Category" value={kind} onChange={e => setKind(e.target.value as Category | "all")}>
        <option value="all">All categories</option>
        {Object.entries(categories).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      {!file && <>
        <input aria-label="Your session label" placeholder="Your session label" disabled={busy || !!denied}
          maxLength={80} autoComplete="off" value={owner} onChange={e => setOwner(e.target.value)} />
        <button className="db-primary" disabled={!writable || !!edit}
          onClick={() => { setCategory("work"); setEdit("new"); setError(""); }}>+ New card</button>
      </>}
    </div>
    {edit && <form key={existing?.id ?? "new"} className="db-panel" onSubmit={save}>
      <div className="db-row">
        <h2>{existing?.title ?? "Create a card"}</h2>
        <button type="button" disabled={busy} onClick={() => { setEdit(undefined); setError(""); }}>Cancel</button>
      </div>
      {existing && <p>{existing.note}</p>}
      {stale && <p role="alert">This card changed. Cancel and reopen it to see the latest handoff.</p>}
      {!owner.trim() && <p>Add a session label above to record your update.</p>}
      {existing && !!owner.trim() && !actions.length && <p>Only {existing.owner} can update this card.</p>}
      <div className="db-tools">
        {!existing && <>
          <input aria-label="Title" name="title" placeholder="Card title" required maxLength={180} />
          <select aria-label="New card category" value={category} onChange={e => setCategory(e.target.value as Category)}>
            {Object.entries(categories).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </>}
        <select name="cmd" aria-label="Action" required>
          {existing ? actions.map(a => <option key={a} value={a}>{labels[a]}</option>) : <>
            <option value="queue">Queue</option><option value="claim">Claim</option>
          </>}
        </select>
      </div>
      {!existing && <textarea name="scope" aria-label="Paths" required={category === "work"}
        rows={2} placeholder="One repository path per line. Required for work." />}
      <input name="note" aria-label="Note" maxLength={2000}
        required={existing ? existing.status !== "queued" : category === "research"}
        placeholder={category === "research" && !existing ? "Rule, data vintage, split and costs" : "Note, evidence or next step"} />
      <button className="db-primary" disabled={!canSave}>Save card</button>
    </form>}
    {error && <p role="alert">{error}</p>}

    <div role="group" aria-label="Task status" className="db-filters">
      {Object.entries(states).map(([s, name]) => <button key={s} aria-pressed={filter === s}
        onClick={() => setFilter(s as Filter)}>{name} <b>{s === "all" ? filtered.length :
          filtered.filter(t => t.status === s).length}</b></button>)}
    </div>
    {board && !visible.length && <p className="db-empty">{cards.length ?
      "No tasks match these filters." : "No cards yet. Queue work or claim a file to get started."}</p>}
    <div className="db-cards">
      {visible.map(card => <article key={card.id} className="db-panel" data-status={card.status}>
        <div className="db-row">
          <strong>{card.stuck ? "Stuck" : states[card.status]}</strong>
          <span>{categories[card.kind]} · {card.owner || "Unassigned"}</span>
        </div>
        <h2>{card.title}</h2>
        <p>{card.note || "No update yet."}</p>
        {card.scope.map(path => <code key={path}>{path}</code>)}
        <details>
          <summary>History ({card.history.length})</summary>
          {card.history.map((entry, i) => <p key={i}><b>{entry.actor}</b> · {entry.action} · {when(entry.at)}<br />{entry.note}</p>)}
        </details>
        <div className="db-row db-meta">
          <span>{card.id} · {when(card.updated_at)}</span>
          {!file && card.status !== "done" && <button type="button" disabled={!writable || !!edit}
            onClick={() => { setEdit(card); setError(""); window.scrollTo(0, 0); }}>
            {card.status === "queued" ? "Take" : "Update"}
          </button>}
        </div>
      </article>)}
    </div>

    {board && <div className="db-extras">
      <details><summary>Research batches ({board.runs.length})</summary>
        {board.runs.map(r => <p key={r.id}>{when(r.created_at)} · {r.results.length} rules · {
          r.results.filter(x => x.status === "review").length} need review</p>)}
      </details>
      <details><summary>Legacy archive ({board.archive.length})</summary>
        {board.archive.map(t => <details key={t.id}><summary>{t.title} · {t.status}</summary>
          <p>{t.owner} · {t.updated_at}</p><p>{t.note}</p></details>)}
      </details>
    </div>}
    <p className="db-foot">Agents report their own progress. Claims reserve paths on this board only. Keep credentials and account details out of cards.</p>
  </div>;
}
