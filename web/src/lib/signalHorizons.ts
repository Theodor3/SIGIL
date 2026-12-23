export type HorizonUnit = "minute" | "session" | "calendar_day";
export type SignalScope = { mode: "legacy" | "research"; unit: HorizonUnit | null; count: number | null; tickers: string[] | null };
export type ScopedSignal = { name: string; scope?: SignalScope };
export type HorizonStatus = "no_run" | "legacy_unavailable" | "invalid_snapshot" | "serialization_unavailable" | "unscoped" | "saved";
export type HorizonRow = {
  rank: number; ticker: string; final_score: number; confidence: number; signal_scores: Record<string, number>;
  /** Scoped rows are research output: never eligible, always flagged research_only. */
  eligible: false; gate_flags: Record<string, boolean>; sector: string | null; market_cap: number | null;
};
export type SignalRecord = { name: string; ticker: string; available_at: string; expires_at: string };
export type HorizonGroup = { unit: HorizonUnit; count: number; rows: HorizonRow[]; signals: SignalRecord[] };
export type HorizonSnapshot = {
  run_id: string | null; decision_at: string | null; score_status: HorizonStatus;
  groups: HorizonGroup[]; rejected: Record<string, number>;
};

export const horizonUnits: readonly HorizonUnit[] = ["minute", "session", "calendar_day"];
const statuses: readonly HorizonStatus[] = ["no_run", "legacy_unavailable", "invalid_snapshot", "serialization_unavailable", "unscoped", "saved"];
const unitNames: Record<HorizonUnit, readonly [string, string]> = {
  minute: ["minute", "minutes"], session: ["trading session", "trading sessions"], calendar_day: ["calendar day", "calendar days"],
};

export const unitHeading = (unit: HorizonUnit) => unitNames[unit][1].replace(/^./, letter => letter.toUpperCase());
export const horizonLabel = (unit: HorizonUnit, count: number) => `${count} ${unitNames[unit][count === 1 ? 0 : 1]}`;
/** Units never convert: 1 session, 1 calendar day and 1,440 minutes are three horizons. */
export const horizonKey = (group: { unit: HorizonUnit; count: number }) => `${group.unit}:${group.count}`;
export const symbolKey = (ticker: string) => ticker.trim().toUpperCase();

// ---- Response validation -------------------------------------------------

export type HorizonErrorKind = "unsupported" | "auth" | "malformed" | "unavailable";
export class HorizonError extends Error {
  readonly kind: HorizonErrorKind;
  constructor(kind: HorizonErrorKind, message: string) {
    super(message);
    this.name = "HorizonError";
    this.kind = kind;
  }
}

function check(condition: boolean, path: string): asserts condition {
  if (!condition) throw new HorizonError("malformed", `Unexpected value at ${path}.`);
}
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isPositiveInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const isUnit = (value: unknown): value is HorizonUnit => horizonUnits.includes(value as HorizonUnit);

