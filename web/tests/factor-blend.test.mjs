import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { factorBlend, coreBasket } from '../src/lib/factorBlend.ts';
import { evaluateDiversified } from '../src/lib/diversifiedStrategy.ts';

const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const data = load('../public/research/diversified-history.json');
const panel = load('../src/data/factorPanel.json');
const run = evaluateDiversified(data, { costBpsPerSide: 10 });
const compare = (p = panel, ids = coreBasket, mode = 'gap', result = run) =>
  factorBlend(p, result.version, result.equity, mode, ids);
const near = (a, b) => assert.ok(typeof a === 'number' && Math.abs(a - b) < 1e-8, a + ' vs ' + b);
const subset = () => structuredClone({ ...panel, factors: panel.factors.filter(f => coreBasket.includes(f.id)) });

test('Core basket retains the adverse result and sign change in the two historical windows', () => {
  const { early, later, eligible, observations } = compare();
  assert.equal(eligible, 99);
  assert.deepEqual([early.n, later.n, early.baseline.n, later.baseline.n], [63, 36, 61, 34]);
  assert.deepEqual([early.up.n, early.rest.n, later.up.n, later.rest.n], [39, 22, 24, 10]);
  near(early.scores[0].r, -0.1215771837);
  near(later.scores[0].r, 0.1618379094);
  near(early.contrast, -0.2235811944);
  near(later.contrast, -0.0556169618);
  near(later.up.value, -0.3521349345);
  near(later.baseline.value, -0.2965179728);
  assert.deepEqual(observations.filter(m => !m.outcomeDate).map(m => m.date.slice(0, 7)),
    ['2022-11', '2022-12', '2025-11', '2025-12']);
});

test('A signal uses only same-date components and the single month after a full month gap', () => {
  const base = compare();
  const first = base.observations[0];
  assert.deepEqual(first.parts, [5.054571715, -0.841324545, 1.154576309]);
  near(first.basket, first.parts.reduce((a, b) => a + b) / 3);
  assert.equal(first.date, '2017-10-31');
  assert.equal(first.outcomeDate, '2017-12-29');
  const nov = run.equity.find(row => row.date === '2017-11-30');
  const dec = run.equity.find(row => row.date === '2017-12-29');
  near(first.outcome, 100 * (dec.strategy / nov.strategy - dec.benchmark / nov.benchmark));
  const p = subset();
  for (const f of p.factors) f.returns.fill(null, 1);
  const { observations, early } = compare(p);
  assert.deepEqual(observations, [first]);
  assert.ok(early.scores.every(s => s.r === null));
  assert.equal(early.contrast, null);
});

test('A missing month drops every component together and never shifts the lag', () => {
  const p = subset();
  p.factors[1].returns[1] = null;
  const result = compare(p);
  assert.equal(result.early.n, 62);
  assert.equal(result.observations[0].outcomeDate, '2017-12-29');
  assert.equal(result.observations[1].date, '2017-12-29');
  // An offset date in the right calendar month cannot serve as a valid endpoint.
  p.dates[2] = '2017-12-28';
  const shifted = compare(p);
  assert.equal(shifted.early.n, 61);
  assert.equal(shifted.observations[0].outcome, null);
  assert.equal(shifted.observations[0].outcomeDate, null);
  assert.equal(shifted.early.baseline.n, 58);
});

test('No positive signal from floating-point residue, no inference from a single group', () => {
  const p = subset();
  p.factors.forEach((f, i) => f.returns.fill([0.1, 0.2, -0.3][i]));
  const result = compare(p);
  assert.ok(result.observations.every(m => m.basket === 0));
  assert.equal(result.later.up.n, 0);
  assert.equal(result.later.up.value, null);
  assert.equal(result.later.contrast, null);
  assert.ok(result.later.scores.every(s => s.r === null));
});

test('Reject unknown, repeated or malformed factors, bad model versions and gaps', () => {
  for (const ids of [['BM'], ['BM', 'BM'], ['BM', 'absent'], [...coreBasket, 'Beta', 'GP']]) {
    assert.throws(() => compare(panel, ids));
  }
  assert.throws(() => compare({ ...panel, model: 'other' }));
  assert.throws(() => compare({ ...panel, factors: [...panel.factors, panel.factors.find(f => f.id === 'BM')] }));
  const p = subset();
  p.factors[0].returns[0] = Infinity;
  assert.throws(() => compare(p));
  assert.throws(() => compare({ ...panel, dates: panel.dates.toReversed() }));
});

test('Changing fee, run, order or ETF outcome recomputes the comparison at equal weights', () => {
  const ids = ['Mom12m', 'Beta', 'CustomerMomentum', 'iomom_supp'];
  const recent = evaluateDiversified(data, { costBpsPerSide: 25, startDate: '2023-01-01' });
  const gap = compare(panel, ids, 'gap', recent);
  const fixed = compare(panel, ids.toReversed(), 'fixed', recent);
  const trend = compare(panel, ids, 'trend', recent);
  assert.equal(gap.early.n, 0);
  assert.equal(gap.later.n, 35);
  assert.equal(gap.later.baseline.n, 33);
  for (const [i, row] of gap.observations.entries()) {
    near(row.target, trend.observations[i].target - fixed.observations[i].target);
    near(row.basket, row.parts.reduce((a, b) => a + b) / 4);
    near(row.basket, fixed.observations[i].basket);
  }
  near(compare(panel, coreBasket, 'gap', recent).later.contrast, -0.0869819329);
});
