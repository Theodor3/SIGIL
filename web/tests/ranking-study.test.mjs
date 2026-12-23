import { strict as assert } from "node:assert";
import test from "node:test";
import { compareRanking, decisionDay } from "../src/lib/rankingStudy.ts";
import { parseRankings } from "../src/lib/savedRankings.ts";
import { checkTape } from "../src/lib/equityTape.ts";

// Synthetic outcomes, weekdays only. No market calendar or real decisions.
const dates = [];
for (let day = Date.parse("2025-01-03"); dates.length < 253; day += 86400000) {
  const date = new Date(day);
  if (![0, 6].includes(date.getUTCDay())) dates.push(date.toISOString().slice(0, 10));
}
const rows = ["A", "B", "C", "D", "E", "F", "G"].map((ticker, i) => ({
  rank: i + 1, ticker, eligible: ticker !== "A", final_score: 1 - i / 10, confidence: 0.7,
  signal_scores: {}, gate_flags: {}, market_cap: null, sector: ["D", "G"].includes(ticker) ? "Energy" : "Tech",
}));
const run = parseRankings({
  runs: [{ run_id: "one", decision_at: "2025-01-04T01:00:00Z", score_status: "saved", row_count: 7, universe_size: 7, rows }],
  next_offset: null,
}).runs[0];
const outcomes = [40, 10, 20, -6, 0, 6, -3];
const tape = checkTape({
  asOf: dates.at(-1), generatedUtc: "2026-01-02T00:00:00Z", omitted: [],
  rows: rows.map(({ ticker }, i) => ({
    ticker, sector: "Different today", sourceUrl: "https://query1.finance.yahoo.com/v8/finance/chart/" + ticker + "?fixture",
    receivedUtc: "2026-01-01T00:00:00Z", sha256: "a".repeat(64),
    bars: dates.map((date, j) => ({
      date, adj: j === 0 ? 30 : j === 2 ? 100 + outcomes[i] : 100, close: 100, volume: 1,
    })),
  })),
});
const rules = { top: 3, horizon: 1, costBps: 10 };
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-12, x + " vs " + y);

test("Use the original eligible order, future closes and the saved sector mix", () => {
  const result = compareRanking(run, tape, rules);
  assert.equal(result.measured, true);
  assert.deepEqual(result.pairs.map(p => p.ticker), ["B", "C", "D"]);
  assert.deepEqual(result.pairs.map(p => p.peers), [["E","F"], ["E","F"], ["G"]]);
  assert.equal(result.entry, "2025-01-06");
  assert.equal(result.exit, "2025-01-07");
  close(result.picks, 0.079);
  close(result.peers, 0.009);
  close(result.gap, 0.07);
});

test("One round trip on both sides, multiple horizons, no score rebuilt for a different choice", () => {
  for (const costBps of [0, 10, 25]) {
    const result = compareRanking(run, tape, { ...rules, costBps });
    close(result.picks, 0.08 - costBps / 10000);
    close(result.peers, 0.01 - costBps / 10000);
    close(result.gap, 0.07);
  }
  for (const horizon of [5, 20]) {
    const result = compareRanking(run, tape, { ...rules, horizon, top: 1 });
    assert.equal(result.entry, dates[1]);
    assert.equal(result.exit, dates[1 + horizon]);
    close(result.picks, -0.001);
    close(result.gap, 0);
  }
});

test("Decision timestamps use New York time across DST and reject absent offsets", () => {
  assert.equal(decisionDay("2026-07-01T04:10:00Z"), "2026-07-01");
  assert.equal(decisionDay("2026-01-01T04:10:00Z"), "2025-12-31");
  assert.equal(decisionDay("2026-01-02T00:20:00.123456+04:00"), "2026-01-01");
  for (const stamp of [null, "2025-01-03", "2025-01-03T00:00:00", "2025-02-30T00:00:00Z"])
    assert.equal(decisionDay(stamp), null);
});

test("Never replace a missing pick or peer and never use a decision outside the price window", () => {
  const modified = edits => ({ ...run, ...edits });
  const skip = (r, t = tape) => {
    const result = compareRanking(r, t, rules);
    assert.equal(result.measured, false);
    assert.equal(result.picks, undefined);
    return result.reason;
  };
  for (const ticker of ["B", "F"]) {
    assert.match(skip(run, { ...tape, rows: tape.rows.filter(r => r.ticker !== ticker) }), /Missing prices/);
  }
  assert.match(skip(run, null), /Load/);
  assert.match(skip(modified({ row_count: 8 })), /Incomplete/);
  assert.match(skip(modified({ decision_at: null })), /decision time/);
  assert.match(skip(modified({ decision_at: "2024-12-01T19:00:00Z" })), /predates/);
  assert.match(skip(modified({ decision_at: tape.asOf + "T18:00:00Z" })), /later prices/);
  assert.match(skip(modified({ score_status: "legacy_unavailable" })), /older run/);
  assert.match(skip(modified({ rows: rows.map(r => ({ ...r, eligible: false })) })), /0 eligible/);
  assert.match(skip(modified({ rows: rows.map(r => r.ticker === "G" ? { ...r, sector: "Tech" } : r) })), /No eligible peer for D/);
  assert.match(skip(modified({ rows: rows.map(r => r.ticker === "G" ? { ...r, sector: "Unknown" } : r) })), /Missing sector/);
});