const instantPattern = /^(\d{4}-\d\d-\d\d)T((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,6}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

/** ISO timestamp with an explicit zone. A zoneless time would have to be guessed. */
export function isInstant(value: unknown): value is string {
  const match = typeof value === "string" ? instantPattern.exec(value) : null;
  if (!match) return false;
  const day = Date.parse(match[1]);
  return Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === match[1];
}

/** Exact microseconds since the epoch. Date alone drops everything below a millisecond. */
export function instantMicros(value: string): bigint {
  const match = instantPattern.exec(value);
  if (!match) throw new RangeError(`Not a zoned timestamp: ${value}`);
  const [, day, time, fraction = "", zone] = match;
  return BigInt(Date.parse(`${day}T${time}${zone}`)) * 1000n + BigInt(fraction.padEnd(6, "0"));
}

function parseRow(value: unknown, path: string): HorizonRow {
  check(isRecord(value), path);
  const { rank, ticker, final_score, confidence, signal_scores, eligible, gate_flags, sector, market_cap } = value;
  check(isPositiveInteger(rank), `${path}.rank`);
  check(isText(ticker), `${path}.ticker`);
  check(isNumber(final_score), `${path}.final_score`);
  check(isNumber(confidence) && confidence >= 0 && confidence <= 1, `${path}.confidence`);
  check(isRecord(signal_scores) && Object.keys(signal_scores).length > 0 && Object.values(signal_scores).every(isNumber), `${path}.signal_scores`);
  check(eligible === false, `${path}.eligible`);
  check(isRecord(gate_flags) && Object.values(gate_flags).every(flag => typeof flag === "boolean"), `${path}.gate_flags`);
  check(gate_flags.research_only === true, `${path}.gate_flags.research_only`);
  check(gate_flags.signal_evidence === true, `${path}.gate_flags.signal_evidence`);
  check(sector === null || typeof sector === "string", `${path}.sector`);
  check(market_cap === null || (isNumber(market_cap) && market_cap >= 0), `${path}.market_cap`);
  return {
    rank, ticker, final_score, confidence, eligible, sector, market_cap,
    signal_scores: signal_scores as Record<string, number>, gate_flags: gate_flags as Record<string, boolean>,
  };
}

function parseRecord(value: unknown, path: string, decision: bigint): SignalRecord {
  check(isRecord(value), path);
  const { name, ticker, available_at, expires_at } = value;
  check(isText(name), `${path}.name`);
  check(isText(ticker), `${path}.ticker`);
  // Active at decision time: available_at <= decision_at < expires_at.
  check(isInstant(available_at) && instantMicros(available_at) <= decision, `${path}.available_at`);
  check(isInstant(expires_at) && decision < instantMicros(expires_at), `${path}.expires_at`);
  return { name, ticker, available_at, expires_at };
}

function parseGroup(value: unknown, path: string, decision: bigint): HorizonGroup {
  check(isRecord(value), path);
  const { unit, count, rows, signals } = value;
  check(isUnit(unit), `${path}.unit`);
  check(isPositiveInteger(count), `${path}.count`);
  check(Array.isArray(rows) && rows.length > 0, `${path}.rows`);
  check(Array.isArray(signals), `${path}.signals`);
  const parsed = rows.map((row, i) => parseRow(row, `${path}.rows[${i}]`));
  check(new Set(parsed.map(row => symbolKey(row.ticker))).size === parsed.length, `${path}.rows (repeated ticker)`);
  parsed.forEach((row, i) => {
    check(row.rank === i + 1, `${path}.rows[${i}].rank`);
    check(i === 0 || row.final_score <= parsed[i - 1].final_score, `${path}.rows[${i}].final_score (rank disagrees with score)`);
  });
  // Exactly one clock per scored (rule, ticker) pair: none missing, repeated or orphaned.
  const clockKey = (name: string, ticker: string) => JSON.stringify([name, ticker]);
  const missing = new Set(parsed.flatMap(row => Object.keys(row.signal_scores).map(name => clockKey(name, row.ticker))));
  const records = signals.map((record, i) => {
    const clock = parseRecord(record, `${path}.signals[${i}]`, decision);
    check(missing.delete(clockKey(clock.name, clock.ticker)), `${path}.signals[${i}] (repeated or orphan clock)`);
    return clock;
  });
  check(missing.size === 0, `${path}.signals (missing clock)`);
  return { unit, count, rows: parsed, signals: records };
}

/** All or nothing: one bad field rejects the response instead of showing a partial ranking. */
export function parseHorizons(value: unknown): HorizonSnapshot {
  check(isRecord(value), "response");
  const { run_id, decision_at, score_status, groups, rejected } = value;
  check(statuses.includes(score_status as HorizonStatus), "score_status");
  const saved = score_status === "saved";
  check(isText(run_id) || (run_id === null && !saved), "run_id");
  check(isInstant(decision_at) || (decision_at === null && !saved), "decision_at");
  check(Array.isArray(groups) && (saved || groups.length === 0), "groups");
  check(isRecord(rejected) && Object.values(rejected).every(count => Number.isSafeInteger(count) && (count as number) >= 0), "rejected");
  const decision = decision_at === null ? 0n : instantMicros(decision_at); // groups are empty when null
  const parsed = groups.map((group, i) => parseGroup(group, `groups[${i}]`, decision));
  check(new Set(parsed.map(horizonKey)).size === parsed.length, "groups (repeated horizon)");
  parsed.sort((a, b) => horizonUnits.indexOf(a.unit) - horizonUnits.indexOf(b.unit) || a.count - b.count);
  return { run_id, decision_at, score_status: score_status as HorizonStatus, groups: parsed, rejected: rejected as Record<string, number> };
}

export async function fetchHorizons(signal?: AbortSignal, fetcher: typeof fetch = fetch, runId?: string): Promise<HorizonSnapshot> {
  let response: Response;
  try {
    response = await fetcher("/api/research/horizons" + (runId ? "?run_id=" + encodeURIComponent(runId) : ""), { signal, cache: "no-store", mode: "same-origin", headers: { Accept: "application/json" } });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new HorizonError("unavailable", "The server could not be reached.");
  }
  if (response.status === 401 || response.status === 403) throw new HorizonError("auth", `HTTP ${response.status}`);
  // Older servers answer with 404/405/501, or serve the app's HTML page for unknown paths.
  if ([404, 405, 501].includes(response.status)) throw new HorizonError("unsupported", `HTTP ${response.status}`);
  if (!response.ok) throw new HorizonError("unavailable", `The server answered with HTTP ${response.status}.`);
  if (/text\/html/i.test(response.headers.get("content-type") ?? "")) throw new HorizonError("unsupported", "HTML response");
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new HorizonError("malformed", "The response was not readable JSON.");
  }
  const snapshot = parseHorizons(body);
  if (runId && snapshot.run_id !== runId) throw new HorizonError("malformed", "The response belongs to a different dashboard run.");
  return snapshot;
}

