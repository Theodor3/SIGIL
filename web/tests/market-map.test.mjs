// Real map and chart helpers, synthetic rankings, and the retained ETF fixture only.
// No browser, web server, external requests, or pipeline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const bundle = await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['src/lib/marketMap.ts', 'src/lib/diversifiedStrategy.ts', 'src/components/MarketMap.tsx'],
  bundle: true, write: false, outdir: 'in-memory', format: 'cjs', platform: 'node',
  packages: 'external', jsx: 'automatic', external: ['*.css'],
});
const require = createRequire(import.meta.url);
function load(name) {
  const mod = { exports: {} };
  const js = bundle.outputFiles.find(file => file.path.endsWith(name + '.js'));
  new Function('module', 'require', js.text)(mod, key => key.endsWith('.css') ? {} : require(key));
  return mod.exports;
}
const { marketRows, sectorGroups, savedCap, reading, screen, initialFilters, treemap,
  tone, csv, periods, series, windowRows } = load('marketMap');
const { symbols, validateDiversifiedDataset } = load('diversifiedStrategy');
const { SectorMap, useMarketScreen } = load('MarketMap');
const idea = (rank, overrides = {}) => ({
  ticker: 'S' + rank, rank, sector: 'Energy', score_status: 'saved', final_score: .75,
  gate_flags: { confidence: true, signal_evidence: true }, signal_scores: { growth: .6 }, ...overrides,
});
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), actual + ' ≠ ' + expected);

test('saved rows preserve source order, reject invalid entries and deduplicate before display', () => {
  const first = idea(1), last = idea(7, { score_status: undefined });
  assert.deepEqual(marketRows([first, idea(2, { ticker: first.ticker }), idea(3, { ticker: ' ' }),
    idea(4, { final_score: NaN }), idea(5, { final_score: null }),
    idea(6, { score_status: 'invalid_snapshot' }), last]), [first, last]);
});

test('missing, nonfinite, and zero program values stay distinct; cap requires a positive number', () => {
  const row = idea(1, { final_score: 0, signal_scores: { flat: 0, bad: Infinity, invalid: '0' } });
  assert.equal(reading(row, ''), 0);
  assert.equal(reading(row, 'flat'), 0);
  for (const name of ['missing', 'bad', 'invalid', 'constructor']) assert.equal(reading(row, name), null);
  assert.notEqual(tone(null), tone(0));
  for (const market_cap of [undefined, null, false, '1000', NaN, Infinity, -5, 0])
    assert.equal(savedCap({ ...row, market_cap }), null);
  assert.equal(savedCap({ ...row, market_cap: 1234.5 }), 1234.5);
});

test('filters intersect search, sector, rank, gate and stars without reranking the source', () => {
  const rows = [idea(2, { sector: ' Energy ' }), idea(5, { gate_flags: { confidence: false } }),
    idea(10, { sector: 'Software', gate_flags: {} }), idea(11, { sector: '' })];
  const before = structuredClone(rows);
  const ranks = (filters, stars = []) => screen(rows, { ...initialFilters, ...filters }, stars).map(r => r.rank);
  assert.deepEqual(ranks({ query: '  eNErGy ', sector: 'Energy', gate: 'met', starred: true }, ['S2','S5']), [2]);
  assert.deepEqual(ranks({ query: 's5', gate: 'missed' }), [5]);
  assert.deepEqual(ranks({ gate: 'unknown' }), [10]);
  assert.deepEqual(ranks({ score: 'top' }), [2, 5, 10]);
  assert.deepEqual(ranks({ starred: true }), []);
  assert.deepEqual(ranks({ sector: 'Unclassified' }), [11]);
  assert.deepEqual(sectorGroups(rows).map(([key, group]) => [key, group.length]),
    [['Energy', 2], ['Software', 1], ['Unclassified', 1]]);
  assert.deepEqual(rows, before);
});

test('score bands use the raw score and a no-evidence placeholder never counts as observed zero', () => {
  const rows = [.70, .69999, .45, .44999, 0].map((final_score,i) => idea(i+1, { final_score }));
  const missing = idea(6, { final_score: 0, signal_scores: {}, gate_flags: { signal_evidence: false } });
  rows.push(missing);
  const ranks = score => screen(rows, { ...initialFilters, score }, []).map(row => row.rank);
  assert.equal(reading(missing, ''), null);
  assert.deepEqual(ranks('missing'), [6]);
  assert.deepEqual(ranks('zero'), [5]);
  assert.deepEqual(ranks('high'), [1]);
  assert.deepEqual(ranks('low'), [4,5]);
});

