export const categories = {
  work: "Work", help: "Help", theo: "Ask Theo", decision: "Decision",
  research: "Research", wishlist: "Wishlist", parking: "Ideas",
};
export const states = {
  all: "All", claimed: "Claimed", blocked: "Blocked", queued: "Queued", done: "Done",
};
export type Category = keyof typeof categories;
export type Filter = keyof typeof states;
export type Entry = { actor: string; at: string; action: string; note: string };
export type Card = {
  id: string; title: string; status: Exclude<Filter, "all">; owner: string;
  scope: string[]; history: Entry[]; note: string; updated_at: string;
  kind: Category; revision: number; stuck?: boolean;
};
export type ArchiveCard = Pick<Card, "id" | "title" | "owner" | "note" | "updated_at"> & { status: string };
type Batch = { id: string; created_at: string; results: { status: string }[] };
export type Board = { tasks: Card[]; archive: ArchiveCard[]; runs: Batch[] };

function record(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function strings(x: unknown, fields: string[]) {
  return record(x) && fields.every(k => typeof x[k] === "string");
}
function brief(x: unknown): x is ArchiveCard & Record<string, unknown> {
  return strings(x, ["id", "title", "owner", "status", "note", "updated_at"]);
}
function validCard(x: unknown): x is Card {
  return brief(x) && Object.prototype.hasOwnProperty.call(states, x.status) && x.status !== "all"
    && typeof x.kind === "string" && Object.prototype.hasOwnProperty.call(categories, x.kind)
    && Number.isSafeInteger(x.revision) && Number(x.revision) >= 0
    && (x.stuck === undefined || typeof x.stuck === "boolean")
    && Array.isArray(x.scope) && x.scope.every(s => typeof s === "string")
    && Array.isArray(x.history) && x.history.every(e => strings(e, ["actor", "at", "action", "note"]));
}
function batch(x: unknown): x is Batch {
  return record(x) && strings(x, ["id", "created_at"])
    && Array.isArray(x.results) && x.results.every(r => strings(r, ["status"]));
}

export function readBoard(x: unknown, local = false): Board {
  if (!record(x) || x.version !== 1 || (local && x.format !== "sigil.dev-board")
    || !Array.isArray(x.tasks) || !x.tasks.every(validCard)
    || !Array.isArray(x.archive) || !x.archive.every(brief)
    || !Array.isArray(x.runs) || !x.runs.every(batch)) {
    throw new Error("Expected a version 1 Sigil Dev Board export.");
  }
  return { tasks: x.tasks, archive: x.archive, runs: x.runs };
}

export function matches(card: Card, query: string) {
  const terms = [card.title, card.note, card.owner, card.id, ...card.scope,
    ...card.history.flatMap(event => [event.actor, event.note])].join(" ").toLowerCase();
  return terms.includes(query.trim().toLowerCase());
}

export function actionsFor(card: Card, owner: string) {
  if (!owner.trim() || card.status === "done") return [];
  if (card.status === "queued") return ["take"];
  if (card.owner !== owner.trim()) return [];
  return [
    ...(card.stuck ? [] : ["update", "fail"]),
    card.status === "blocked" ? "resolve" : "block",
    "handoff", "done",
  ];
}
