import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blendStudy } from "../src/components/QuantTerminal/blend.ts";
import { regimeStudy } from "../src/components/QuantTerminal/regime.ts";

const archive = JSON.parse(readFileSync(new URL("../src/components/Markets/books.json", import.meta.url), "utf8"));
const all = [0, 1, 2, 3, 4];
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + " vs " + y);
const round = (sd, blendRound, basketRound = 0) => ({
  date: "2023-11-01", exit: "2023-11-09", lastLearned: "2023-10-31",
  learned: 12, sd, blendRound, basketRound,
});

test("classify using prior SD only, include exactly 1% in low, and distinguish magnitude from gap", () => {
  const rows = [round(1, 2, 0.5), round(0, -2, 0.5), round(1.000001, 0.25, -0.25)];
  const s = regimeStudy(rows);
  assert.deepEqual(s.low, { n: 2, gapBp: -50, moveBp: 200, small: true });
  assert.deepEqual(s.high, { n: 1, gapBp: 50, moveBp: 25, small: true });
  const revised = regimeStudy(rows.map(p => ({ ...p, blendRound: -10 * p.blendRound })));
  assert.equal(revised.low.n, s.low.n);
  assert.equal(revised.high.n, s.high.n);
  close(revised.low.moveBp, 2000);
});

test("warm-up, missing observations and decision-day exits cannot create a group", () => {
  const s = regimeStudy([
    { ...round(null, 2), learned: 11 }, round(null, 5), round(NaN, 1), round(2, NaN),
    { ...round(2, 1), lastLearned: "2023-11-01" }, round(1, 1, Infinity),
  ]);
  assert.equal(s.warmup, 1);
  assert.equal(s.unavailable, 5);
  assert.deepEqual(s.low, { n: 0, gapBp: null, moveBp: null, small: false });
  assert.deepEqual(s.high, s.low);
  assert.equal(regimeStudy([]).low.gapBp, null);
  const stable = regimeStudy(Array.from({ length: 10 }, () => round(0, 0)));
  assert.deepEqual(stable.low, { n: 10, gapBp: 0, moveBp: 0, small: false });
  assert.equal(stable.high.n, 0);
});

test("cutoff requires an earlier realized exit or later decision and retains spanning trades only in aggregate", () => {
  const result = regimeStudy([round(2, 1), { ...round(2, 9), exit: "2024-01-01" },
    { ...round(2, -1), date: "2024-01-01", exit: "2024-01-09" }]);
  assert.equal(result.spanning, 1);
  assert.equal(result.bothEras, true);
  assert.equal(result.earlier.high.gapBp, 100);
  assert.equal(result.later.high.gapBp, -100);
  assert.equal(result.high.gapBp, 300);
});

test("weekly 10 bp replay uses the next fixed-stake return, before any risk cut", () => {
  const { points } = blendStudy(archive.weekly, all, 10);
  const result = regimeStudy(points);
  assert.equal(result.warmup, 13);
  assert.equal(result.unavailable, 0);
  assert.equal(result.spanning, 2);
  assert.equal(result.low.n, 154);
  assert.equal(result.high.n, 82);
  close(result.low.gapBp, -5.9627892865);
  close(result.high.gapBp, -1.8875950348);
  close(result.low.moveBp, 67.7000928643);
  close(result.high.moveBp, 85.1152575859);
  close(result.earlier.high.gapBp, -13.1273569849);
  close(result.later.high.gapBp, 10.5049630127);
  assert.deepEqual(regimeStudy(blendStudy(archive.weekly, all, 10, 2).points).high, result.later.high);
});

test("Fed fixed mix has no high-volatility sample and just four earlier low-volatility decisions", () => {
  const s = regimeStudy(blendStudy(archive.fed, all, 10).points);
  assert.equal(s.warmup, 12);
  assert.equal(s.high.n, 0);
  assert.equal(s.low.n, 20);
  assert.equal(s.earlier.low.n, 4);
  assert.equal(s.earlier.low.small, true);
  assert.equal(s.later.low.n, 16);
});
