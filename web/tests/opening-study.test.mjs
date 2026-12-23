import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CLOSED_DAYS, SHORT_DAYS, openingStudy, parseOpeningCSV, syntheticOpeningCSV,
} from "../src/lib/openingStudy.ts";

const header = "symbol,timestamp,open,high,low,close,volume";
const now = Date.parse("2026-12-31T23:59:59Z");
const parse = (data) => parseOpeningCSV(data, now);
const csv = (...sets) => [header, ...sets.flat()].join("\n");
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, actual + " vs " + expected);
function day({ symbol = "ABC", start = "2025-02-12T14:30:00Z", length = 390, direction = 1, exit = 110 } = {}) {
  return Array.from({ length }, (_, i) => {
    const time = new Date(Date.parse(start) + i * 60000).toISOString();
    const close = i === 4 ? 100 + direction : i === length - 1 ? exit : 100;
    return [symbol, time, 100, 150, 50, close, 850].join(",");
  });
}

test("Calendar stays in sync with the existing Sigil offline exchange clock", () => {
  const text = readFileSync(new URL("../../research/offline/session_clock.py", import.meta.url), "utf8");
  const groups = [...text.matchAll(/frozenset\(date\.fromisoformat\(d\) for d in """([\s\S]+?)"""/g)];
  assert.equal(groups.length, 2);
  const dates = i => groups[i][1].trim().split(/\s+/).filter(d => d <= "2026-12-31");
  assert.deepEqual([...CLOSED_DAYS], dates(0));
  assert.deepEqual([...SHORT_DAYS], dates(1));
});

test("Strictly positive opening signal, next minute delay and closing print, independent of input order", () => {
  const bars = day();
  bars[5] = bars[5].replace(",100,150,50,100,", ",55,150,50,55,");
  bars[6] = bars[6].replace(",100,150,50,100,", ",105,150,50,75,");
  const sorted = parse(csv(bars));
  assert.deepEqual(parse(csv([...bars].reverse())), sorted);
  const [row] = openingStudy(sorted, 25).rows;
  assert.deepEqual([row.opening, row.signalClose, row.entry, row.exit, row.buy], [100, 101, 105, 110, true]);
  near(row.strategy, 110 / 105 - 1 - 0.0025);
  bars[389] = bars[389].replace(",110,850", ",60,850");
  const [loser] = openingStudy(parse(csv(bars)), 25).rows;
  assert.equal(loser.buy, true);
  near(loser.strategy, 60 / 105 - 1 - 0.0025);
});

test("Cost once per trade, cash on flat/down, matched dates and denominators for both rules", () => {
  const panel = parse(csv(day(), day({ symbol: "BCD", direction: -1, exit: 90 }), day({ symbol: "XYZ", direction: 0, exit: 105 })));
  const result = openingStudy(panel, 10);
  assert.equal(result.matched.count, 3);
  assert.equal(result.matched.up, 2);
  assert.equal(result.signal.count, 1);
  assert.equal(result.skipped.up, 1);
  assert.deepEqual(result.rows.map(r => r.buy), [true, false, false]);
  near(result.strategy, 0.099 / 3);
  near(result.matched.net, (0.05 - 0.003) / 3);
  near(result.edge, result.strategy - result.matched.net);
  for (const fee of [-1, 1.5, 101, NaN]) assert.throws(() => openingStudy(panel, fee), /cost/);
});

test("DST and early closings use exchange time including explicit offsets", () => {
  const summer = day({ start: "2024-07-03T13:30:00Z", length: 210 });
  const winter = day({ start: "2025-11-28T14:30:00Z", length: 210 });
  summer[0] = summer[0].replace("13:30:00.000Z", "09:30:00-04:00");
  winter[0] = winter[0].replace("14:30:00.000Z", "09:30:00-05:00");
  assert.equal(parse(csv(summer, winter)).sessions.length, 2);
  assert.throws(() => parse(csv(summer[0].replace("-04:00", "-05:00"))), /offset/);
  assert.throws(() => parse(csv(winter[0].replace("09:30", "13:00"))), /regular/);
  const sample = parse(syntheticOpeningCSV());
  assert.equal(sample.sessions.length, 6);
  assert.equal(sample.absent, 0);
  const summary = openingStudy(sample, 10);
  assert.deepEqual([summary.signal.count, summary.signal.up], [3, 2]);
});

test("Reject malformed, missing offset, bar-end, weekend, holiday, open session and duplicate minutes", () => {
  const first = day()[0];
  for (const bad of ["2024-02-31T14:30:00Z", "2025-01-09T14:30:00Z", "2025-12-25T14:30:00Z",
    "2025-02-15T14:30:00Z", "2027-01-04T14:30:00Z", "2025-02-12T14:30:00", "2025-02-12T14:30:01Z",
    "2025-02-12T21:00:00Z", "2025-02-12T14:30:00.123Z"]) {
    assert.throws(() => parse(csv(first.replace("2025-02-12T14:30:00.000Z", bad))), /Row 2/);
  }
  assert.throws(() => parseOpeningCSV(csv(first), Date.parse("2025-02-12T20:59:59Z")), /not closed/);
  assert.throws(() => parse(csv(first, first.replace("14:30:00.000Z", "09:30:00-05:00"))), /Duplicate/);
  for (const bad of [first.replace(",150,", ",80,"), first.replace(",50,", ",120,"),
    first.replace("850", "0"), first.replace("850", "2.5"), first.replace("100", "NaN"), first.replace("ABC", "")])
    assert.throws(() => parse(csv(bad)), /Row 2/);
  assert.throws(() => parse(csv(first).replace("volume", "close")), /headers/);
  assert.throws(() => parse(header), /minute rows/);
});

test("Missing minutes and absent days excluded, never filled or treated as flat", () => {
  const partial = day();
  partial.splice(134, 1);
  const empty = openingStudy(parse(csv(partial)), 10);
  assert.equal(empty.signal.net, null);
  assert.equal(empty.matched.net, null);
  assert.equal(empty.strategy, null);
  assert.equal(empty.edge, null);
  const panel = parse(csv(partial, day({ start: "2025-02-14T14:30:00Z", direction: 0 })));
  assert.equal(panel.dates, 3);
  assert.equal(panel.absent, 1);
  assert.equal(panel.incomplete[0].missing, 1);
  const result = openingStudy(panel, 10);
  assert.equal(result.matched.count, 1);
  assert.equal(result.signal.net, null);
  assert.equal(result.strategy, 0);
});
