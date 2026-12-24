import assert from "node:assert/strict";
import test from "node:test";
import crop from "../src/data/cornReplay.json" with { type: "json" };
import tape from "../src/data/crossReplay.json" with { type: "json" };
import { joinMarket, marketComparison, marketEvents, marketSummary } from "../src/components/CropChain/market.ts";

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, String(actual));

test("all 88 USDA targets match a unique later price window even when prices arrive out of order", () => {
  assert.equal(marketEvents.length, 88);
  assert.equal(tape.skips.length, 0);
  assert.deepEqual(joinMarket(crop.rows, tape.cropEvents.slice().reverse()), marketEvents);
  const first = marketEvents.find(e => e.targetWeek === "2024-05-12");
  assert.deepEqual([first.asOf, first.predicted, first.actual, first.release, first.entry, first.exit, first.slow],
    ["2024-05-06", 59, 49, "2024-05-13", "2024-05-14", "2024-05-17", true]);
  near(first.CORN, -268.32839);
  const second = marketEvents.find(e => e.targetWeek === "2024-05-19");
  assert.deepEqual([second.predicted, second.actual, second.release, second.entry, second.exit, second.slow],
    [65, 70, "2024-05-20", "2024-05-21", "2024-05-24", false]);
  near(second.CORN, 117.18739);
  assert.equal(marketEvents.some(e => e.targetWeek === "2024-05-13"), false);
});

test("reject duplicate, mistimed, inconsistent, missing and overlapping reports or fund windows", () => {
  const [r, next] = crop.rows;
  const [w, second] = tape.cropEvents;
  const reject = (reports, windows) => assert.deepEqual(joinMarket(reports, windows), []);
  reject([r, r], [w, second]);
  reject([r, next], [w, w]);
  reject([r], []);
  reject([r], [{...w, release:r.targetWeek}]);
  reject([{...r, asOf:r.targetWeek}], [w]);
  reject([{...r, week:"2017-04-02"}], [w]);
  reject([{...r, targetWeek:"2017-04-31"}], [w]);
  reject([r], [{...w, entry:w.release}]);
  reject([r], [{...w, entry:"2017-04-24", exit:"2017-04-27"}]);
  reject([r], [{...w, exit:w.entry}]);
  reject([r], [{...w, slow:false}]);
  reject([r], [{...w, surprise:99}]);
  reject([r], [{...w, SPY:NaN}]);
  reject([r, next], [{...w, exit:second.exit}, second]);
});

test("the slow screen depends only on the report and prior forecast, with ties in cash", () => {
  const altered = tape.cropEvents.map(w => ({ ...w, CORN: 500, DBA: -400, SPY: 100 }));
  const matched = joinMarket(crop.rows, altered);
  assert.deepEqual(matched.map(e => e.slow), crop.rows.map(r => r.actual < r.predicted));
  const ties = matched.filter(e => e.actual === e.predicted);
  assert.ok(ties.length > 0);
  const cash = marketSummary(ties, 25);
  assert.equal(cash.trades, 0);
  assert.equal(cash.CORN, null);
  assert.equal(cash.withCash, 0);
  assert.equal(cash.everyReport, 475);
  assert.equal(marketSummary([], 10).withCash, null);
});

test("both round-trip costs reproduce the archived all-report results with zero earned on idle cash", () => {
  for (const fee of [10, 25]) {
    const summary = marketSummary(marketEvents, fee);
    const reference = tape.cropResults[fee];
    assert.equal(summary.trades, reference["Slow weeks"].trades);
    assert.equal(summary.wins, reference["Slow weeks"].hit);
    assert.equal(+summary.withCash.toFixed(3), reference["Slow weeks"].meanBp);
    assert.equal(+summary.everyReport.toFixed(3), reference["All reports"].meanBp);
    for (const ticker of ["DBA", "SPY"]) {
      const perReport = summary[ticker] * summary.trades / summary.reports;
      assert.equal(+perReport.toFixed(3), reference[ticker + " on slow weeks"].meanBp);
    }
  }
});

test("the later shortfall result is negative and waiting trailed the simple timing baseline in both periods", () => {
  const {early, late, spanning, seasons} = marketComparison(marketEvents, 10);
  assert.equal(spanning, 0);
  assert.deepEqual([early.reports, early.trades, early.wins], [51, 22, 14]);
  assert.deepEqual([late.reports, late.trades, late.wins], [37, 16, 2]);
  assert.equal(seasons.length, 10);
  assert.equal(seasons.reduce((sum, s) => sum + s.trades, 0), 38);
  near(early.CORN, 44.447829090909096);
  near(late.CORN, -149.63054375);
  near(late.DBA, -45.272618125);
  near(late.SPY, 60.980120625);
  const stress = marketComparison(marketEvents, 25);
  near(stress.late.CORN, late.CORN - 15);
  near(stress.late.withCash, late.withCash - 15 * 16 / 37);
  for (const p of [early, late, stress.early, stress.late]) assert.ok(p.withCash < p.everyReport);
  const overlap = marketComparison([{...marketEvents[0], release:"2022-12-30", entry:"2023-01-03", exit:"2023-01-06"}], 10);
  assert.deepEqual([overlap.early.trades, overlap.late.trades, overlap.spanning], [0, 0, 1]);
  assert.deepEqual(overlap.seasons, []);
});
