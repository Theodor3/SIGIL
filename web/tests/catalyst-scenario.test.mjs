import test from "node:test";
import assert from "node:assert/strict";
import { scenario } from "../src/components/Catalyst/scenario.ts";
import example from "../src/components/OptionScenarios/example.json" with { type:"json" };
import report from "../src/components/OptionScenarios/quantlib-example.json" with { type:"json" };

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`);
}

test("the bundled QuantLib grid agrees on entry, buyback and short-call P&L for all 18 cases", () => {
  assert.equal(report.scope, "hypothetical");
  assert.deepEqual(report.inputs, example);
  assert.equal(new Set(report.scenarios.map(r => [r.spot_shock_pct, r.volatility_pct].join("/"))).size, 18);
  for (const row of report.scenarios) {
    const result = scenario(row.spot_shock_pct, row.volatility_pct);
    assert.equal(result.ok, true);
    close(result.premium, report.base.call.mark);
    close(result.buyback, row.positions.call.mark);
    close(result.exitSpot, row.spot_usd);
    close(result.stock, (row.spot_usd - example.spot_usd) * 100);
    close(result.covered, result.stock - row.positions.call.pnl);
  }
});

test("one day into the 30-day call, IV falls from 50% to 25%", () => {
  for (const [move, shares, covered] of [[-10, -1000, -434.89], [2, 200, 372.77], [10, 1000, 528.08]]) {
    const r = scenario(move, 25);
    assert.equal(r.ok, true);
    assert.equal(r.committed, 10_000);
    assert.equal(r.residual, 0);
    assert.equal(r.cash, 0);
    assert.equal(r.stock, shares);
    assert.equal(Number(r.covered.toFixed(2)), covered);
  }
});

test("a flat stock can still produce time decay or a loss when exit IV rises", () => {
  assert.equal(scenario(-0, 50).stock, 0);
  assert.ok(scenario(0, 50).covered > 0);
  assert.ok(scenario(0, 75).covered < 0);
  const between = scenario(1.75, 42.5);
  assert.equal(between.stock, 175);
  assert.ok(between.buyback > scenario(1.75, 42).buyback);
  assert.ok(between.buyback < scenario(1.75, 43).buyback);
});

test("idle cash, extra shares and multiple covered calls reconcile to the same starting balance", () => {
  const one = scenario(2, 25);
  const extra = scenario(2, 25, 26_000, 250, 2);
  assert.equal(extra.ok, true);
  assert.equal(extra.residual, 1_000);
  assert.equal(extra.committed, 25_000);
  close(extra.premium, 2 * one.premium);
  close(extra.buyback, 2 * one.buyback);
  close(extra.stock, 500);
  close(extra.covered, 2 * one.covered + 100);
  close(26_000 + extra.covered, extra.residual + 250 * extra.exitSpot + extra.premium - extra.buyback);
});

test("no fill when cash is insufficient before premium, coverage is incomplete or a leg is empty", () => {
  for (const args of [[9_999.99], [0], [10_000, 99], [25_000, 199, 2], [10_000, 0], [10_000, 100, 0]]) {
    const r = scenario(2, 25, ...args);
    assert.equal(r.ok, false);
    assert.ok(r.reason);
    assert.equal("covered" in r, false);
  }
});

test("reject malformed values, non-integer positions and inputs outside the fixed pricing range", () => {
  for (let i = 0; i < 5; i++) {
    for (const value of [NaN, Infinity, -Infinity, null, "100"]) {
      const args = [2, 25, 10_000, 100, 1];
      args[i] = value;
      assert.equal(scenario(...args).ok, false);
    }
  }
  for (const args of [[-10.01, 25], [10.01, 25], [0, 24.99], [0, 75.01], [0, 25, -1],
    [0, 25, 20_000, 110.5], [0, 25, 20_000, 200, 1.5], [0, 25, 10_000, 100, -1],
    [0, 25, Number.MAX_SAFE_INTEGER]]) assert.equal(scenario(...args).ok, false);
});
