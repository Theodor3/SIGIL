import { test } from "node:test";
import assert from "node:assert/strict";
import { challenge, contenders } from "../src/components/QuantTerminal/challenge.ts";
import { defaults, simulate } from "../src/components/QuantTerminal/simulation.ts";

const dates = Array.from({ length: 700 }, (_, i) =>
  new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10));
const history = n => Array.from({ length: n }, (_, i) => 100 + 2 * Math.sin(i / 3) + .05 * i);
const run = (closes, horizon = 5) => challenge(dates.slice(0, closes.length), closes, horizon);
const close = (x, y, tolerance = 1e-10) =>
  assert.ok(Math.abs(x - y) < tolerance, `Expected ${x} near ${y}`);

test("one forecast needs 252 returns and one complete future horizon", () => {
  const short = run(history(282), 30);
  assert.equal(short.required, 283);
  assert.equal(short.available, 0);
  assert.equal(short.scores, null);
  assert.deepEqual(short.rows, []);
  const result = run(history(283), 30);
  assert.equal(result.available, 1);
  assert.equal(result.rows[0].date, dates[252]);
  assert.equal(result.rows[0].endDate, dates[282]);
  assert.equal(result.skipped, 0);
  assert.deepEqual(Object.keys(result.scores), [...contenders]);
  assert.equal(run(history(312), 60).scores, null);
  assert.equal(run(history(313), 60).rows.length, 1);
});

test("future prices cannot enter forecasts, and observations before the training window expire", () => {
  const prices = history(268);
  const a = run(prices), changed = prices.slice();
  for (let i = 253; i < changed.length; i++) changed[i] *= 1.07;
  const b = run(changed);
  assert.deepEqual(b.rows[0].predictions, a.rows[0].predictions);
  assert.notEqual(b.rows[0].actual, a.rows[0].actual);
  assert.notEqual(b.rows[1].vol, a.rows[1].vol);
  const old = prices.slice();
  for (let i = 0; i < 5; i++) old[i] = 200;
  assert.deepEqual(run(old).rows.slice(1), a.rows.slice(1));
});

test("the last 48 folds remain anchored when a complete or partial window is appended", () => {
  const before = run(history(493)), partial = run(history(497)), after = run(history(498));
  assert.equal(before.available, 48);
  assert.deepEqual(partial, before);
  assert.equal(after.available, 49);
  assert.equal(after.rows.length, 48);
  assert.equal(after.rows[0].startIndex, 257);
  assert.deepEqual(before.rows.slice(1), after.rows.slice(0, -1));
  for (let i = 1; i < 48; i++) assert.equal(after.rows[i - 1].endDate, after.rows[i].date);
});

test("exact block quantiles, asymmetric pinball losses and trailing calibration", () => {
  // 248 past five-session returns, split evenly between +10% and -1/11.
  const prices = Array.from({ length: 258 }, (_, i) => i % 2 ? 110 : 100);
  prices[257] = 105;
  const { rows: [row], scores } = run(prices);
  const p05 = -1 / 11, p50 = (.10 - 1 / 11) / 2, p95 = .10;
  const hist = row.predictions.historical;
  close(hist.p05, p05);
  close(hist.p50, p50);
  close(hist.p95, p95);
  close(row.actual, .05);
  close(row.vol, Math.log(1.1) * 16);
  close(row.meanLevel, 100 * Math.pow(1.1, 31 / 63));
  close(scores.historical.pinballBps, 10_000 / 3 * (
    .05 * (.05 - p05) + .5 * (.05 - p50) + .05 * (p95 - .05)
  ));
  close(scores.historical.medianAEbps, 10_000 * (.05 - p50));
  assert.equal(scores.historical.coverage, 1);
  assert.equal(scores.flat.coverage, 0);
  close(scores.flat.pinballBps, 250);
});

test("median absolute error is the median over folds, flat forecasts include a tie", () => {
  const prices = Array(268).fill(100);
  prices[262] = 101;
  prices[267] = 101 * .95;
  const result = run(prices);
  close(result.scores.flat.coverage, 1 / 3);
  close(result.scores.flat.pinballBps, 100);
  close(result.scores.flat.medianAEbps, 100);
  const flat = run(Array(258).fill(100));
  for (const key of ["gbm", "ou", "heston", "flat", "historical"]) {
    assert.deepEqual(flat.scores[key], { pinballBps: 0, coverage: 1, medianAEbps: 0 });
  }
});

test("each model uses its fixed scenario at the origin, without user drift or shocks", () => {
  const prices = history(263), spot = prices[252];
  const { paths, rows: [row] } = run(prices, 10);
  assert.equal(paths, 1536);
  assert.equal(row.seed, Number(dates[252].replaceAll("-", "")));
  for (const model of ["gbm", "ou", "heston", "merton"]) {
    const band = simulate({
      ...defaults(spot), paths, sessions: 10, model, seed: row.seed, vol: row.vol,
      longVol: row.vol, meanLevel: row.meanLevel, costBps: 0,
    }).bands[10];
    for (const q of ["p05", "p50", "p95"]) close(row.predictions[model][q], band[q] / spot - 1);
  }
});

test("unsupported volatility omits the same fold for all models without shifting the grid", () => {
  const prices = Array(263).fill(100);
  prices[189] = 10;
  const first = run(prices.slice(0, 258));
  assert.equal(first.available, 1);
  assert.equal(first.skipped, 1);
  assert.equal(first.scores, null);
  const next = run(prices);
  assert.equal(next.skipped, 1);
  assert.equal(next.rows.length, 1);
  assert.equal(next.rows[0].startIndex, 257);
  assert.equal(next.rows[0].vol, 0);
});

test("malformed inputs are not silently counted as insufficient history", () => {
  for (const h of [4, 5.5, 61, NaN, Infinity]) assert.throws(() => run([], h), /horizon/);
  for (const bad of [0, -1, NaN, Infinity]) assert.throws(() => run([bad]), /positive/);
  assert.throws(() => challenge([], [100], 5), /match/);
  assert.throws(() => challenge(["2025-02-29"], [100], 5), /dates/);
  assert.throws(() => challenge([dates[0], dates[0]], [100, 99], 5), /increasing/);
  assert.throws(() => challenge([dates[1], dates[0]], [100, 99], 5), /increasing/);
});
