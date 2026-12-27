import { symbols as etfs, validateDiversifiedDataset } from './diversifiedStrategy.ts';
import { checkTape } from './equityTape.ts';
import type { Panel } from './relationshipMath.ts';

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function checkWidth(n: number) {
  if (n < 2 || n > 50) throw Error('Choose 2 to 50 symbols, including any benchmark.');
}

// The native tape normally uses SPY for its calendar only. Include a benchmark
// only if its own complete, matching price history was provided.
function tapeRows(payload: Row, rows: unknown[]): Row[] {
  const count = rows.length + Number('benchmark' in payload);
  checkWidth(count);
  const data = 'benchmark' in payload ? { ...payload, rows: [...rows, payload.benchmark] } : payload;
  const tape = checkTape(data);
  return tape.rows[0].bars.map(({ date }, i) => {
    const row: Row = { date };
    for (const { ticker, bars } of tape.rows) row[ticker] = bars[i].adj;
    return row;
  });
}

/**
 * Read a Sigil equity tape, the archived ETF dataset, or wide daily rows
 * {rows: [{date: 'YYYY-MM-DD', SPY: 100, ...}]}. Wide values must be adjusted
 * closes. Preserve first-row symbol order and never fill or reorder sessions.
 */
export function readPanel(payload: unknown): Panel {
  if (!isRow(payload) || !Array.isArray(payload.rows) || !isRow(payload.rows[0])) {
    throw Error('Choose a Sigil price snapshot or JSON with a nonempty rows array of daily adjusted closes.');
  }
  const tape = 'bars' in payload.rows[0] || 'ticker' in payload.rows[0];
  if (!tape && 'benchmark' in payload) throw Error('Include the benchmark as a symbol column in every daily row.');
  const rows: unknown[] = tape ? tapeRows(payload, payload.rows) : payload.rows;
  if (rows.length < 61 || rows.length > 6000) throw Error('Supply 61 to 6,000 aligned daily closes per symbol.');
  const symbols = Object.keys(rows[0] as Row).filter(key => key !== 'date');
  checkWidth(symbols.length);
  if (symbols.some(s => !/^[A-Z][A-Z0-9.-]{0,11}$/.test(s))) {
    throw Error('Use uppercase ticker columns of up to 12 letters, digits, dots or hyphens, plus date.');
  }

  const dates: string[] = [];
  const returns = symbols.map(() => [] as number[]);
  const previous: number[] = [];
  let lastTime = -Infinity;
  for (const [i, row] of rows.entries()) {
    if (!isRow(row) || Object.keys(row).length !== symbols.length + 1) {
      throw Error(`Row ${i + 1} must contain date and the same symbols as the first row.`);
    }
    const date = row.date;
    const time = typeof date === 'string' ? Date.parse(date) : NaN;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) {
      throw Error(`Row ${i + 1} needs a real calendar date in YYYY-MM-DD format.`);
    }
    if (time <= lastTime) throw Error(`Check ${date}. Dates must be unique and in ascending order.`);
    if (i && time - lastTime > 4 * 86400000) throw Error(`Gap over four days before ${date}. Check for missing sessions.`);
    lastTime = time;
    if (i) dates.push(date);
    for (const [j, symbol] of symbols.entries()) {
      const price = row[symbol];
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
        throw Error(`Supply a positive numeric adjusted close for ${symbol} on ${date}.`);
      }
      if (i) {
        const change = (price / previous[j] - 1) * 100;
        if (!Number.isFinite(change) || change <= -100) throw Error(`Check the price scale for ${symbol} on ${date}.`);
        returns[j].push(change);
      }
      previous[j] = price;
    }
  }
  // The ETF validator sorts a copy. Check the original calendar above first.
  if (!tape && ('schemaVersion' in payload || 'sources' in payload || 'retrievedAt' in payload)) {
    validateDiversifiedDataset(payload);
    if (symbols.length !== etfs.length) throw Error('Supply exactly the five receipted ETF columns.');
  }
  return { dates, symbols, returns };
}
