import test from "node:test";
import assert from "node:assert/strict";
import { parseBookCsv, syntheticBook } from "../src/components/QuantTerminal/book.ts";
import { flowStudy, upProbability } from "../src/components/QuantTerminal/flow.ts";

const quote = (mid, bidSize = 50) => ({
  time: "0", bids: [{ price: mid - 1, size: bidSize }], asks: [{ price: mid + 1, size: 100 - bidSize }],
  kind: "quote", trade: null,
});
const study = rows => flowStudy(rows, rows.length - 1);
const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, a + " vs " + b);

test("flat stretches produce just one label from the original snapshot, including at the split", () => {
  const rows = [quote(100, 75), quote(100, 30), quote(101, 25), quote(101), quote(100, 70), quote(100),
    quote(100), quote(102, 75), quote(102, 10), quote(103, 25), quote(102, 80), quote(102, 30)];
  const result = study(rows);
  assert.equal(result.split, 6);
  assert.equal(result.trainN, 2);
  assert.equal(result.testN, 2);
  assert.equal(result.anchor, 10);
  near(result.imbalance, 0.6);
  near(result.model.base, 0.5);
  assert.ok(result.model.slope > 0);
  const p = upProbability(result.model, 0.5);
  near(upProbability(result.model, -0.5), 1 - p);
  // At the optimum the summed slope residual plus unit ridge penalty vanishes.
  near(result.model.slope, 1 - p);
  near(result.scores.model, (1 - p) ** 2);
  near(result.scores.base, 0.25);
  near(result.scores.gap, result.scores.model - 0.25);
  rows[1] = quote(100, 1);
  rows[6] = quote(100, 99);
  rows[8] = quote(102, 95);
  rows[11] = quote(102, 99);
  assert.deepEqual(study(rows), result);
});

test("a move at the boundary is excluded while the first post-change snapshot can predict the next", () => {
  const first = [quote(100, 90), quote(101, 10), quote(100), quote(100)];
  const positive = [quote(105, 90), quote(106, 10), quote(105, 90), quote(106)];
  const negative = [quote(95, 90), quote(94, 10), quote(95, 90), quote(94)];
  const a = study(first.concat(positive)), b = study(first.concat(negative));
  assert.equal(a.trainN, 2);
  assert.equal(a.testN, 3);
  assert.deepEqual(a.model, b.model);
  assert.ok(a.scores.gap < 0);
  assert.ok(b.scores.gap > 0);
});

test("base rate adds one outcome per direction using only first-half changes", () => {
  const rows = [quote(99, 75), quote(100, 75), quote(101, 25), quote(100),
    quote(102), quote(101), quote(100), quote(99)];
  const result = study(rows);
  assert.equal(result.trainN, 3);
  near(result.model.base, 3 / 5);
  near(result.scores.base, (3 / 5) ** 2);
  assert.ok(result.scores.model > 0 && result.scores.model < 1);
});

test("no future reads or retrospective fit changes for a visible prefix", () => {
  const tape = syntheticBook(48.75);
  const index = 112;
  const guarded = new Proxy(tape, { get(rows, key) {
    if (Number(key) > index) assert.fail("Read beyond replay cursor");
    return rows[key];
  } });
  const result = flowStudy(guarded, index);
  assert.deepEqual(result, study(tape.slice(0, index + 1)));
  assert.equal(result.trainN, 9);
  assert.equal(result.testN, 19);
  assert.ok(Number.isFinite(result.scores.gap));
  const altered = tape.map((e, i) => i < result.split ? e : quote(100 + i, 98));
  assert.deepEqual(flowStudy(altered, index).model, result.model);
});

test("insufficient samples and a single training direction give no invented score", () => {
  const empty = study([quote(100)]);
  assert.equal(empty.scores, null);
  assert.equal(empty.model, null);
  const flat = parseBookCsv("time,bid,bidSize,ask,askSize\n0,0.1,3,0.2,7\n1,0.12,55,0.18,45\n2,0.1,5,0.2,5\n3,0.1,5,0.2,6");
  assert.equal(study(flat).anchor, 0);
  const rising = study(Array.from({ length: 50 }, (_, i) => quote(50 + i, i + 1)));
  assert.equal(rising.model, null);
  assert.equal(rising.scores, null);
  const noVariation = study(Array.from({ length: 20 }, (_, i) => quote(50 + i % 2)));
  assert.equal(noVariation.model, null);
  const pending = study([quote(100, 90), quote(101, 10), quote(100), quote(101), quote(101), quote(101)]);
  assert.ok(pending.model);
  assert.equal(pending.scores, null);
  assert.throws(() => flowStudy([], 0), RangeError);
  assert.throws(() => flowStudy(flat, -1), RangeError);
});

test("separated outcomes remain finite with 5,000 consecutive changes", () => {
  const rows = Array.from({ length: 5000 }, (_, i) => i % 2 ? quote(101, 1) : quote(100, 99));
  const { model, scores, trainN, testN } = study(rows);
  assert.equal(trainN, 2499);
  assert.equal(testN, 2499);
  assert.ok(Number.isFinite(model.slope));
  assert.ok(upProbability(model, 0.98) < 1);
  assert.ok(scores.model > 0 && scores.model < scores.base);
});
