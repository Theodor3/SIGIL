import { compareRanking, type RankPair, type RankRules } from "../../lib/rankingStudy.ts";
import { parseRankings, type RankingPage } from "../../lib/savedRankings.ts";
import type { Tape } from "../../lib/equityTape.ts";

type Window = {
  id: string; entry: string; exit: string; pairs: RankPair[];
  picksBp: number; peersBp: number; gapBp: number;
};
type Exclusion = { id: string; reason: string };
const average = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
// Do not call a floating-point residue at the break-even point a win.
const clean = (bp: number) => Math.abs(bp) < 1e-8 ? 0 : bp;

// Date.parse normalizes UTC offsets but discards digits after milliseconds.
// Keep the remaining decimal digits exact, including equivalent trailing zeros.
function compareDecisions(a: string | null, b: string | null) {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const millis = Date.parse(a) - Date.parse(b);
  if (millis) return millis;
  const left = a.match(/\.(\d+)/)?.[1].slice(3) ?? "";
  const right = b.match(/\.(\d+)/)?.[1].slice(3) ?? "";
  const width = Math.max(left.length, right.length);
  const x = left.padEnd(width, "0"), y = right.padEnd(width, "0");
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Page and tape have passed the same validators used by the Rankings study.
 * All displayed statistics weight windows equally, not tickers or trading days. */
export function rankReplay(page: RankingPage, tape: Tape, rules: RankRules, extraBp: number) {
  if (![1, 3, 5].includes(rules.top) || ![1, 5, 20].includes(rules.horizon)
      || ![0, 10, 25].includes(rules.costBps) || !Number.isInteger(extraBp) || extraBp < 0 || extraBp > 100)
    throw Error("Choose valid replay assumptions.");
  const runs = [...page.runs].sort((a, b) =>
    compareDecisions(a.decision_at, b.decision_at) ||
    (a.run_id < b.run_id ? -1 : a.run_id > b.run_id ? 1 : 0));
  const windows: Window[] = [], skipped: Exclusion[] = [];
  let overlaps = 0, lastExit = "";
  for (const run of runs) {
    const id = run.run_id;
    const comparison = compareRanking(run, tape, rules);
    if (!comparison.measured) {
      skipped.push({ id, reason: comparison.reason });
      continue;
    }
    if (comparison.entry < lastExit) {
      skipped.push({ id, reason: "Overlaps an earlier window ending " + lastExit });
      overlaps++;
      continue;
    }
    const { entry, exit, pairs, picks, peers, gap } = comparison;
    const picksBp = clean(picks * 10000 - extraBp);
    const peersBp = clean(peers * 10000);
    const gapBp = clean(gap * 10000 - extraBp);
    if (![picksBp, peersBp, gapBp].every(x => Math.abs(x) < Number.MAX_SAFE_INTEGER)) {
      skipped.push({ id, reason: "Price ratio exceeds numeric range" });
      continue;
    }
    windows.push({ id, entry, exit, pairs, picksBp, peersBp, gapBp });
    lastExit = exit;
  }
  const n = windows.length;
  const gaps = windows.map(w => w.gapBp);
  const omit = n > 1 ? gaps.map((_, i) => clean(average(gaps.filter((_, j) => j !== i)))) : [];
  const stats = n ? {
    picksBp: clean(average(windows.map(w => w.picksBp))),
    peersBp: clean(average(windows.map(w => w.peersBp))),
    gapBp: clean(average(gaps)),
    breakEvenBp: clean(average(gaps) + extraBp),
    wins: gaps.filter(x => x > 0).length,
    leaveOneOut: omit.length ? { low: Math.min(...omit), high: Math.max(...omit) } : null,
  } : null;
  return { windows, skipped, overlaps, stats };
}

// This illustrative in-memory exercise has no external source or receipt.
// It never replaces an uploaded file, enters a saved run or gets exported.
export function syntheticRanks(): { page: RankingPage; tape: Tape } {
  const dates: string[] = [];
  for (let ms = Date.UTC(2025, 0, 2); dates.length < 253; ms += 86400000) {
    const d = new Date(ms);
    if (d.getUTCDay() % 6 !== 0) dates.push(d.toISOString().slice(0, 10));
  }
  const names = Array.from({length: 8}, (_, i) => ({
    ticker: "DEMO" + (i + 1), sector: i % 2 ? "Sample A" : "Sample B",
  }));
  const tape: Tape = {
    asOf: dates[252], generatedUtc: "", omitted: [],
    rows: names.map((name, i) => ({
      ...name, sourceUrl: "", sha256: "", receivedUtc: "",
      bars: dates.map((date, j) => {
        const price = 100 + 2 * Math.sin(.065 * j + i) + .7 * Math.cos(.18 * j - i) + .01 * j;
        return { date, close: price, adj: price, volume: 1000 };
      }),
    })),
  };
  const runs = [2, 3, 20, 47, 85, 98, 135, 137, 159, 201, 223, 251].map((i, j) => ({
    run_id: "Demo " + (j + 1), decision_at: dates[i] + "T22:00:00Z",
    score_status: "saved", universe_size: names.length, row_count: names.length,
    rows: names.map((_, r) => ({
      ...names[(r + j) % names.length], rank: r + 1, final_score: .9 - r / 10,
      eligible: true, confidence: .7, gate_flags: {}, signal_scores: {}, market_cap: null,
    })),
  }));
  return { page: parseRankings({ runs, next_offset: null }), tape };
}
