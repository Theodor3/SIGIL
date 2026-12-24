import test from "node:test";
import assert from "node:assert/strict";
import { companies, cornPerBushel, mealPerTon, eggFeedCost } from "../src/components/CropChain/company.ts";

test("all three fiscal 2023 exposure records were filed before May 2024", () => {
  assert.deepEqual(companies.map(c => [c.ticker, c.filed]), [
    ["CALM", "2023-07-25"], ["PPC", "2024-02-27"], ["TSN", "2023-11-13"],
  ]);
  for (const company of companies) {
    assert.ok(company.yearEnd < company.filed && company.filed < "2024-05-01");
    const url = new URL(company.url);
    assert.equal(url.origin, "https://www.sec.gov");
    assert.ok(url.pathname.startsWith("/Archives/edgar/data/"));
    assert.ok(url.pathname.includes(company.yearEnd.replaceAll("-", "")));
    assert.match(company.section, /7A/);
  }
});

test("every disclosed meal-by-corn cell moves one cent per step around the FY2023 actual cost", () => {
  assert.deepEqual(cornPerBushel, [-0.84, -0.56, -0.28, 0, 0.28, 0.56, 0.84]);
  assert.deepEqual(mealPerTon, [-76.5, -51, -25.5, 0, 25.5, 51, 76.5]);
  for (const [i, corn] of cornPerBushel.entries()) {
    for (const [j, meal] of mealPerTon.entries()) {
      const delta = i + j - 6;
      assert.deepEqual(eggFeedCost(corn, meal), {
        base: 0.676, dollars: (676 + delta * 10) / 1000, changeCents: delta,
      });
    }
  }
});

test("a one-step rise in corn and a one-step fall in meal cancel at filed precision", () => {
  assert.equal(eggFeedCost(0.28, 0).dollars, 0.686);
  assert.equal(eggFeedCost(0.28, -25.50).dollars, eggFeedCost(0, 0).dollars);
  assert.equal(eggFeedCost(-0.84, -76.50).dollars, 0.616);
  assert.equal(eggFeedCost(0.84, 76.50).dollars, 0.736);
});

test("price changes outside the disclosure, swapped units and missing inputs fail closed", () => {
  for (const [corn, meal] of [[0.1, 0], [1.12, 0], [25.5, 0.28], [null, 0], [0, NaN], [0, Infinity]]) {
    assert.throws(() => eggFeedCost(corn, meal), RangeError);
  }
});
