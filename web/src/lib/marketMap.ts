// Typed port of Sigil Market's model.mjs. All magnitudes remain in raw units.
import type { StockIdea } from './stockIdeas';
import type { PriceRow, Symbol as ETF } from './diversifiedStrategy';

// SavedScore includes market_cap even though the original TopIdea client omitted it.
export type Ranked = StockIdea & { final_score: number; market_cap?: number | null };
export type Filters = {
  query: string;
  sector: string;
  score: 'any' | 'top' | 'high' | 'low' | 'zero' | 'missing';
  gate: 'any' | 'met' | 'missed' | 'unknown';
  eligibility: 'any' | 'eligible' | 'excluded' | 'unknown';
  starred: boolean;
};
export const initialFilters: Filters = {
  query: '', sector: '', score: 'any', gate: 'any', eligibility: 'any', starred: false
};

// Called only after the shared savedIdeas guard has checked the run and scores.
export function marketRows(ideas: StockIdea[]): Ranked[] {
  const seen = new Set<string>();
  return ideas.filter((row): row is Ranked => {
    if (row.score_status !== undefined && row.score_status !== 'saved') return false;
    if (!Number.isFinite(row.final_score) || !row.ticker?.trim() || seen.has(row.ticker)) return false;
    seen.add(row.ticker);
    return true;
  });
}

export const sectorOf = (row: Ranked) => row.sector?.trim() || 'Unclassified';
export function savedCap(row: Ranked) {
  const cap = row.market_cap;
  return typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? cap : null;
}
export function reading(row: Ranked, program: string) {
  if (!program && row.gate_flags?.signal_evidence === false) return null;
  const value = program ? row.signal_scores?.[program] : row.final_score;
  return Number.isFinite(value) ? value : null;
}
export function screen(rows: Ranked[], filters: Filters, stars: string[]) {
  const q = filters.query.toLowerCase().trim();
  return rows.filter(row => {
    const gate = row.gate_flags?.confidence;
    const gateState = gate === true ? 'met' : gate === false ? 'missed' : 'unknown';
    const eligible = row.eligible === true ? 'eligible' : row.eligible === false ? 'excluded' : 'unknown';
    const score = reading(row, '');
    const pass = filters.score === 'any' || (filters.score === 'top' && row.rank <= 10)
      || (filters.score === 'missing' && score === null)
      || (score !== null && ((filters.score === 'high' && score >= .70)
      || (filters.score === 'low' && score < .45) || (filters.score === 'zero' && score === 0)));
    return (!q || (row.ticker + ' ' + sectorOf(row)).toLowerCase().includes(q))
      && (!filters.sector || sectorOf(row) === filters.sector)
      && (!filters.starred || stars.includes(row.ticker))
      && (filters.gate === 'any' || filters.gate === gateState)
      && (filters.eligibility === 'any' || filters.eligibility === eligible)
      && pass;
  });
}

export function sectorGroups(rows: Ranked[]) {
  const groups = new Map<string, Ranked[]>();
  for (const row of rows) {
    const sector = sectorOf(row);
    if (!groups.has(sector)) groups.set(sector, []);
    groups.get(sector)!.push(row);
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length);
}

const colors = ['#a83551', '#8d354e', '#693346', '#472f40', '#2b3646', '#1b4948', '#146155', '#0d725e', '#097d62'];
export function tone(value: number | null, signed = true) {
  if (value === null) return undefined;
  if (!signed) return colors[[.2,.3,.4,.45,.55,.62,.70,.80].filter(cut => value >= cut).length];
  const magnitude = Math.abs(value);
  const level = magnitude >= .7 ? 4 : magnitude >= .45 ? 3 : magnitude >= .22 ? 2 : magnitude >= .05 ? 1 : 0;
  return colors[4 + Math.sign(value) * level];
}

export type Geometry = { row: Ranked; x: number; y: number; width: number; height: number };
export function treemap(rows: Ranked[], width: number, height: number, equal: boolean) {
  const weight = (row: Ranked) => equal ? 1 : row.rank <= 5 ? 4 : row.rank <= 15 ? 2 : 1;
  const out: Geometry[] = [];
  // Partition on the longest axis, keeping original ranks and proportional areas.
  function split(items: Ranked[], x: number, y: number, w: number, h: number) {
    if (!items.length) return;
    if (items.length === 1) {
      out.push({ row: items[0], x, y, width: w, height: h });
      return;
    }
    const total = items.reduce((sum, row) => sum + weight(row), 0);
    let k = 1, sum = weight(items[0]);
    while (k < items.length - 1 && Math.abs(sum + weight(items[k]) - total / 2) < Math.abs(sum - total / 2)) {
      sum += weight(items[k++]);
    }
    const dx = w >= h ? w * sum / total : 0;
    const dy = w >= h ? 0 : h * sum / total;
    split(items.slice(0, k), x, y, dx || w, dy || h);
    split(items.slice(k), x + dx, y + dy, w - dx, h - dy);
  }
  split(rows, 0, 0, width, height);
  return out;
}

export const periods = ['1M', '3M', '6M', '1Y', '3Y', '5Y', 'All'] as const;
export type Period = typeof periods[number];
export type Metric = 'return' | 'price' | 'drawdown';
export function windowRows(rows: PriceRow[], period: Period) {
  if (period === 'All' || !rows.length) return rows;
  const date = new Date(rows[rows.length - 1].date + 'T00:00:00Z');
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - parseInt(period, 10) * (period.endsWith('Y') ? 12 : 1));
  const end = new Date(date);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, end.getUTCDate()));
  const start = date.toISOString().slice(0, 10);
  return rows.filter(row => row.date >= start);
}
export function series(rows: PriceRow[], key: ETF, mode: Metric) {
  let peak = 0;
  return rows.map(row => {
    peak = Math.max(peak, row[key]);
    return mode === 'price' ? row[key] : row[key] / (mode === 'drawdown' ? peak : rows[0][key]) - 1;
  });
}

export function csv(rows: (string | number | null)[][]) {
  return rows.map(row => row.map(cell => {
    if (cell === null) return '';
    if (typeof cell === 'number') return String(cell);
    const text = /^[\s\u0000-\u001f]*[=+@-]/.test(cell) ? "'" + cell : cell;
    return '"' + text.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
}
