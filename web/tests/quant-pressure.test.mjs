import assert from "node:assert/strict";
import test from "node:test";
import { parseBookCsv, syntheticBook } from "../src/components/QuantTerminal/book.ts";
import { pressureStudy } from "../src/components/QuantTerminal/pressure.ts";

const quote = (bid, ask, bidSize = 60, askSize = 40) => ({
  bids: [{ price: bid, size: bidSize }], asks: [{ price: ask, size: askSize }],
  time: "0", kind: "quote", trade: null,
});
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);
const study = rows => pressureStudy(rows, rows.length - 1, 1);

test("one share crosses both spreads, with opposite signs for the two directions", () => {
  const events = parseBookCsv(["time,bid,bidSize,ask,askSize",
    "0,99,60,101,40", "1,102,40,106,60", "2,98,40,102,60", "3,97.5,60,98.5,40"].join("\n"));
  const { earlier, later, all } = study(events);
  assert.equal(all.n, 2);
  assert.equal(all.signals, 2);
  assert.equal(all.hits, 2);
  close(earlier.grossBps, 400);
  close(earlier.costBps, 300);
  close(earlier.netBps, 100); // 102 bid on exit − 101 offer on entry
  close(later.grossBps, 200);
  close(later.costBps, 250);
  close(later.netBps, -50); // 98 bid on entry − 98.50 offer on cover
  close(all.netBps, 25);
  close(all.bins[1].moveBps, -200);
  close(all.bins[3].moveBps, 400);
});

test("fixed bins assign boundary ties outward and count flat signals without credit", () => {
  const rows = [0, 20, 21, 40, 41, 50, 59, 60, 79, 80, 100]
    .map(n => quote(99, 101, n || 1, (100 - n) || 1));
  rows.push(quote(99, 101));
  const { all } = study(rows.concat(rows));
  assert.deepEqual(all.bins.map(b => b.n), [4, 4, 6, 4, 4]);
  assert.ok(all.bins.every(b => b.n === b.flat && b.moveBps === 0));
  assert.equal(all.flat, 22);
  assert.equal(all.signals, 16);
  assert.equal(all.signalFlat, 16);
  assert.equal(all.hits, 0);
  close(all.grossBps, 0);
  close(all.netBps, -200);
});

test("neutral and empty samples preserve unavailable estimates", () => {
  const row = quote(0.1, 0.2, 1, 1);
  const empty = study([row]).all;
  assert.equal(empty.n, 0);
  assert.ok(empty.bins.every(b => b.n === 0 && b.moveBps === null));
  const neutral = study([row, row, row, quote(0.12, 0.18)]).all;
  assert.equal(neutral.n, 2);
  assert.equal(neutral.flat, 2); // same midpoint despite floating point representation
  for (const s of [empty, neutral]) {
    assert.equal(s.signals, 0);
    assert.equal(s.grossBps, null);
    assert.equal(s.costBps, null);
    assert.equal(s.netBps, null);
  }
});

test("the split excludes the discontinuity and each return interval is counted once", () => {
  for (const horizon of [1, 5, 10]) {
    const end = 4 * horizon + 3, split = Math.floor(end / 2);
    const rows = Array.from({ length: end }, (_, i) => i < split ? quote(9, 11) : quote(999, 1001));
    const result = pressureStudy(rows, end - 1, horizon);
    assert.equal(result.split, split);
    assert.equal(result.earlier.n, 2);
    assert.equal(result.later.n, Math.floor((end - split - 1) / horizon));
    assert.equal(result.all.n, result.earlier.n + result.later.n);
    assert.equal(result.all.flat, result.all.n);
    close(result.all.grossBps, 0);
    close(result.all.netBps, -(2000 * result.earlier.n + 20 * result.later.n) / result.all.n);
  }
});

test("future data cannot affect a visible sample or reclassify an entry", () => {
  const rows = syntheticBook(47);
  const guarded = new Proxy(rows, {
    get(target, key) {
      if (Number(key) > 78) assert.fail("Read beyond the cursor");
      return target[key];
    },
  });
  for (const horizon of [1, 5, 10]) {
    const observed = pressureStudy(guarded, 78, horizon);
    assert.deepEqual(observed, pressureStudy(rows.slice(0, 79), 78, horizon));
    const changed = rows.slice();
    changed.fill(quote(500, 505), observed.split);
    assert.deepEqual(observed.earlier, pressureStudy(changed, 78, horizon).earlier);
  }
  const entry = quote(99, 101, 80, 20);
  const first = study([entry, quote(101, 103, 10, 90), entry, entry]).earlier;
  const second = study([entry, quote(101, 103, 90, 10), entry, entry]).earlier;
  assert.deepEqual(first, second);
  assert.equal(first.bins[4].n, 1);
  assert.throws(() => pressureStudy(rows, -1), RangeError);
  assert.throws(() => pressureStudy(rows, rows.length), RangeError);
  assert.throws(() => pressureStudy(rows, 100, 0), RangeError);
});
