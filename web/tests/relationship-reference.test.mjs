import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPanel } from '../src/lib/relationshipData.ts';
import { matrix, pair, scan } from '../src/lib/relationshipMath.ts';
import { stress } from '../src/lib/relationshipNull.ts';
import { direction, fmt, verdict } from '../src/components/Relationships/display.ts';

// Independent online update. Match actual index pairs, checking both sides
// against the interval instead of computing shifted slice offsets.
function reference(x, y, lag, start = 0, end = x.length) {
  let n = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
  for (let i = start; i < end; ++i) {
    const j = i + lag;
    if (j < start || j >= end) continue;
    ++n;
    const dx = x[i] - mx, dy = y[j] - my;
    mx += dx / n;
    my += dy / n;
    xx += dx * (x[i] - mx);
    yy += dy * (y[j] - my);
    xy += dx * (y[j] - my);
  }
  return { n, cov: n > 1 ? xy / (n - 1) : null, r: xx && yy ? xy / Math.sqrt(xx) / Math.sqrt(yy) : null };
}

function near(a, b) {
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-11, a + ' vs ' + b);
}

function compare(actual, expected) {
  assert.equal(actual.n, expected.n);
  near(actual.cov, expected.cov);
  near(actual.r, expected.r);
}

function noisyPanel() {
  let seed = 137;
  const noise = () => (seed = seed * 48271 % 2147483647) / 2147483647 - 0.5;
  const x = Array.from({ length: 160 }, noise);
  const y = x.map((_, i) => (i < 5 ? noise() : x[i - 5]) + 0.4 * noise());
  return { dates: x.map((_, i) => String(i)), symbols: ['X', 'Y'], returns: [x, y] };
}

test('a noisy five-session lead survives swapping legs and negating one series', () => {
  const panel = noisyPanel();
  const [x, y] = panel.returns;
  const [forward] = scan(panel, 0, 10, 80);
  const [reverse] = scan(panel, 1, 10, 80);
  assert.equal(forward.lag, 5);
  assert.equal(reverse.lag, -5);
  compare(forward.train, reference(x, y, 5, 0, 80));
  compare(forward.test, reference(x, y, 5, 80));
  compare(reverse.test, forward.test);
  assert.ok(forward.test.r > 0.8 && forward.test.r < 1);
  assert.equal(direction('X', 'Y', 5), direction('Y', 'X', -5));
  assert.match(direction('Y', 'X', -5), /X.*Y.*5 sessions/);

  // All 59 admissible rotations of the later 80 observations, no sampling.
  const later = x.slice(80);
  const peaks = [];
  for (let offset = 11; offset <= 69; ++offset) {
    const rotated = later.slice(offset).concat(later.slice(0, offset));
    peaks.push(Math.abs(reference(rotated, y.slice(80), 5).r));
  }
  const { cutoff, shifts } = stress(panel, 0, 80, 10, [forward]);
  assert.equal(shifts, 59);
  near(cutoff, peaks.sort((a, b) => a - b)[56]);
  assert.equal(verdict(forward, cutoff), 'Above threshold');
  panel.returns[1] = y.map(v => -v);
  const [negative] = scan(panel, 0, 10, 80);
  assert.equal(negative.lag, 5);
  near(negative.test.cov, -forward.test.cov);
  near(negative.test.r, -forward.test.r);
  assert.equal(verdict(negative, cutoff), 'Above threshold');
  assert.equal(verdict({ ...forward, test: negative.test }, cutoff), 'Sign reversed');
});

test('lag -2 starts at focus 82 and peer 80, excluding both crossing pairs', () => {
  const panel = noisyPanel();
  const [x, y] = panel.returns;
  const before = pair(panel, 0, 1, -2, 80);
  assert.equal(before.n, 78);
  compare(before, reference(x, y, -2, 80));
  x.fill(1000, 0, 82);
  y.fill(-1000, 0, 80);
  y.fill(-1000, 158);
  assert.deepEqual(pair(panel, 0, 1, -2, 80), before);
  x[82] = 1000;
  const after = pair(panel, 0, 1, -2, 80);
  assert.notEqual(after.cov, before.cov);
  compare(after, reference(x, y, -2, 80));
});

test('the display distinguishes missing correlations, zero, tiny covariance and unscreened results', () => {
  const p = noisyPanel();
  p.returns[1].fill(0.3, 80);
  const [row] = scan(p, 0, 10, 80);
  assert.deepEqual(row.test, { n: 75, cov: 0, r: null });
  assert.equal(verdict(row, null), 'Unavailable');
  assert.equal(fmt(row.test.r), '—');
  assert.equal(fmt(row.test.cov), '0.000');
  assert.equal(fmt(-0.0000012), '−1.2e-6');
  const outcome = r => ({ ...row, test: { ...row.test, r } });
  assert.equal(verdict(outcome(0), 0.15), 'No direction');
  assert.equal(verdict(outcome(0.2), null), 'Unscreened');
  assert.equal(verdict(outcome(0.15), 0.15), 'Below threshold');
  assert.equal(verdict(outcome(-0.99), 0.15), 'Sign reversed');
  assert.deepEqual(stress(p, 0, 80, 10, [row]), { cutoff: null, shifts: 0 });
});

test('bundled ETF archive agrees with direct price differences and independent training lag search', () => {
  const url = new URL('../public/research/diversified-history.json', import.meta.url);
  const archive = JSON.parse(readFileSync(url, 'utf8'));
  const p = readPanel(archive);
  assert.deepEqual([p.dates.length, p.dates[0], p.dates.at(-1)], [2511, '2016-10-28', '2026-10-26']);
  const changes = symbol => archive.rows.slice(1).map((row, i) => {
    const prior = archive.rows[i][symbol];
    return (row[symbol] - prior) * 100 / prior;
  });
  const x = changes('SPY'), y = changes('EFA');
  const full = reference(x, y, 0);
  near(full.r, 0.846461389603118);
  near(full.cov, 1.0258541817684765);
  compare(pair(p, 0, 1, 0), full);
  const trailing = matrix(p, 252);
  for (const [i, symbol] of p.symbols.entries()) {
    compare(trailing[0][i], reference(x, changes(symbol), 0, x.length - 252));
  }
  const split = Math.floor(x.length * 0.7);
  const matches = scan(p, 0, 20, split);
  assert.deepEqual(matches.map(m => m.lag), [6, -1, 14, 6]);
  for (const row of matches) {
    const peer = changes(p.symbols[row.peer]);
    const candidates = [];
    for (let k = -20; k <= 20; ++k) {
      if (k !== 0) candidates.push({ lag: k, train: reference(x, peer, k, 0, split) });
    }
    const best = candidates.sort((a, b) => Math.abs(b.train.r) - Math.abs(a.train.r))[0];
    assert.equal(row.lag, best.lag);
    compare(row.train, best.train);
    compare(row.test, reference(x, peer, best.lag, split));
  }
});
