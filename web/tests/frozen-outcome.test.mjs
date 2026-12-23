import assert from "node:assert/strict";
import test from "node:test";
import { checkTape } from "../src/lib/equityTape.ts";
import { frozenOutcome, scoreFrozenBasket } from "../src/lib/frozenOutcome.ts";

// Entirely synthetic historical example. Ignore calendar inference and pass exact closes.
const reference = "2020-10-05";
const target = "2020-10-06T20:00:00.000Z";
const asOf = "2020-10-08T03:00:00Z";
const forecasts = Array.from({length: 36}, (_, i) => ({
  ticker: "X" + i, probability: i % 2 ? .25 : .75, baseline: .5,
}));

function fixture(n = 1) {
  const dates = [];
  for (let ms = Date.parse("2020-10-07"); dates.length < 253; ms -= 86400000) {
    const d = new Date(ms);
    if (d.getUTCDay() % 6 !== 0) dates.unshift(d.toISOString().slice(0, 10));
  }
  return checkTape({
    asOf: "2020-10-07", generatedUtc: "2020-10-08T02:00:00.000000+00:00", omitted: [],
    rows: forecasts.slice(0,n).map(({ticker}, i) => ({
      ticker, receivedUtc: "2020-10-08T01:00:00Z", sector: "Synthetic",
      sourceUrl: "https://query1.finance.yahoo.com/v8/finance/chart/" + ticker + "?fixture",
      sha256: "1".repeat(64),
      bars: dates.map(date => ({
        date, volume: 50, close: date === reference ? 500 : 50,
        adj: date === reference ? 100 : date === "2020-10-06" ? (i % 2 ? 100 : 125) : 25,
      })),
    })),
  });
}

const evaluate = (tape, close = target, now = asOf) =>
  frozenOutcome(tape, "X0", reference, close, now);
const score = (tape, rows = forecasts) => scoreFrozenBasket(tape, rows, reference, target, asOf);

test("exact adjusted close wins over raw and latest close, flat is not up", () => {
  const tape = fixture(2);
  assert.deepEqual(evaluate(tape), {status:"ok", returnFraction:.25, up:true});
  assert.deepEqual(frozenOutcome(tape, "X1", reference, target, asOf),
    {status:"ok", returnFraction:0, up:false});
  tape.rows[0].bars.at(-2).adj = 75;
  assert.deepEqual(evaluate(tape), {status:"ok", returnFraction:-.25, up:false});
});

test("explicit time gates reject immature, stale, malformed and future evidence", () => {
  const tape = fixture();
  assert.equal(evaluate(tape, null).status, "pending");
  assert.equal(evaluate(tape, target, "2020-10-06T19:59:59.999Z").status, "pending");
  assert.equal(evaluate(tape, target, target).status, "future");
  assert.equal(evaluate(tape, target, tape.generatedUtc).status, "ok");
  assert.equal(frozenOutcome(tape, "X0", reference, target).status, "invalid");
  for (const bad of ["2020-10-06T20:00:00", "2020-10-05T20:00:00Z",
      "2020-11-31T20:00:00Z", "2020-10-06T24:00:00Z"])
    assert.equal(evaluate(tape, bad).status, "invalid");
  assert.equal(evaluate({...tape, asOf:reference}).status, "stale");
  assert.equal(evaluate({...tape, generatedUtc:"2020-10-06T19:59:59Z"}).status, "stale");
  assert.equal(evaluate({...tape, generatedUtc:"2020-10-08T03:00:00.000001Z"}).status, "future");
  tape.rows[0].receivedUtc = "2020-10-06T19:00:00Z";
  assert.equal(evaluate(tape).status, "stale");
});

test("missing symbols, missing exact dates and duplicate evidence never substitute a price", () => {
  for (const i of [-2,-3]) {
    const tape = fixture();
    tape.rows[0].bars.splice(i,1);
    assert.equal(evaluate(tape).status, "missing");
  }
  const tape = fixture();
  assert.equal(frozenOutcome(tape,"MISSING",reference,target,asOf).status, "missing");
  assert.equal(evaluate({...tape, rows:[...tape.rows,...tape.rows]}).status, "invalid");
  tape.rows[0].bars.splice(-2,0,tape.rows[0].bars.at(-2));
  assert.equal(evaluate(tape).status, "invalid");
});

test("zero, nonfinite, ambiguous and out-of-range adjusted prices are rejected", () => {
  const tape = fixture();
  for (const adj of [NaN,Infinity,0,-1,"125",null,Number.MIN_VALUE]) {
    tape.rows[0].bars.at(-2).adj = adj;
    assert.equal(evaluate(tape).status, "invalid");
  }
});

test("paired losses use all 36 labels, including flats, with no partial aggregate", () => {
  const tape = fixture(36);
  assert.deepEqual(score(tape), {status:"ok", count:36, brier:.0625, baselineBrier:.25, improvement:.1875});
  const sparse = forecasts.slice();
  delete sparse[3];
  for (const rows of [sparse, forecasts.slice(1), [...forecasts.slice(1), forecasts[1]],
      [{...forecasts[0], probability:NaN},...forecasts.slice(1)],
      [{...forecasts[0], baseline:1.01},...forecasts.slice(1)]]) {
    const result = score(tape,rows);
    assert.equal(result.status,"invalid");
    assert.equal("brier" in result,false);
  }
  tape.rows.pop();
  const result = score(tape);
  assert.equal(result.status,"missing");
  assert.match(result.reason,/X35/);
  assert.equal("brier" in result,false);
  const broken = fixture(36);
  broken.rows[35].bars[0].volume = 0;
  assert.equal(score(broken).status,"invalid");
});