// ---- Declared rule scopes ------------------------------------------------

export type RuleScope =
  | { kind: "legacy" }
  | { kind: "research"; unit: HorizonUnit; count: number; tickers: string[] | null }
  | { kind: "incomplete" }
  | { kind: "unreported" };

/** Props come from an unvalidated dashboard response, so every field is checked here. */
export function ruleScope(signal: ScopedSignal): RuleScope {
  const scope: unknown = signal.scope;
  if (!isRecord(scope)) return { kind: "unreported" };
  if (scope.mode === "legacy") return { kind: "legacy" };
  if (scope.mode !== "research") return { kind: "unreported" };
  const { unit, count, tickers } = scope;
  if (!isUnit(unit) || !isPositiveInteger(count)
    || !(tickers === null || (Array.isArray(tickers) && tickers.every(isText)))) return { kind: "incomplete" };
  return { kind: "research", unit, count, tickers };
}

export type RuleOverview = {
  legacy: string[]; incomplete: string[]; unreported: string[];
  declared: { unit: HorizonUnit; count: number; names: string[] }[];
};
export function ruleOverview(signals: readonly ScopedSignal[]): RuleOverview {
  const overview: RuleOverview = { legacy: [], incomplete: [], unreported: [], declared: [] };
  for (const signal of signals) {
    const scope = ruleScope(signal);
    if (scope.kind !== "research") { overview[scope.kind].push(signal.name); continue; }
    const match = overview.declared.find(item => horizonKey(item) === horizonKey(scope));
    if (match) match.names.push(signal.name);
    else overview.declared.push({ unit: scope.unit, count: scope.count, names: [signal.name] });
  }
  overview.declared.sort((a, b) => horizonUnits.indexOf(a.unit) - horizonUnits.indexOf(b.unit) || a.count - b.count);
  return overview;
}

// ---- One horizon ---------------------------------------------------------

const coversTicker = (scope: { tickers: string[] | null }, ticker: string) =>
  scope.tickers === null || scope.tickers.some(item => symbolKey(item) === symbolKey(ticker));
const scopesByName = (signals: readonly ScopedSignal[]) => new Map(signals.map(signal => [signal.name, ruleScope(signal)]));

export const recordFor = (group: HorizonGroup, name: string, ticker: string) =>
  group.signals.find(record => record.name === name && record.ticker === ticker);