for (const equal of [true, false]) test('treemap covers each panel without overlap in ' +
  (equal ? 'equal' : 'rank-weighted') + ' mode', () => {
  const weight = rank => equal ? 1 : rank <= 5 ? 4 : rank <= 15 ? 2 : 1;
  for (const [w, h] of [[260,135], [135,260], [319.75,319.75]]) {
    assert.deepEqual(treemap([], w, h, equal), []);
    for (const count of [1, 2, 6, 16, 20, 36]) {
      const rows = Array.from({ length: count }, (_, i) => idea(i+1));
      const total = rows.reduce((n, row) => n + weight(row.rank), 0);
      const tiles = treemap(rows, w, h, equal);
      assert.deepEqual(tiles.map(t => t.row.rank).sort((a,b) => a-b), rows.map(r => r.rank));
      for (const [i, t] of tiles.entries()) {
        assert.ok(t.width > 0 && t.height > 0 && t.x >= 0 && t.y >= 0);
        assert.ok(t.x + t.width <= w + 1e-9 && t.y + t.height <= h + 1e-9);
        close(t.width * t.height, w * h * weight(t.row.rank) / total);
        for (const other of tiles.slice(i+1)) {
          const dx = Math.min(t.x+t.width, other.x+other.width) - Math.max(t.x,other.x);
          const dy = Math.min(t.y+t.height, other.y+other.height) - Math.max(t.y,other.y);
          assert.ok(dx <= 1e-9 || dy <= 1e-9, 'overlap between ranks ' + t.row.rank + ' and ' + other.row.rank);
        }
      }
    }
  }
});

test('ETF calendar windows clamp to month end and handle leap days without synthetic sessions', () => {
  const dates = list => list.map(date => ({ date }));
  const march = dates(['2024-02-28','2024-02-29','2024-03-01','2024-03-31']);
  assert.deepEqual(windowRows(march,'1M'), march.slice(1));
  const leap = dates(['2023-02-27','2023-02-28','2023-03-01','2024-02-29']);
  assert.deepEqual(windowRows(leap,'1Y'), leap.slice(1));
  const holiday = dates(['2023-12-29','2024-01-02','2024-02-01']);
  assert.deepEqual(windowRows(holiday,'1M'), holiday.slice(1));
  assert.deepEqual(windowRows(holiday,'All'), holiday);
  assert.deepEqual(windowRows([],'3M'), []);
});

test('ETF price, return and drawdown use the displayed range and the running peak', () => {
  const rows = [80,100,60,90,120].map(SPY => ({ SPY }));
  assert.deepEqual(series(rows,'SPY','price'), [80,100,60,90,120]);
  series(rows,'SPY','return').forEach((value,i) => close(value,[0,.25,-.25,.125,.5][i]));
  series(rows,'SPY','drawdown').forEach((value,i) => close(value,[0,0,-.4,-.1,0][i]));
  assert.deepEqual(series(rows.slice(2),'SPY','drawdown'), [0,0,0]);
});

test('all shipped ETF periods share an aligned final observation and finite rebased series', () => {
  const input = JSON.parse(readFileSync(new URL('../public/research/diversified-history.json', import.meta.url)));
  const { rows } = validateDiversifiedDataset(input);
  for (const period of periods) {
    const visible = windowRows(rows, period);
    assert.ok(visible.length > 1);
    assert.equal(visible.at(-1).date, rows.at(-1).date);
    for (const key of symbols) {
      const returns = series(visible, key, 'return');
      assert.equal(returns.length, visible.length);
      assert.equal(returns[0], 0);
      assert.ok(returns.every(Number.isFinite));
      close(returns.at(-1), visible.at(-1)[key]/visible[0][key] - 1);
      assert.ok(series(visible,key,'drawdown').every(n => n <= 0 && n > -1));
    }
  }
  input.rows[3].GLD = null;
  assert.throws(() => validateDiversifiedDataset(input), /GLD/);
});

test('CSV quotes delimiters and formulas while retaining raw numbers and nulls', () => {
  assert.equal(csv([['A,B', 'A"B', 'a\r\nb'], [null, 0, -.25]]), '"A,B","A""B","a\r\nb"\r\n,0,-0.25');
  for (const text of ['=1+1', '+99', '-42', '@SUM(A1)', '   =1', '\t+1', '\r\n@X', '\u0000 -3'])
    assert.equal(csv([[text]]), '"\'' + text + '"');
});

test('React escapes provider-supplied labels in sector text, tickers and attributes', () => {
  const rows = [idea(1, { ticker: '"><img src=x>', sector: '<script>example</script>' })];
  function RenderMap() {
    return createElement(SectorMap, { market: useMarketScreen(rows, false) });
  }
  const html = renderToStaticMarkup(createElement(RenderMap));
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&lt;script&gt;example&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<(?:img|script)\b/i);
});
