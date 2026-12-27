import test from 'node:test';
import assert from 'node:assert/strict';
import { matrix, pair, rolling, scan } from '../src/lib/relationshipMath.ts';

function panel(...returns) {
  return {
    dates: returns[0].map((_, i) => 'day-' + i),
    symbols: returns.map((_, i) => 'S' + i),
    returns,
  };
}

function near(actual, expected) {
  assert.ok(typeof actual === 'number' && Math.abs(actual - expected) < 1e-12,
    String(actual) + ' vs ' + expected);
}

test('sample covariance uses n-1 and percentage points, correlation is unitless', () => {
  const p = panel([1, 2, 3, 4], [-2, 0, 4, 0], [-20, 0, 40, 0]);
  const first = pair(p, 0, 1, 0);
  assert.equal(first.n, 4);
  near(first.cov, 5 / 3);
  near(first.r, 5 / Math.sqrt(95));
  near(pair(p, 0, 2, 0).cov, 50 / 3);
  near(pair(p, 0, 2, 0).r, first.r);
});

test('positive lag pairs the earlier focus with the later peer, inside both bounds', () => {
  const p = panel([400, 2, 4, 6, 8, -90, 80, 600], [800, 95, 73, -1, -2, -3, -4, 990]);
  const forward = pair(p, 0, 1, 2, 1, 7);
  assert.equal(forward.n, 4);
  near(forward.cov, -10 / 3);
  near(forward.r, -1);
  assert.deepEqual(pair(p, 1, 0, -2, 1, 7), forward);
  assert.notDeepEqual(pair(p, 0, 1, -2, 1, 7), forward);
});

test('the lag is frozen before scoring the holdout, even if the sign reverses', () => {
  const x = [2, -5, 3, 8, -1, 4, -6, 0, 5, -2, 9, 1];
  const y = [15, -10, ...x.slice(0, -2).map(v => 1 - 2 * v)];
  const laterX = [8, 1, -3, 5, 6, -1, 5000, 9900];
  const laterY = [-6000, -3000, 8, 1, -3, 5, 6, -1];
  const p = panel(x.concat(laterX), y.concat(laterY), x.concat(laterX));
  const rows = scan(p, 0, 4, x.length);
  assert.deepEqual(rows.map(row => row.peer), [1, 2]);
  const chosen = rows[0];
  assert.equal(chosen.lag, 2);
  assert.equal(chosen.train.n, 10);
  assert.equal(chosen.test.n, 6);
  near(chosen.train.r, -1);
  near(chosen.test.r, 1);
  assert.equal(scan(p, 1, 4, x.length)[0].lag, -2);
  assert.notEqual(rows[1].lag, 0); // Identical same-session series.
  assert.ok(Math.abs(rows[1].train.r) < 1);

  // A different holdout fits a different lag perfectly. It cannot change selection.
  p.returns[1].splice(x.length, laterY.length, ...laterX.slice(1), 12);
  near(pair(p, 0, 1, -1, x.length).r, 1);
  const changed = scan(p, 0, 4, x.length)[0];
  assert.equal(changed.lag, chosen.lag);
  assert.deepEqual(changed.train, chosen.train);
  assert.notDeepEqual(changed.test, chosen.test);
  assert.deepEqual(changed.test, pair(panel(laterX, laterX.slice(1).concat(12)), 0, 1, 2));
});

test('tied absolute correlations prefer the shortest delay, then the positive direction', () => {
  const p = panel([0, 1, 2, 3, 4, 5, 6, 7, 8], [9, 7, 5, 3, 1, -1, -3, -5, -7]);
  assert.equal(scan(p, 0, 3, 6)[0].lag, 1);
});

test('a constant leg gives zero covariance and no correlation or selected test result', () => {
  const p = panel([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 4, 9, 2, 5], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(pair(p, 0, 1, 0, 0, 6), { n: 6, cov: 0, r: null });
  const row = scan(p, 0, 3, 6)[0];
  assert.equal(row.train.r, null);
  assert.deepEqual(row.test, { n: 0, cov: null, r: null });
});

test('matrix uses a trailing slice, is symmetric and has sample variances on the diagonal', () => {
  const p = panel([-50, 2, 3, 4, 80], [70, -2, -3, -4, 99]);
  const m = matrix(p, 3, 4);
  assert.deepEqual(m[0][0], { n: 3, r: 1, cov: 1 });
  assert.deepEqual(m[0][1], { n: 3, r: -1, cov: -1 });
  assert.deepEqual(m[0][1], m[1][0]);
  assert.deepEqual(matrix(p, 12)[0][1], pair(p, 0, 1, 0));
});

test('rolling windows are complete and end on the displayed date without looking ahead', () => {
  const p = panel([0, 1, -2, 1, 4], [900, 0, -2, 4, -2]);
  const points = rolling(p, 0, 1, 4, 1);
  assert.deepEqual(points.map(s => [s.date, s.n]), [['day-3', 3], ['day-4', 3]]);
  near(points[0].cov, -14 / 3);
  near(points[1].cov, -6);
  assert.deepEqual(rolling(p, 1, 0, 4, -1), points);
  p.returns[1][4] = -200;
  assert.deepEqual(rolling(p, 0, 1, 4, 1)[0], points[0]);
});

test('short intervals retain their pair counts without fabricating statistics', () => {
  const p = panel([1, 2, 3], [4, 5, 6]);
  assert.deepEqual(pair(p, 0, 1, 2), { n: 1, cov: null, r: null });
  assert.deepEqual(pair(p, 0, 1, -5), { n: 0, cov: null, r: null });
  assert.deepEqual(matrix(p, 1)[0][1], { n: 1, cov: null, r: null });
  assert.deepEqual(rolling(p, 0, 1, 4), []);
  assert.equal(rolling(p, 0, 1, 2, 1)[0].r, null);
  assert.equal(scan(p, 0, 5, 2)[0].train.r, null);
});
