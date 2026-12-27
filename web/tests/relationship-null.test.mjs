import test from 'node:test';
import assert from 'node:assert/strict';
import { scan } from '../src/lib/relationshipMath.ts';
import { stress } from '../src/lib/relationshipNull.ts';

const split = 80, maxLag = 4;

function fixture(later = 49) {
  let state = 27;
  function draw() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 31 - 1;
  }
  const x = Array.from({ length: split + later }, draw);
  return {
    symbols: ['A', 'B', 'C'],
    dates: x.map((_, i) => String(i)),
    returns: [
      x,
      x.map((_, i) => i >= 3 ? -2 * x[i - 3] : draw()),
      x.map((_, i) => i + 1 < x.length ? x[i + 1] : draw()),
    ],
  };
}

const select = p => scan(p, 0, maxLag, split);
const evaluate = (p, matches = select(p)) => stress(p, 0, split, maxLag, matches);
const unavailable = { cutoff: null, shifts: 0 };

// Independent reference for the known +3 and -1 alignments in fixture().
function pearson(x, y) {
  const sum = v => v.reduce((a, b) => a + b, 0);
  const meanX = sum(x) / x.length, meanY = sum(y) / y.length;
  const xy = sum(x.map((v, i) => (v - meanX) * (y[i] - meanY)));
  const xx = sum(x.map(v => (v - meanX) ** 2));
  const yy = sum(y.map(v => (v - meanY) ** 2));
  return xy / Math.sqrt(xx * yy);
}

function reference(p) {
  const [x, y, z] = p.returns.map(row => row.slice(split));
  const offsets = [];
  for (let i = maxLag + 1; i < x.length - maxLag; i++) offsets.push(i);
  const chosen = offsets.length <= 199 ? offsets :
    Array.from({ length: 199 }, (_, i) => offsets[Math.round(i * (offsets.length - 1) / 198)]);
  const maxima = chosen.map(i => {
    const rotated = x.slice(i).concat(x.slice(0, i));
    return Math.max(Math.abs(pearson(rotated.slice(0, -3), y.slice(3))),
      Math.abs(pearson(rotated.slice(1), z.slice(0, -1))));
  }).sort((a, b) => a - b);
  return maxima[Math.ceil(0.95 * chosen.length) - 1];
}

test('planted delays exceed the 95th nearest-rank maximum under shared shifts', () => {
  const p = fixture();
  const matches = select(p);
  assert.deepEqual(matches.map(m => m.lag), [3, -1]);
  const { cutoff, shifts } = evaluate(p, matches);
  assert.equal(shifts, 40);
  assert.ok(Math.abs(cutoff - reference(p)) < 1e-12);
  assert.ok(matches.every(m => Math.abs(m.test.r) > cutoff));
});

test('later sign reversal preserves the absolute benchmark and leaves training fixed', () => {
  const p = fixture();
  const before = select(p), original = evaluate(p, before);
  p.returns[1] = p.returns[1].map((v, i) => i < split ? v : -v);
  const after = select(p);
  assert.deepEqual(after[0].train, before[0].train);
  assert.equal(after[0].lag, before[0].lag);
  assert.equal(after[0].test.r, -before[0].test.r);
  assert.deepEqual(evaluate(p, after), original);
});

test('at most 199 distinct offsets are sampled deterministically, without mutating inputs', () => {
  const p = fixture(690), selected = select(p);
  const before = structuredClone({ p, selected });
  const result = evaluate(p, selected);
  assert.equal(result.shifts, 199);
  assert.ok(Math.abs(result.cutoff - reference(p)) < 1e-12);
  assert.deepEqual(evaluate(p, selected.toReversed()), result);
  assert.deepEqual({ p, selected }, before);
  // Once the lags are supplied, no training observations enter a rotation.
  for (const row of p.returns) row.fill(0, 0, split);
  assert.deepEqual(evaluate(p, selected), result);
});

test('exclude near-zero rotations in both directions and require at least 39 offsets', () => {
  assert.deepEqual(evaluate(fixture(47)), unavailable);
  assert.equal(evaluate(fixture(48)).shifts, 39);
  assert.deepEqual(evaluate(fixture(), []), unavailable);
});

test('training can exclude a peer but missing later evidence cannot shrink the family', () => {
  const p = fixture();
  p.returns[1].fill(0, 0, split);
  const rows = select(p);
  assert.equal(rows[0].train.r, null);
  assert.deepEqual(evaluate(p, rows), evaluate(p, rows.slice(1)));
  assert.equal(evaluate(p, rows).shifts, 40);
  assert.deepEqual(evaluate(p, rows.slice(0, 1)), unavailable);
  const q = fixture();
  q.returns[1].fill(0, split);
  assert.equal(select(q)[0].test.r, null);
  assert.deepEqual(evaluate(q), unavailable);
});

test('one undefined shifted correlation invalidates the whole benchmark', () => {
  const p = fixture();
  p.returns[0].fill(0, split);
  p.returns[0][split + 8] = 1;
  // Both real comparisons are defined. A rotation by 9 moves the only
  // nonzero focus return past the last eligible focus day at lag +3.
  assert.ok(select(p).every(row => Number.isFinite(row.test.r)));
  assert.deepEqual(evaluate(p), unavailable);
});
