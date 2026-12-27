import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPanel } from '../src/lib/relationshipData.ts';

function daily(n = 61) {
  const rows = [];
  for (let t = Date.parse('2024-01-02'); rows.length < n; t += 86400000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) rows.push({ date: d.toISOString().slice(0, 10), SPY: 100, CORN: 40 });
  }
  return { rows };
}

function syntheticTape() {
  const { rows } = daily(253);
  const symbol = ticker => ({
    ticker, sector: 'Test', receivedUtc: '2025-01-01T00:00:00Z', sha256: 'a'.repeat(64),
    sourceUrl: 'https://query1.finance.yahoo.com/v8/finance/chart/' + ticker + '?fixture',
    bars: rows.map(({ date }, i) => ({ date, close: 80, adj: i ? 100 : 80, volume: 100 })),
  });
  return {
    asOf: rows.at(-1).date, generatedUtc: '2025-01-01T01:00:00Z', omitted: [],
    rows: Array.from({ length: 36 }, (_, i) => symbol('X' + i)), benchmark: symbol('SPY'),
  };
}

test('bundled ETF panel preserves all symbols, price receipts and return end dates', () => {
  const source = new URL('../public/research/diversified-history.json', import.meta.url);
  const data = JSON.parse(readFileSync(source, 'utf8'));
  const panel = readPanel(data);
  assert.deepEqual(panel.symbols, ['SPY', 'EFA', 'IEF', 'GLD', 'BIL']);
  assert.deepEqual(panel.dates, data.rows.slice(1).map(row => row.date));
  assert.ok(panel.returns.every(series => series.length === panel.dates.length && series.every(Number.isFinite)));
  assert.equal(panel.returns[0][0], 100 * (data.rows[1].SPY / data.rows[0].SPY - 1));
  data.sources[0].sha256 = '';
  assert.throws(() => readPanel(data), /SHA256/);
});

test('native 36-stock tape uses adjusted prices, only includes a supplied benchmark', () => {
  const data = syntheticTape();
  const { symbols, dates, returns } = readPanel(data);
  assert.equal(symbols.length, 37);
  assert.equal(symbols.at(-1), 'SPY');
  assert.equal(dates.length, 252);
  assert.deepEqual(returns[0].slice(0, 2), [25, 0]);
  assert.equal(returns.at(-1)[0], 25);
  data.benchmark.bars[10].date = data.benchmark.bars[9].date;
  assert.throws(() => readPanel(data), /align/);
  delete data.benchmark;
  assert.equal(readPanel(data).symbols.length, 36);
  data.rows[1].ticker = data.rows[0].ticker;
  assert.throws(() => readPanel(data), /Symbol/);
});

test('wide input matches symbols by name and returns percentage points without rounding', () => {
  const data = daily();
  data.provenance = { synthetic: true };
  data.rows[1] = { CORN: 30, SPY: 125, date: data.rows[1].date };
  const before = structuredClone(data);
  const { dates, symbols, returns } = readPanel(data);
  assert.equal(dates.length, 60);
  assert.deepEqual(symbols, ['SPY', 'CORN']);
  assert.deepEqual(returns.map(r => r[0]), [25, -25]);
  assert.equal(returns[1][1], 100 * (40 / 30 - 1));
  assert.deepEqual(data, before);
});

test('missing, extra, renamed and invalid prices never become zero returns', () => {
  for (const price of [0, -5, '42', null, undefined, NaN, Infinity]) {
    const data = daily();
    data.rows[4].CORN = price;
    assert.throws(() => readPanel(data), /CORN/);
  }
  const data = daily();
  data.rows[10].DBA = 25;
  assert.throws(() => readPanel(data), /same symbols/);
  delete data.rows[10].CORN;
  assert.throws(() => readPanel(data), /CORN/);
  delete data.rows[10].DBA;
  assert.throws(() => readPanel(data), /same symbols/);
  data.rows[10].CORN = Number.MIN_VALUE;
  assert.throws(() => readPanel(data), /scale/);
});

test('rejects impossible dates, timestamps, repeats, inversions and long gaps', () => {
  const data = daily();
  for (const bad of ['2024-02-30', '2024-01-08T16:00Z', null]) {
    data.rows[4].date = bad;
    assert.throws(() => readPanel(data), /YYYY-MM-DD/);
  }
  for (const index of [2, 3]) {
    data.rows[4].date = data.rows[index].date;
    assert.throws(() => readPanel(data), /ascending/);
  }
  data.rows[4].date = '2024-02-10';
  assert.throws(() => readPanel(data), /missing sessions/);
});

test('bounded imports require at least two safe symbol names', () => {
  for (const bad of [null, [], { rows: [] }, { rows: [null] }]) assert.throws(() => readPanel(bad), /rows/);
  for (const n of [60, 6001]) assert.throws(() => readPanel(daily(n)), /61 to 6,000/);
  const data = daily();
  delete data.rows[0].CORN;
  assert.throws(() => readPanel(data), /2 to 50/);
  data.rows[0]['=SUM(A1)'] = 123;
  assert.throws(() => readPanel(data), /ticker/);
  for (let i = 0; i < 49; i++) data.rows[0]['X' + i] = i + 1;
  assert.throws(() => readPanel(data), /2 to 50/);
});
