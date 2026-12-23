import type { Tape } from "./equityTape";
import type { SavedRun } from "./savedRankings";
import { scoreStatusLabel, type ScoreStatus } from "./savedScores.ts";

export type RankRules = { top: 1 | 3 | 5; horizon: 1 | 5 | 20; costBps: 0 | 10 | 25 };
export type RankPair = {
  ticker: string;
  rank: number;
  sector: string;
  peers: string[];
  pickNet: number;
  peerNet: number;
};
export type RankResult =
  | { measured: false; reason: string }
  | {
      measured: true;
      entry: string;
      exit: string;
      pairs: RankPair[];
      picks: number;
      peers: number;
      gap: number;
    };

const ny = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

export function decisionDay(stamp: string | null) {
  if (!stamp || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(stamp)
      || !Number.isFinite(Date.parse(stamp))
      || new Date(stamp.slice(0, 10)).toISOString().slice(0, 10) !== stamp.slice(0, 10)) return null;
  const parts = Object.fromEntries(ny.formatToParts(new Date(stamp)).map(p => [p.type, p.value]));
  return [parts.year, parts.month, parts.day].join("-");
}

const skip = (reason: string): RankResult => ({ measured: false, reason });
const mean = (values: number[]) => values.reduce((sum, x) => sum + x, 0) / values.length;

// Inputs must pass parseRankings and checkTape at the file/API boundaries.
// Construct the whole comparison from saved ranks BEFORE looking up any prices.
export function compareRanking(run: SavedRun, tape: Tape | null, rules: RankRules): RankResult {
  if (run.score_status !== "saved") return skip(scoreStatusLabel(run.score_status as ScoreStatus));
  const decision = decisionDay(run.decision_at);
  if (!decision) return skip("Missing or invalid decision time");
  if (run.rows.length !== run.row_count) return skip("Incomplete ranking");
  const eligible = run.rows.filter(row => row.eligible);
  if (eligible.length < rules.top) return skip("Only " + eligible.length + " eligible");
  const sector = (s: string) => s.trim().toLowerCase();
  if (eligible.some(r => /^(unknown|n\/?a|unclassified|other|none|null|[-–—]|)$/.test(sector(r.sector))))
    return skip("Missing sector on an eligible stock");

  const picks = eligible.slice(0, rules.top);
  const rest = eligible.slice(rules.top);
  const groups = picks.map(pick => ({
    pick, peers: rest.filter(row => sector(row.sector) === sector(pick.sector)).map(row => row.ticker),
  }));
  const unmatched = groups.filter(g => !g.peers.length);
  if (unmatched.length) return skip("No eligible peer for " + unmatched.map(g => g.pick.ticker).join(", "));
  if (!tape) return skip("Load adjusted prices");
  const calendar = tape.rows[0].bars;
  if (decision < calendar[0].date) return skip("Decision predates this price file");
  const start = calendar.findIndex(bar => bar.date > decision);
  const end = start + rules.horizon;
  if (start < 0 || end >= calendar.length) return skip("Needs later prices");

  const bars = new Map(tape.rows.map(row => [row.ticker, row.bars]));
  const required = new Set(groups.flatMap(g => [g.pick.ticker, ...g.peers]));
  const missing = [...required].filter(ticker => !bars.has(ticker));
  if (missing.length) {
    const names = missing.slice(0, 4).join(", ") + (missing.length > 4 ? " +" + (missing.length - 4) : "");
    return skip("Missing prices for " + names);
  }
  const net = (ticker: string) => {
    const prices = bars.get(ticker)!;
    return prices[end].adj / prices[start].adj - 1 - rules.costBps / 10000;
  };
  const pairs = groups.map(({ pick, peers }) => ({
    ticker: pick.ticker, rank: pick.rank, sector: pick.sector, peers,
    pickNet: net(pick.ticker), peerNet: mean(peers.map(net)),
  }));
  const picksNet = mean(pairs.map(p => p.pickNet));
  const peersNet = mean(pairs.map(p => p.peerNet));
  const gap = picksNet - peersNet;
  if (![picksNet, peersNet, gap].every(v => Number.isFinite(v * 100))) return skip("Invalid price ratio");
  return { measured: true, entry: calendar[start].date, exit: calendar[end].date, pairs, picks: picksNet, peers: peersNet, gap };
}
