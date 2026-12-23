import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchRankings, parseRankings, matchesSummary } from '../src/lib/savedRankings.ts';
import { initialFilters, screen, savedCap } from '../src/lib/marketMap.ts';
import { getStudyTape, setStudyTape } from '../src/hooks/useSharedTape.ts';
import { checkTape, MAX_TAPE_SYMBOLS } from '../src/lib/equityTape.ts';

const rows = Array.from({ length: 45 }, (_, i) => ({
  ticker: 'T' + i, rank: i + 1, final_score: (20 - i) / 100,
  confidence: .7, signal_scores: { value: .45 }, eligible: i % 2 === 0,
  gate_flags: { confidence: true }, sector: 'Utilities', market_cap: i % 2 ? 300 : null,
}));
const run = {
  run_id: 'demo-1', decision_at: '2025-06-02T16:25:04.252647+00:00', score_status: 'saved',
  universe_size: 48, row_count: rows.length, rows,
};
const page = { runs: [run], next_offset: null };

test('complete ranked output reaches the map without promoting an incomplete run universe', () => {
  const [full] = parseRankings(page).runs;
  assert.ok(matchesSummary(full, rows.slice(0, 20), 48));
  assert.equal(matchesSummary(full, rows.slice(1, 21), 48), false);
  assert.equal(matchesSummary(full, rows.slice(0, 20), 45), false);
  assert.equal(full.rows[20].final_score, 0);
  assert.equal(full.rows[44].final_score, -.24);
  assert.equal(savedCap(full.rows[20]), null);
  assert.equal(screen(rows, {...initialFilters, eligibility: 'eligible'}, []).length, 23);
  assert.equal(screen(rows, {...initialFilters, eligibility: 'excluded'}, []).length, 22);
  assert.equal(screen(rows, {...initialFilters, eligibility: 'unknown'}, []).length, 0);
});

test('invalid offline pages fail closed, unavailable runs stay visible and empty', () => {
  const empty = {...run, decision_at: null, rows: [], row_count: 0, score_status: 'invalid_snapshot'};
  assert.equal(parseRankings({...page, runs: [empty]}).runs[0].rows.length, 0);
  for (const change of [
    r => { r.row_count--; }, r => { r.rows[9].ticker = r.rows[0].ticker; },
    r => { r.rows[4].rank++; }, r => { r.rows[8].final_score = 2; },
    r => { r.rows[8].eligible = 'true'; }, r => { r.rows[4].signal_scores.a = null; },
    r => { r.decision_at = '2026-02-29T17:30:00Z'; }, r => { r.decision_at = '2026-02-24T17:30:00'; },
    r => { r.score_status = 'legacy_unavailable'; },
  ]) {
    const input = structuredClone(page);
    change(input.runs[0]);
    assert.throws(() => parseRankings(input));
  }
  assert.throws(() => parseRankings({runs:[run, run], next_offset:null}));
});

test('map GET pins the dashboard run and rejects a different response', async t => {
  const controller = new AbortController();
  let reply = page;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/research/rankings?limit=1&offset=0&run_id=demo-1');
    assert.equal(options.signal, controller.signal);
    assert.equal(options.method ?? 'GET', 'GET');
    return {ok:true, json:async()=>reply};
  });
  assert.deepEqual(await fetchRankings(1, 0, controller.signal, run.run_id), page);
  reply = {runs:[{...run, run_id:'demo-2'}],next_offset:null};
  await assert.rejects(fetchRankings(1, 0, controller.signal, run.run_id), /unavailable/);
  reply = {runs:[],next_offset:null};
  await assert.rejects(fetchRankings(1, 0, controller.signal, run.run_id), /unavailable/);
});

test('price import scales to 500 aligned symbols, rejects a 501st and can be cleared in memory', () => {
  const bars = [];
  for (let time = Date.parse('2024-01-02'); bars.length < 253; time += 86400000) {
    const day = new Date(time);
    if (![0, 6].includes(day.getUTCDay())) bars.push({ date: day.toISOString().slice(0,10), adj: 30, close: 30, volume: 200 });
  }
  const snapshot = { asOf: bars.at(-1).date, generatedUtc: '2025-01-03T06:00:00Z', omitted: [],
    rows: Array.from({length:500}, (_, i) => ({
      ticker: 'X' + i, sector: 'Example', receivedUtc:'2025-01-03T04:30:00Z', sha256: '1'.repeat(64),
      sourceUrl: 'https://query1.finance.yahoo.com/v8/finance/chart/X' + i + '?fixture', bars,
    })),
  };
  assert.equal(MAX_TAPE_SYMBOLS, 500);
  setStudyTape(checkTape(snapshot));
  assert.equal(getStudyTape().rows.length, 500);
  assert.throws(() => checkTape({...snapshot,rows:[...snapshot.rows,snapshot.rows[0]]}), /500/);
  assert.throws(() => checkTape({...snapshot,omitted:[{ticker:'X4',reason:'duplicate'}]}), /separate/);
  setStudyTape(null);
  assert.equal(getStudyTape(), null);
});
