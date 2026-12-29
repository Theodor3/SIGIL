import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const eqt = JSON.parse(readFileSync(new URL("../src/components/QuantTerminal/eqt.json", import.meta.url), "utf8"));
const dates = ["2025-04-21", "2025-04-22", "2025-04-23"];
const keys = rows => rows.map(r => [r.date, r.expiry, r.strike].join("/"));

test("archived EQT selection matches the normalized local DoltHub extracts", () => {
  const digest = createHash("sha256").update(JSON.stringify(eqt)).digest("hex");
  assert.equal(digest, "30cf739f10906aaaec3104c9d7b3bb301395ed954fbc9bc356d60ef513541571");
  assert.deepEqual(eqt.closes.map(r => r.date), dates);
  assert.deepEqual(eqt.closes.map(r => r.close), [47.68, 48.57, 48.75]);
  assert.deepEqual(keys(eqt.calls), keys(eqt.puts));
});

test("each side has 148 distinct dated contract observations in ascending order", () => {
  for (const rows of [eqt.calls, eqt.puts]) {
    assert.equal(rows.length, 148);
    assert.equal(new Set(keys(rows)).size, rows.length);
    assert.deepEqual(dates.map(d => rows.filter(r => r.date === d).length), [48, 49, 51]);
    assert.deepEqual([...new Set(rows.map(r => r.expiry))].sort(),
      ["2025-05-02", "2025-05-09", "2025-05-16", "2025-05-23", "2025-06-20"]);
    assert.deepEqual(rows, [...rows].sort((a,b) => a.date.localeCompare(b.date)
      || a.expiry.localeCompare(b.expiry) || a.strike - b.strike));
    for (const r of rows) {
      assert.ok(r.date < r.expiry && r.strike > 0 && r.ask > r.bid && r.bid > 0);
      for (const n of [r.strike, r.bid, r.ask]) assert.equal(n, Math.round(n * 100) / 100);
    }
  }
});

test("June 20 spreads in cents match both sides and quote gaps stay unfilled", () => {
  const series = (rows, strike) => rows.filter(r => r.expiry === "2025-06-20" && r.strike === strike);
  const widths = rows => series(rows, 48).map(r => Math.round((r.ask - r.bid) * 100));
  assert.deepEqual(widths(eqt.calls), [55, 20, 20]);
  assert.deepEqual(widths(eqt.puts), [10, 10, 12]);
  for (const rows of [eqt.calls, eqt.puts]) {
    assert.deepEqual(series(rows, 43).map(r => r.date), [dates[0], dates[2]]);
    const counts = new Map();
    for (const { expiry, strike } of rows) {
      const id = expiry + "/" + strike;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    assert.equal(counts.size, 94);
    assert.equal([...counts.values()].filter(n => n === 3).length, 10);
  }
});
