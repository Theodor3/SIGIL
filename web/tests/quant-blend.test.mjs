import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blendStudy } from "../src/components/QuantTerminal/blend.ts";

const archive = JSON.parse(readFileSync(new URL("../src/components/Markets/books.json", import.meta.url), "utf8"));
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, a + " vs " + b);
const compound = returns => returns.reduce((v, x) => v * (1 + x / 100), 1) * 100 - 100;

// The immediately prior exit coincides with today's decision, so it must
// be excluded. Trades do not overlap and each tape is already net of costs.
function fixture(returns) {
  const day = i => new Date(Date.UTC(2023, 0, i + 1)).toISOString().slice(0, 10);
  const rows = returns.map((_, i) => ({
    date: day(i * 2), entry: day(i * 2 + 1), exit: day(i * 2 + 2), picks: [3, 3, 4, 5, 6],
  }));
  const books = Array.from({ length: 6 }, (_, j) => ({
    tape: returns.map(r => [j === 5 ? 1 : j === 2 ? -r : r, 0]),
  }));
  return { rows, tests: [{ bps: 10, books }] };
}

test("sizing excludes same-day, pending and future exits, then rolls the last 12 full-stake observations", () => {
  const values = Array.from({ length: 18 }, (_, i) => i % 2 ? -2 : 2);
  const source = fixture(values);
  const { points } = blendStudy(source, [0]);
  assert.ok(points.slice(0, 13).every(p => p.scale === 1 && p.sd === null));
  assert.equal(points[12].learned, 11);
  const decision = points[13];
  assert.equal(decision.learned, 12);
  assert.equal(decision.lastLearned, source.rows[11].exit);
  assert.equal(source.rows[12].exit, decision.date);
  close(decision.sd, Math.sqrt(48 / 11));
  close(decision.scale, 1 / Math.sqrt(48 / 11));
  close(decision.exposure, 25 * decision.scale);
  close(decision.scaledRound, -2 * decision.scale);
  close(points[17].sd, decision.sd); // no feedback from reduced stakes
  const revised = fixture(values.map((v, i) => i >= 12 ? -15 : v));
  const updated = blendStudy(revised, [0]).points;
  assert.deepEqual(updated.slice(0, 12), points.slice(0, 12));
  close(updated[13].scale, decision.scale);
  assert.ok(updated[14].scale < decision.scale);
  const truncated = blendStudy(fixture(values.slice(0, 14)), [0]);
  assert.deepEqual(truncated.points, points.slice(0, 14));
  const earlyChange = blendStudy(fixture([-11, ...values.slice(1)]), [0]);
  assert.notEqual(earlyChange.points[13].sd, decision.sd);
  close(earlyChange.points[14].sd, decision.sd);
});

test("duplicate picks keep both votes, and initial capital participates in drawdown", () => {
  const result = blendStudy(fixture([-9, 18]), [2, 0, 1]);
  const p = result.points[0];
  assert.deepEqual(p.picks, [4, 3, 3]);
  assert.equal(p.holdings.length, 2);
  const concentrated = p.holdings.find(h => h.asset === 3);
  assert.equal(concentrated.count, 2);
  close(concentrated.exposure, 25 * 2 / 3);
  close(p.blendRound, -3);
  close(p.blend, -3);
  close(p.basket, 1);
  close(result.blend.draw, -3);
  close(result.blend.result, compound([-3, 6]));
  close(result.blend.exposure, 25);
  assert.deepEqual(result.scaled, result.blend);
});

test("constant low risk never increases stake, and all losses stay on tape", () => {
  const result = blendStudy(fixture(Array(18).fill(-0.4)), [0, 1]);
  assert.equal(result.points.length, 18);
  assert.ok(result.points.every(p => p.scale === 1 && p.exposure === 25));
  close(result.points.at(-1).sd, 0);
  close(result.scaled.result, compound(Array(18).fill(-0.4)));
  close(result.scaled.draw, result.scaled.result);
  close(result.vsMatched, 0);
});

test("official net tapes use percentage returns at a quarter stake and charge each side once", () => {
  for (const source of [archive.weekly, archive.fed]) {
    for (const bps of [0, 10, 25]) {
      const selected = [0, 2, 4], cost = bps / 10000;
      const net = r => 25 * ((1 + r / 100) * (1 - cost) / (1 + cost) - 1);
      const { points } = blendStudy(source, selected, bps);
      points.forEach((p, i) => {
        const row = source.rows[i];
        const gross = selected.reduce((sum, j) => sum + row.returns[row.picks[j]], 0) / selected.length;
        close(p.blendRound, net(gross), 0.000002);
        close(p.basketRound, net(row.equal), 0.000002);
        assert.ok(p.lastLearned === null || p.lastLearned < p.date);
        assert.equal(p.lastLearned, row.lastLearned);
        assert.equal(p.learned, row.learned);
      });
    }
  }
});

test("single rules and equal basket reproduce all official schedules, costs and periods", () => {
  for (const source of [archive.weekly, archive.fed]) {
    for (const { bps, books } of source.tests) {
      for (const period of [0, 1, 2]) {
        for (let rule = 0; rule < 5; rule++) {
          const result = blendStudy(source, [rule], bps, period);
          for (const [key, index] of [["blend", rule], ["basket", 5]]) {
            const expected = books[index].summaries[period];
            close(result[key].result, expected.result, 0.0000051);
            close(result[key].draw, expected.draw, 0.0000051);
            close(result[key].equity, expected.equity, 0.0051);
            close(result.points.at(-1)[key], result[key].result);
          }
        }
      }
    }
  }
});

test("decision period resets balances only and exposure controls use the displayed period", () => {
  const selected = [0, 3, 4];
  for (const source of [archive.weekly, archive.fed]) {
    const full = blendStudy(source, selected);
    const later = blendStudy(source, selected, 10, 2);
    const expected = full.points.filter(p => p.date >= "2024-01-01");
    assert.deepEqual(later.points.map(p => p.scale), expected.map(p => p.scale));
    assert.equal(later.points[0].learned, 12);
    close(later.points[0].scaled, later.points[0].scaledRound);
    const meanScale = expected.reduce((sum, p) => sum + p.scale, 0) / expected.length;
    close(later.scaled.exposure, 25 * meanScale);
    close(later.matched.exposure, later.scaled.exposure);
    close(later.scaledBasket.result, compound(expected.map(p => p.basketRound * p.scale)));
    close(later.matched.result, compound(expected.map(p => p.blendRound * meanScale)));
    close(later.vsMatched, later.scaled.result - later.matched.result);
    close(later.vsBlend, later.scaled.result - later.blend.result);
    for (const p of later.points) close(p.holdings.reduce((n, h) => n + h.exposure, 0), p.exposure);
  }
});

test("reject empty or repeated rule choices, unknown controls and incomplete tapes", () => {
  const source = fixture([1, -2]);
  for (const ids of [[], [0, 0], [-1], [5], [1.5]]) assert.throws(() => blendStudy(source, ids));
  assert.throws(() => blendStudy(source, [0], 12));
  assert.throws(() => blendStudy(source, [0], 10, 3));
  source.tests[0].books[1].tape[1][0] = null;
  assert.throws(() => blendStudy(source, [0, 1]), /Missing net account return/);
  source.tests[0].books[0].tape.pop();
  assert.throws(() => blendStudy(source, [0]));
});
