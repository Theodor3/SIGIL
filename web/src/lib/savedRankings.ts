import type { StockIdea } from './stockIdeas';

export type SavedScore = StockIdea & {
  final_score: number;
  confidence: number;
  sector: string;
  market_cap: number | null;
  eligible: boolean;
  gate_flags: Record<string, boolean>;
};
export interface SavedRun {
  run_id: string;
  decision_at: string | null;
  score_status: 'saved' | 'legacy_unavailable' | 'invalid_snapshot' | 'serialization_unavailable';
  universe_size: number | null;
  row_count: number;
  rows: SavedScore[];
}
export interface RankingPage {
  runs: SavedRun[];
  next_offset: number | null;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function decisionTime(value: unknown) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return false;
  const date = value.slice(0, 10);
  return new Date(date).toISOString().slice(0, 10) === date;
}

// The offline importer and GET reader enforce the same ordering and identity
// checks. A syntactically valid file alone cannot certify its origin.
export function parseRankings(value: unknown): RankingPage {
  const page = value as RankingPage;
  if (!page || !Array.isArray(page.runs) || page.runs.length > 20 ||
      !(page.next_offset === null || (Number.isSafeInteger(page.next_offset) && page.next_offset > 0))) {
    throw Error('Expected a page of up to 20 saved runs.');
  }
  const ids = new Set<string>();
  for (const run of page.runs) {
    if (!run || typeof run.run_id !== 'string' || !run.run_id.trim() || ids.has(run.run_id) ||
        !Array.isArray(run.rows) || run.row_count !== run.rows.length ||
        !(run.universe_size === null || (Number.isSafeInteger(run.universe_size) && run.universe_size >= 0))) {
      throw Error('Missing, duplicate or incomplete saved run.');
    }
    ids.add(run.run_id);
    if (run.score_status !== 'saved') {
      if (!['legacy_unavailable', 'invalid_snapshot', 'serialization_unavailable'].includes(run.score_status)
          || run.decision_at !== null || run.rows.length) throw Error('Invalid missing-snapshot state.');
      continue;
    }
    if (!decisionTime(run.decision_at)) throw Error('Missing or invalid decision timestamp.');
    const symbols = new Set<string>();
    let last = Infinity;
    for (const [i, row] of run.rows.entries()) {
      const symbol = typeof row?.ticker === 'string' ? row.ticker.trim().toUpperCase() : '';
      if (!symbol || symbols.has(symbol) || row.rank !== i + 1 ||
          !Number.isFinite(row.final_score) || row.final_score > last ||
          !Number.isFinite(row.confidence) || row.confidence < 0 || row.confidence > 1 ||
          typeof row.eligible !== 'boolean' || typeof row.sector !== 'string' ||
          (row.market_cap !== null && !Number.isFinite(row.market_cap)) ||
          !record(row.signal_scores) || !Object.values(row.signal_scores).every(Number.isFinite) ||
          !record(row.gate_flags) || !Object.values(row.gate_flags).every(flag => typeof flag === 'boolean') ||
          (row.score_status !== undefined && row.score_status !== 'saved')) {
        throw Error('Invalid score fields, duplicate ticker or broken rank order.');
      }
      symbols.add(symbol);
      last = row.final_score;
    }
  }
  return page;
}

export async function fetchRankings(limit = 5, offset = 0, signal?: AbortSignal, runId?: string): Promise<RankingPage> {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (runId !== undefined) query.set('run_id', runId);
  const response = await fetch('/api/research/rankings?' + query, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('Rankings unavailable (HTTP ' + response.status + ').');
  const page = parseRankings(await response.json());
  if (page.runs.length > limit || (page.next_offset !== null && page.next_offset !== offset + limit)) {
    throw Error('Unexpected ranking page.');
  }
  if (runId !== undefined && (page.runs.length !== 1 || page.runs[0].run_id !== runId)) {
    throw Error('Dashboard run is unavailable.');
  }
  return page;
}

export function matchesSummary(run: SavedRun, summary: StockIdea[], universe?: number) {
  return run.score_status === 'saved' && run.rows.length > 0 &&
    (universe == null || run.universe_size === universe) &&
    summary.every(({ ticker, rank, final_score }, i) => {
      const full = run.rows[i];
      return full && ticker === full.ticker && rank === full.rank && final_score === full.final_score;
    });
}
