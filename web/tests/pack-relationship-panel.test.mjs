import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { destinationOutsideRepo, packPanel } from "../scripts/pack-relationship-panel.mjs";
import { readPanel } from "../src/lib/relationshipData.ts";

const sessions = [];
for (let t = Date.UTC(2025, 0, 2, 14, 30); sessions.length < 80; t += 86400000) {
  if (new Date(t).getUTCDay() % 6 !== 0) sessions.push(t / 1000);
}
const day = i => new Date(sessions[i] * 1000).toISOString().slice(0, 10);

function series(symbol, mutate = () => {}) {
  const data = {
    meta: { symbol, currency: "USD", exchangeTimezoneName: "America/New_York", dataGranularity: "1d" },
    timestamp: [...sessions],
    indicators: { adjclose: [{ adjclose: sessions.map((_, i) => 100 + i) }] },
  };
  mutate(data);
  const bytes = Buffer.from(JSON.stringify({ chart: { result: [data], error: null } }));
  return { symbol, bytes };
}

function remove(q, i, count = 1) {
  q.timestamp.splice(i, count);
  q.indicators.adjclose[0].adjclose.splice(i, count);
}

test("trim only outside the common span and retain aligned adjusted closes and source evidence", () => {
  const a = series("SPY", q => remove(q, 76, 4));
  const b = series("DBA", q => {
    remove(q, 0, 2);
    q.indicators.adjclose[0].adjclose[0] = 50;
    q.indicators.quote = [{ close: q.timestamp.map(() => 999) }];
  });
  const packed = packPanel([a, b]);
  assert.equal(packed.rows.length, 74);
  assert.deepEqual(packed.rows[0], { date: day(2), SPY: 102, DBA: 50 });
  assert.deepEqual(packed.rows.at(-1), { date: day(75), SPY: 175, DBA: 175 });
  assert.deepEqual(packed.provenance.sources.map(s => [s.omittedBefore, s.omittedAfter]), [[2, 0], [0, 4]]);
  assert.equal(packed.provenance.sources[1].sha256, createHash("sha256").update(b.bytes).digest("hex"));
  const panel = readPanel(packed);
  assert.deepEqual(panel.symbols, ["SPY", "DBA"]);
  assert.equal(panel.dates.length, 73);
  assert.equal(panel.dates[0], day(3));
  assert.equal(panel.returns[1][0], 106);
});

test("reject missing, additional and shifted sessions even at equal lengths", () => {
  const a = series("A");
  const b = series("B", q => remove(q, 30));
  const c = series("C", q => remove(q, 31));
  for (const inputs of [[a, b], [b, a], [b, c]]) assert.throws(() => packPanel(inputs), /calendar mismatch/);
  const gap = q => remove(q, 20, 6);
  assert.throws(() => packPanel([series("A", gap), series("B", gap)]), /Gap/);
  assert.throws(() => packPanel([a, series("C", q => remove(q, 0, 20))]), /overlapping/);
});

test("reject corrupt metadata, duplicates, invalid dates and unusable prices", () => {
  const a = series("A");
  assert.throws(() => packPanel([a, a]), /unique/);
  for (const mutate of [
    q => { q.meta.symbol = "WRONG"; },
    q => { q.meta.dataGranularity = "1wk"; },
    q => { q.meta.currency = "EUR"; },
    q => { q.timestamp[1] = q.timestamp[0]; },
    q => { q.timestamp[2] = 0; },
    q => { q.timestamp[2] *= 1000; },
    q => { q.indicators.adjclose[0].adjclose.pop(); },
    q => { q.indicators.adjclose[0].adjclose[1] = null; },
    q => { q.indicators.adjclose[0].adjclose[1] = -1; },
    q => { delete q.indicators.adjclose; },
  ]) assert.throws(() => packPanel([a, series("B", mutate)]), /B:/);
});

test("do not export private data into this repository", () => {
  const local = fileURLToPath(new URL("../../panel.json", import.meta.url));
  assert.throws(() => destinationOutsideRepo(local), /outside/);
  const web = fileURLToPath(new URL("../public/panel.json", import.meta.url));
  assert.throws(() => destinationOutsideRepo(web), /outside/);
});
