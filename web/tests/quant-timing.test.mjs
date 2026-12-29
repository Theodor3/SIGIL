import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blendStudy } from "../src/components/QuantTerminal/blend.ts";
import { attribution, timingStudy } from "../src/components/QuantTerminal/timing.ts";

const data = JSON.parse(readFileSync(new URL("../src/components/Markets/books.json", import.meta.url), "utf8"));
const all = [0, 1, 2, 3, 4];
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, x + " vs " + y);
const compound = rows => (rows.reduce((w, r) => w * (1 + r / 100), 1) - 1) * 100;
function fixture(rounds, picks = all) {
  const date = d => new Date(Date.UTC(2023, 0, d + 1)).toISOString().slice(0, 10);
  const rows = rounds.map((_, i) => ({
    date: date(i * 2), entry: date(i * 2 + 1), exit: date(i * 2 + 2), picks,
  }));
  const books = Array.from({ length: 6 }, (_, j) => ({ tape: rounds.map(r => [r[j], 0]) }));
  return { rows, tests: [{ bps: 10, books }] };
}

test("±0.9% and ±1.1% histories use sample SD and exclude an 8% decision-day exit", () => {
  for (const r of [0.9, 1.1]) {
    const history = Array.from({ length: 12 }, (_, i) => i % 2 ? -r : r);
    const source = fixture([...history, 8, -4].map(n => Array(6).fill(n)));
    const { points } = blendStudy(source, all);
    const p = points[13];
    assert.equal(points[12].exit, p.date);
    assert.equal(points[12].learned, 11);
    assert.equal(points[12].scale, 1);
    assert.equal(p.lastLearned, points[11].exit);
    near(p.sd, Math.sqrt(12 * r * r / 11));
    near(p.scale, r === 0.9 ? 1 : Math.sqrt(11 / 12) / 1.1);
    near(p.scaledRound, -4 * p.scale);
    near(p.exposure, 25 * p.scale);
  }
});

test("five sleeve returns [1, 2, −3, 0, 1] give +0.2% with two votes in one stock", () => {
  const source = fixture([[1, 2, -3, 0, 1, -0.4]], [0, 1, 2, 3, 0]);
  const { points } = blendStudy(source, all);
  assert.equal(points[0].blendRound, 0.2);
  const a = attribution(source, all, 10, points);
  near(a.basket, -0.4);
  near(a.unique, 0);
  near(a.blend, 0.2);
  near(a.selection, 0.4);
  near(a.duplication, 0.2);
  near(a.sizing, 0);
  near(a.total, 0.6);
  near(a.effectiveNames, 25 / 7);
  assert.equal(a.uniqueNames, 4);
  assert.equal(a.duplicateRounds, 1);
});

test("each nonzero circular offset preserves sequence and compounds once, including ties", () => {
  const rows = [4, -3, 5, -7].map((blendRound, i) => ({ blendRound, scale: i % 2 ? 0.5 : 1 }));
  const s = timingStudy(rows);
  const shifted = compound([2, -3, 2.5, -7]), actual = compound([4, -1.5, 5, -3.5]);
  near(s.actual, actual);
  assert.equal(s.rotations, 3);
  assert.equal(s.constant, false);
  assert.equal(s.tied, 1);
  assert.equal(s.below, 2);
  assert.equal(s.above, 0);
  near(s.median, shifted);
  near(s.vsMedian, actual - shifted);
  near(s.p10, shifted);
  near(s.p90, shifted * 0.2 + actual * 0.8);
  const reversed = timingStudy(rows.map(p => ({ ...p, scale: 1.5 - p.scale })));
  assert.equal(reversed.above, 2);
  assert.equal(reversed.tied, 1);
});

test("constant scale has no timing conclusion and a single row has no placebo", () => {
  const points = [2, -0.5, -1].map(blendRound => ({ blendRound, scale: 0.6 }));
  const s = timingStudy(points);
  assert.equal(s.constant, true);
  assert.equal(s.tied, 2);
  assert.equal(s.vsMedian, null);
  const single = timingStudy(points.slice(0, 1));
  assert.equal(single.rotations, 0);
  assert.equal(single.median, null);
  assert.equal(single.min, null);
  assert.equal(single.max, null);
  const tied = timingStudy([0.2, 0.8, 1].map(scale => ({ scale, blendRound: 1.01 })));
  assert.equal(tied.tied, 2);
  assert.equal(tied.constant, false);
});

test("all rotation returns agree with independent shift oracle on a real schedule", () => {
  const { points, scaled } = blendStudy(data.weekly, [1, 3, 4], 25, 2);
  const s = timingStudy(points);
  const scales = points.map(p => p.scale);
  const oracle = scales.slice(1).map(() => {
    scales.push(scales.shift());
    return compound(points.map((p, i) => p.blendRound * scales[i]));
  }).sort((a, b) => a - b);
  near(s.actual, scaled.result);
  assert.equal(s.rotations, points.length - 1);
  assert.equal(s.below + s.tied + s.above, s.rotations);
  s.values.forEach((v, i) => near(v, oracle[i]));
});

test("linked wealth attribution reconciles across schedules, dates, costs and subsets", () => {
  for (const source of [data.weekly, data.fed]) for (const period of [0, 1, 2]) {
    for (const cost of [0, 10, 25]) for (const rules of [all, [4, 1, 0], [2]]) {
      const result = blendStudy(source, rules, cost, period);
      const a = attribution(source, rules, cost, result.points);
      const books = source.tests.find(t => t.bps === cost).books;
      const unique = result.points.map(p => {
        const i = source.rows.findIndex(r => r.date === p.date);
        const first = rules.filter((_, j) => p.picks.indexOf(p.picks[j]) === j);
        return first.reduce((sum, j) => sum + books[j].tape[i][0], 0) / first.length;
      });
      near(a.unique, compound(unique));
      near(a.basket, result.basket.result);
      near(a.blend, result.blend.result);
      near(a.scaled, result.scaled.result);
      near(a.total, a.selection + a.duplication + a.sizing);
      near(a.total, result.scaled.result - result.basket.result);
      near(a.sizing, result.vsBlend);
      assert.ok(a.effectiveNames >= 1 && a.effectiveNames <= a.uniqueNames + 1e-10);
      if (rules.length === 1) {
        near(a.duplication, 0);
        assert.equal(a.duplicateRounds, 0);
        near(a.effectiveNames, 1);
      }
    }
  }
});

test("reject mismatched tape controls and missing observations", () => {
  const { points } = blendStudy(data.weekly, all, 10);
  assert.throws(() => attribution(data.weekly, all, 25, points));
  assert.throws(() => attribution(data.fed, all, 10, points));
  assert.throws(() => attribution(data.weekly, [0], 10, points));
  assert.throws(() => timingStudy([]));
  assert.throws(() => timingStudy([{ scale: 1.2, blendRound: 1 }]));
  assert.throws(() => timingStudy([{ scale: 0.7, blendRound: null }]));
});

test("attribution links only the provided rounds, without importing starting balances", () => {
  const { points } = blendStudy(data.weekly, all, 10);
  const subset = points.slice(-10);
  const a = attribution(data.weekly, all, 10, subset);
  near(a.basket, compound(subset.map(p => p.basketRound)));
  near(a.blend, compound(subset.map(p => p.blendRound)));
  near(a.scaled, compound(subset.map(p => p.scaledRound)));
  near(a.total, a.selection + a.duplication + a.sizing);
});
