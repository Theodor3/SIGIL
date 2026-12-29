import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, simulate } from "../src/components/QuantTerminal/simulation.ts";

const run = (options = {}) => simulate({ ...defaults(100), ...options });
const close = (actual, expected, tolerance = 1e-10) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} outside ${expected} ± ${tolerance}`);

test("unchanged seed reproduces paths and summaries, changing seed alters them", () => {
  const config = { paths: 400, model: "merton", jumpRate: 10, seed: 0 };
  const original = run(config);
  assert.deepEqual(original, run(config));
  assert.notDeepEqual(original.samples, run({ ...config, seed: 1 }).samples);
});

test("GBM agrees with analytical mean, median, tails and sampling error", () => {
  const r = run({ drift: .07, vol: .32, sessions: 30, paths: 100_000 });
  const t = 30 / 252, mu = (.07 - .5 * .32 ** 2) * t, sigma = .32 * Math.sqrt(t);
  const expected = 100 * Math.exp(.07 * t);
  const se = expected * Math.sqrt(Math.expm1(sigma ** 2) / 100_000);
  close(r.mean, expected, 5 * se);
  close(r.meanSE, se, .02 * se);
  const last = r.bands.at(-1);
  close(last.p50, 100 * Math.exp(mu), .25);
  close(last.p05, 100 * Math.exp(mu - 1.644854 * sigma), .4);
  close(last.p95, 100 * Math.exp(mu + 1.644854 * sigma), .4);
  close(r.profitSE, Math.sqrt(r.probProfit * (1 - r.probProfit) / 100_000));
});

test("exact log-OU transition and subsequent reversion of a dated shock", () => {
  const options = { model: "ou", sessions: 20, kappa: 50, meanLevel: 120, drift: .9,
    shockStep: 10, logShock: Math.log(.8), barrier: 95 };
  const predictedLog = step => Math.log(1.2) * (1 - Math.exp(-50 * step / 252))
    + (step >= 10 ? options.logShock * Math.exp(-50 * (step - 10) / 252) : 0);
  const deterministic = run({ ...options, vol: 0, paths: 100 });
  for (const band of deterministic.bands) close(band.p50, 100 * Math.exp(predictedLog(band.step)));
  assert.equal(deterministic.probTouch, 1); // crossed on day 10, recovered by day 20
  assert.equal(deterministic.probAbove, 1);
  const stochastic = run({ ...options, vol: .8, paths: 40_000 });
  const variance = .8 ** 2 * (1 - Math.exp(-100 * 20 / 252)) / 100;
  close(stochastic.mean, 100 * Math.exp(predictedLog(20) + variance / 2), 5 * stochastic.meanSE);
  close(stochastic.bands.at(-1).p95, 100 * Math.exp(predictedLog(20) + 1.644854 * Math.sqrt(variance)), .6);
});

test("Merton compensates expected jumps and allows multiple arrivals per step", () => {
  const lambda = 90 / 252, jump = Math.log(1.1);
  const r = run({ model: "merton", paths: 100_000, sessions: 1, shockStep: 1,
    jumpRate: 90, jumpVol: 0, jumpMean: jump, vol: 0, target: 110 * Math.exp(-lambda * .1) });
  close(r.mean, 100, 5 * r.meanSE);
  close(r.probAbove, 1 - Math.exp(-lambda) * (1 + lambda), .004);
  const randomSize = run({ model: "merton", paths: 20_000, jumpRate: 12, jumpMean: -.07, jumpVol: .25 });
  close(randomSize.mean, 100, 5 * randomSize.meanSE);
});

test("Heston constant variance and Merton with no jumps recover GBM on the same shocks", () => {
  const options = { paths: 500, drift: .08, shockStep: 8, logShock: .06 };
  const basic = run(options);
  const variance = run({ ...options, model: "heston", volOfVol: 0 });
  const jump = run({ ...options, model: "merton", jumpRate: 0 });
  assert.deepEqual(jump, basic);
  for (let i = 0; i < 10; i++) basic.samples[i].forEach((x, step) => close(variance.samples[i][step], x));
});

test("full truncation keeps Heston paths finite with large variance shocks and perfect correlation", () => {
  for (const rho of [-1, 1]) {
    const r = run({ model: "heston", vol: .1, longVol: .15, volOfVol: 3, rho, sessions: 60 });
    assert.ok(r.samples.flat().every(x => Number.isFinite(x) && x > 0));
    close(r.mean, 100, 5 * r.meanSE);
    const { p05, p50, p95 } = r.bands.at(-1);
    assert.equal(Math.sign(p95 + p05 - 2 * p50), rho);
  }
});

test("date, barrier, target and round-trip costs remain distinct at equality", () => {
  const options = { target: 110, costBps: 1000, barrier: 100, vol: 0, logShock: Math.log(1.1), paths: 100 };
  const r = run(options);
  close(r.mean, 110);
  assert.equal(r.bands[4].p95, 100);
  close(r.bands[5].p05, 110);
  assert.equal(r.probAbove, 0);
  assert.equal(r.probProfit, 0);
  assert.equal(r.probTouch, 1);
  assert.equal(r.profitSE, 0);
  assert.equal(r.meanSE, 0);
  assert.deepEqual(r.histogram, [{ low: r.mean, high: r.mean, count: 100 }]);
  const cheaper = run({ ...options, costBps: 999, barrier: 99 });
  assert.equal(cheaper.probTouch, 0);
  assert.equal(cheaper.probProfit, 1);
  assert.equal(cheaper.probAbove, 0);
});

test("all four models retain a complete grid, histogram and paired catalyst effect", () => {
  for (const model of ["gbm", "ou", "merton", "heston"]) {
    const options = { model, paths: 1000, sessions: 10, shockStep: 3 };
    const a = run(options), b = run({ ...options, logShock: Math.log(.9) });
    assert.equal(a.samples.length, 10);
    assert.equal(a.bands.length, 11);
    for (const [i, path] of a.samples.entries()) {
      assert.equal(path.length, 11);
      assert.equal(path[0], 100);
      assert.deepEqual(path.slice(0, 3), b.samples[i].slice(0, 3));
      close(b.samples[i][3], path[3] * .9);
    }
    assert.equal(a.histogram.length, 32);
    assert.equal(a.histogram.reduce((total, bin) => total + bin.count, 0), options.paths);
    for (let i = 1; i < 32; i++) assert.equal(a.histogram[i].low, a.histogram[i - 1].high);
    for (const { p05, p25, p50, p75, p95 } of a.bands) {
      assert.ok(0 < p05 && p05 <= p25 && p25 <= p50 && p50 <= p75 && p75 <= p95);
    }
  }
});

test("reject malformed input before allocating work or presenting invalid numbers", () => {
  for (const [key, value] of Object.entries({
    model: "random", paths: 100001, sessions: 0, seed: 1.5, drift: NaN, spot: 0,
    target: -1, barrier: 100.1, costBps: -1, shockStep: 31, logShock: Infinity,
    vol: -.2, kappa: -1, meanLevel: 0, rho: 1.1, longVol: "1", volOfVol: -1,
    jumpRate: -1, jumpMean: 3, jumpVol: undefined,
  })) assert.throws(() => run({ [key]: value }), RangeError, key);
  assert.throws(() => run({ paths: 100, spot: Number.MAX_VALUE, vol: 0, drift: 1 }), /numeric range/);
});