/** Contradictions with a rule's current declaration. Unknown scopes are not treated as conflicts. */
function conflicts(row: HorizonRow, group: HorizonGroup, scopes: Map<string, RuleScope>): string[] {
  return Object.keys(row.signal_scores).flatMap(name => {
    const scope = scopes.get(name);
    // An individual output may declare its own horizon under a legacy default.
    if (scope?.kind !== "research") return [];
    if (horizonKey(scope) !== horizonKey(group)) return [`${name} now declares ${horizonLabel(scope.unit, scope.count)}, not ${horizonLabel(group.unit, group.count)}.`];
    return coversTicker(scope, row.ticker) ? [] : [`${name} does not cover ${row.ticker} in its current ticker list.`];
  });
}

export type HorizonView = { ranked: HorizonRow[]; withheld: { row: HorizonRow; reasons: string[] }[] };
/** Saved ranks are never renumbered, so a withheld row leaves a visible gap. */
export function horizonView(group: HorizonGroup, signals: readonly ScopedSignal[]): HorizonView {
  const scopes = scopesByName(signals);
  const view: HorizonView = { ranked: [], withheld: [] };
  for (const row of group.rows) {
    const reasons = conflicts(row, group, scopes);
    if (reasons.length) view.withheld.push({ row, reasons });
    else view.ranked.push(row);
  }
  return view;
}

export function matchesSymbol(ticker: string, query: string): boolean {
  return symbolKey(ticker).includes(symbolKey(query));
}

export function failedGates(row: HorizonRow): string[] {
  return Object.entries(row.gate_flags).filter(([, met]) => !met).map(([name]) => name.replace(/_/g, " "));
}

export type RuleCoverage = {
  name: string; standing: string; tickers: string; recordTickers: number; scoredRows: number;
};
export function ruleCoverage(group: HorizonGroup, signals: readonly ScopedSignal[]): RuleCoverage[] {
  const scopes = scopesByName(signals);
  const declaredHere = [...scopes].filter(([, scope]) => scope.kind === "research" && horizonKey(scope) === horizonKey(group)).map(([name]) => name);
  const names = new Set([...declaredHere, ...group.signals.map(record => record.name), ...group.rows.flatMap(row => Object.keys(row.signal_scores))]);
  return [...names].sort((a, b) => a.localeCompare(b)).map(name => {
    const scope = scopes.get(name);
    let standing = signals.length ? "Not in the current rule list" : "Rule list unavailable";
    let tickers = "Unknown";
    if (scope?.kind === "legacy") standing = "Horizon specified on the saved output";
    else if (scope?.kind === "incomplete") standing = "Declared scope is incomplete";
    else if (scope?.kind === "unreported") standing = "Scope not reported";
    else if (scope?.kind === "research") {
      standing = horizonKey(scope) === horizonKey(group) ? "Declared for this horizon" : `Now declares ${horizonLabel(scope.unit, scope.count)}`;
      tickers = scope.tickers === null ? "No ticker limit" : scope.tickers.join(", ") || "Empty list, covers none";
    }
    return {
      name, standing, tickers,
      recordTickers: new Set(group.signals.filter(record => record.name === name).map(record => symbolKey(record.ticker))).size,
      scoredRows: group.rows.filter(row => Object.prototype.hasOwnProperty.call(row.signal_scores, name)).length,
    };
  });
}

/** A clock is over from `expires_at` itself. `now` is in milliseconds. */
export const isExpired = (record: SignalRecord, now: number) => instantMicros(record.expires_at) <= BigInt(now) * 1000n;
export const allExpired = (group: HorizonGroup, now: number) => group.signals.every(record => isExpired(record, now));

/** Shows the recorded digits and zone unchanged. */
export function formatInstant(value: string): string {
  const match = instantPattern.exec(value);
  if (!match) return value;
  const [, day, time, fraction = "", zone] = match;
  const offset = /^(?:Z|[+-]00:00)$/.test(zone) ? "UTC" : `UTC${zone}`;
  return `${day} ${time}${/[1-9]/.test(fraction) ? `.${fraction}` : ""} ${offset}`;
}
