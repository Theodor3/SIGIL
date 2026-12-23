import assert from "node:assert/strict";
import test from "node:test";
import { arms, metrics, openingComparison } from "../src/lib/openingArchive.ts";

test("IBM uses both timestamp mappings across all 20 dates", () => {
  for (const cost of [10,25]) {
    const { cases } = openingComparison(cost, "mean_net_bp");
    assert.deepEqual(cases.map(r=>[r.mapping,r.daily.trades,r.green.trades,r.green_capped.trades,r.doubled]),
      [["start",20,15,15,5],["end",20,4,4,0]]);
    assert.deepEqual(cases.map(r=>r.greenGap), cost===10 ? [-8.18,-8.89] : [-4.43,3.11]);
    assert.deepEqual(cases[1].green,cases[1].green_capped);
    assert.equal(cases[0].daily.gross_units, cases[0].green_capped.gross_units);
  }
  assert.throws(()=>openingComparison(0, "mean_net_bp"),/Incomplete/);
});

test("IBM cost deltas reconcile to the number of units deployed", () => {
  const a = openingComparison(10, "mean_net_bp").cases;
  const b = openingComparison(25, "mean_net_bp").cases;
  assert.equal(a[0].green_capped.worst_day_bp,-515.53);
  assert.equal(a[0].green.worst_day_bp,-257.76);
  for (const [i,row] of a.entries()) {
    for (const arm of arms) {
      assert.ok(Math.abs(row[arm].mean_net_bp - b[i][arm].mean_net_bp - 15*row[arm].gross_units/20)<1e-8);
      assert.ok(row[arm].drawdown_bp <= row[arm].worst_day_bp);
    }
  }
});

test("chart domains include zero, preserve all downside and stay fixed across costs", () => {
  for (const metric of metrics) {
    const a = openingComparison(10, metric), b = openingComparison(25, metric);
    assert.deepEqual([a.min,a.max],[b.min,b.max]);
    assert.ok(a.min<=0 && a.max>=0 && a.min<a.max);
    for (const row of [...a.cases,...b.cases]) for(const arm of arms) {
      const value = row[arm][metric];
      assert.ok(a.position(value) >= 0 && a.position(value) <= 100);
      assert.equal(Math.sign(a.position(value) - a.position(0)),Math.sign(value));
    }
  }
});
