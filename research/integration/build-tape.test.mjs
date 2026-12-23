import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { assembleTape, rosterFrom, verifyReceipt } from './build-tape.mjs';
import { checkTape } from '../../web/src/lib/equityTape.ts';

// Synthetic business days deliberately do not claim to be an exchange calendar.
const timestamps = [];
for (let t = Date.UTC(2025, 0, 1, 15); timestamps.length < 253; t += 86_400_000) {
  if (new Date(t).getUTCDay() % 6 !== 0) timestamps.push(t / 1_000);
}
const asOf = new Date(timestamps.at(-1) * 1000).toISOString().slice(0, 10);
const now = '2026-01-03T01:00:00Z';
const roster = Array.from({ length: 55 }, (_, i) => ({ ticker: 'X' + i, sector: 'Test sector' }));
const args = { rosterBytes: Buffer.from(JSON.stringify(roster)), asOf, now };

function chart(symbol) {
  return { chart: { error: null, result: [{
    meta: { symbol, currency: 'USD', exchangeTimezoneName: 'America/New_York', dataGranularity: '1d',
      instrumentType: symbol === 'SPY' ? 'ETF' : 'EQUITY' },
    timestamp: [...timestamps], indicators: {
      quote: [{ close: timestamps.map(() => 40), volume: timestamps.map(() => 1200) }],
      adjclose: [{ adjclose: timestamps.map((_, index) => 25 + index / 10) }],
    },
  }] } };
}
function sample(symbol, change = () => {}) {
  const body = chart(symbol);
  const raw = Buffer.from(JSON.stringify(body));
  const receipt = {
    sourceUrl: 'https://query1.finance.yahoo.com/v8/finance/chart/' + symbol + '?range=2y&interval=1d',
    sha256: createHash('sha256').update(raw).digest('hex'), size: raw.length,
    receivedUtc: '2026-01-02T09:45:52.123456+00:00',
  };
  change(receipt);
  return verifyReceipt(symbol, raw, receipt);
}

test('55 unique symbols reach the real price importer with no cap at 36', () => {
  const tape = checkTape(assembleTape(args, sample));
  assert.equal(tape.rows.length, 55);
  assert.equal(tape.rows[54].bars.length, 253);
  assert.equal(tape.rows[54].bars[252].date, asOf);
  assert.equal(tape.rows[0].bars[0].adj, 25);
  assert.equal(tape.rows[0].bars[0].close, 40);
  assert.deepEqual(tape.omitted, []);
});

test('saved run selection is explicit, includes exclusions and never defaults to a different run', () => {
  const rows = roster.map((r, i) => ({ ...r, eligible: i > 1, rank: i + 1, final_score: 100 - i,
    market_cap: null, signal_scores: {}, gate_flags: {}, confidence: 0.8 }));
  const page = { runs: [{ run_id: 'test', decision_at: '2025-01-01T00:00:00Z', score_status: 'saved',
    rows, universe_size: 60, row_count: rows.length }], next_offset: null };
  assert.throws(() => rosterFrom(page), /Select a saved/);
  assert.throws(() => rosterFrom(page, 'wrong'), /Select a saved/);
  assert.deepEqual(rosterFrom(page, 'test'), roster);
});

test('unknown symbols stay omitted and damaged price rows are never filled', () => {
  const tape = assembleTape(args, symbol => {
    if (symbol === 'X1') return null;
    const data = sample(symbol);
    if (symbol === 'X0') data.payload.chart.result[0].indicators.adjclose[0].adjclose[5] = null;
    return data;
  });
  assert.equal(tape.rows.length, 53);
  assert.deepEqual(tape.omitted.map(item => item.ticker), ['X0', 'X1']);
  assert.throws(() => rosterFrom(tape), /original full roster/);
});

test('receipt provenance, market identity and exact cutoff are required', () => {
  for (const edit of [r => r.sha256 = 'a'.repeat(64), r => r.size++,
    r => r.sourceUrl = r.sourceUrl.replace('X0', 'X1'), r => r.receivedUtc = '2025-02-31T01:00:00Z']) {
    assert.throws(() => sample('X0', edit), /Invalid source or receipt/);
  }
  assert.throws(() => assembleTape(args, () => null), /Missing SPY/);
  assert.throws(() => assembleTape({ ...args, asOf: '2026-01-01' }, sample), /exactly/);
  assert.throws(() => assembleTape({ ...args, now: '2026-01-01T00:00:00Z' }, sample), /receipt time/);
  for (const edit of [r => r.meta.currency = 'CAD', r => r.timestamp[30] = r.timestamp[29],
    r => r.indicators.quote[0].volume.pop(), r => r.meta.symbol = 'MSFT']) {
    assert.throws(() => assembleTape(args, symbol => {
      const data = sample(symbol);
      if (symbol === 'X0') edit(data.payload.chart.result[0]);
      return data;
    }), /metadata|Unaligned|Duplicate/);
  }
});

test('duplicate members, benchmark, invalid paths and empty sectors fail before reading symbol files', () => {
  for (const ticker of ['../X', 'A/B', 'CON', 'NUL.A', 'SPY', 'X0', 'a']) {
    assert.throws(() => rosterFrom([...roster, { ticker, sector: 'Example' }]), /unique/);
  }
  assert.throws(() => rosterFrom([{ ticker: 'ABC', sector: ' ' }]), /Missing sector/);
});
