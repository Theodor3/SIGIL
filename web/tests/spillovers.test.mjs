// Offline publication checks. No source archive, browser or running app required.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { projectRegistry } from "../scripts/export-experiments.mjs";

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const registry = read("../../.swarm/experiments.json");
const publication = read("../public/research/experiments.json");
const updates = read("../public/research/updates.json");
const moves = read("../src/components/Spillovers/moves.json");
const { pair, network } = read("../src/components/Spillovers/links.json");
const options = read("../src/components/Spillovers/options.json");
const { xom } = read("../src/components/Relationships/study.json");
const records = publication.experiments.slice(51, 56);
const labels = n => records[n - 52].findings.map(f => f.summary).join(" ").replaceAll("−", "-");
const total = (rows, field) => rows.reduce((n, row) => n + row[field], 0);
const near = (a, b, tolerance = 1e-6) => assert.ok(
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance, a + " vs " + b
);
const gain = (base, model) => 100 * (1 - model / base);
const tickers = score => score.byStock.map(row => row.ticker).sort();
const universe = tickers(moves.models[0].magnitude);
const pct = (id, value, precision = 2) => {
  const label = Math.abs(value).toFixed(precision) + "%";
  assert.ok(labels(id).includes(label), "Missing " + label + " in study " + id);
};

test("reviewed snapshot, feed and original 51 records share the expected identities", () => {
  assert.deepEqual(projectRegistry(registry, publication.reviewedOn), publication);
  assert.equal(digest(publication.experiments), publication.contentSha256);
  assert.equal(updates.registryContentSha256, publication.contentSha256);
  assert.equal(digest(publication.experiments.slice(0, 51)),
    "54bc0b91add7be65873bb0e1711e81f89e16dab755543903509ef09a12dba7bb");
});

test("studies 52–56 retain distinct purposes, evidence flags and denominators", () => {
  const expected = [
    ["MOVE-SIZE-001", "mixed_exploratory_result", true],
    ["OIL-RESIDUALS-001", "descriptive_result", false],
    ["PEER-TAIL-001", "mixed_exploratory_result", true],
    ["CUSTOMER-LINKS-001", "negative_result", true],
    ["OPTION-SPREADS-001", "feasibility_blocked", false],
  ];
  assert.deepEqual(records.map(r => [r.id, r.status, r.predictiveResultsAvailable]), expected);
  records.forEach((r, i) => {
    assert.ok(r.title.startsWith(String(52 + i) + " "));
    assert.equal(r.hypothesisVersion, "spillovers-" + (52 + i) + "-v1");
    assert.equal(r.sourceSamples, i === 4 ? options.quotes : moves.testSessions);
    assert.equal(r.originalPublicationTimesVerified, false);
    assert.ok(r.findings.some(f => ["limits", "limitations", "missing_evidence"].includes(f.status)));
  });
  assert.match(labels(52), /reus|already|previous/i);
  assert.match(labels(54), /previous|reus|already/i);
  assert.match(labels(55), /vintage/i);
});

test("the 36-stock scores share one later sample and use the right comparator", () => {
  assert.deepEqual([moves.trainSessions, moves.fitSessions, moves.testSessions, moves.stocks],
    [1610, 1610 - 22, 690, 36]);
  assert.deepEqual([moves.first, moves.last], ["2023-05-19", "2026-02-19"]);
  assert.equal(moves.periods.length, 3);
  assert.equal(moves.periods[0].first, moves.first);
  assert.equal(moves.periods.at(-1).last, moves.last);
  assert.equal(new Set(universe).size, moves.stocks);
  assert.ok(!universe.includes("SPY"));
  assert.deepEqual(moves.models.map(m => m.key), ["constant", "own", "spy", "peers"]);
  const [constant, own, spy, peers] = moves.models;
  for (const target of ["magnitude", "signed"]) {
    for (const model of [...moves.models, moves.peerIncrement]) {
      const s = model[target], reference = model === moves.peerIncrement ? spy : constant;
      assert.deepEqual(tickers(s), universe);
      assert.equal(s.wins, s.byStock.filter(x => x.gain > 0).length);
      assert.ok(s.low <= s.gain && s.gain <= s.high);
      assert.equal(s.thirds.length, moves.periods.length);
      near(s.gain, gain(reference[target].mse, s.mse), 0.0001);
    }
    const inc = moves.peerIncrement[target];
    assert.equal(inc.mse, peers[target].mse);
    for (const { ticker, gain: relative } of inc.byStock) {
      const error = model => 100 - model[target].byStock.find(x => x.ticker === ticker).gain;
      near(relative, gain(error(spy), error(peers)), 0.00001);
    }
    pct(52, own[target].gain);
  }
  assert.ok(own.magnitude.gain > 0 && own.signed.gain < 0);
  const added = moves.peerIncrement.magnitude;
  assert.ok(added.low < 0 && added.high > 0);
  pct(52, added.gain);
});

test("EWMA sensitivity uses the same loss scale and does not imply a clear winner", () => {
  const { ewma, models } = moves;
  assert.equal(ewma.decay, 0.94);
  const relative = ewma.ownVsEwma;
  near(relative.gain, gain(100 - ewma.gain, 100 - models[1].magnitude.gain), 0.00001);
  assert.ok(relative.low < 0 && relative.high > 0);
  assert.equal(relative.wins, moves.stocks / 2);
  assert.equal(relative.thirds.length, 3);
  pct(52, ewma.gain);
});

test("all six scatter panels count off-frame pairs and preserve Study 51 at lag seven", () => {
  assert.deepEqual([pair.bins, pair.limit, pair.panels.length], [30, 4, 6]);
  for (const adjustment of ["raw", "market", "energy"]) {
    for (const lag of [0, xom.lag]) {
      const p = pair.panels.find(s => s.lag === lag && s.adjustment === adjustment);
      assert.equal(p.n, moves.testSessions - lag);
      assert.equal(total(p.cells, 2) + p.outside, p.n);
      assert.equal(new Set(p.cells.map(([x,y]) => x + "," + y)).size, p.cells.length);
      for (const [x, y, count] of p.cells) {
        assert.ok([x,y].every(v => Number.isInteger(v) && v >= 0 && v < pair.bins));
        assert.ok(Number.isInteger(count) && count > 0);
      }
      assert.equal(p.thirds.length, 3);
      assert.ok([p.r, ...p.thirds].every(r => Math.abs(r) <= 1));
      assert.ok(p.slope * p.r > 0 && Number.isFinite(p.intercept));
      if (adjustment === "raw") near(p.r, (lag ? xom.later : xom.same).r);
      assert.ok(labels(53).includes(p.r.toFixed(3)));
    }
  }
});

test("shock counts partition stock-days, while the same date can host both groups", () => {
  const t = moves.tail;
  for (const group of ["shock", "other"]) {
    const slices = t.thirds.map(part => part[group]);
    for (const field of ["n", "dates", "hits", "up", "down"])
      assert.equal(total(slices, field), t[group][field]);
    for (const s of [t[group], ...slices]) {
      assert.ok(s.dates <= s.n && s.n <= moves.stocks * s.dates);
      assert.equal(s.hits, s.up + s.down);
      near(s.rate, 100 * s.hits / s.n);
      near(s.upRate, 100 * s.up / s.n);
      near(s.downRate, 100 * s.down / s.n);
    }
  }
  assert.equal(t.shock.n + t.other.n, moves.testSessions * moves.stocks);
  for (const s of t.thirds) assert.equal(s.shock.n + s.other.n, moves.testSessions / 3 * moves.stocks);
  assert.ok(t.shock.dates + t.other.dates > moves.testSessions);
  assert.deepEqual(t.thirds.map(s => s.shock.dates), [1,14,20]);
  assert.equal(t.shock.dates, 35);
  near(t.gap.value, t.shock.rate - t.other.rate);
  assert.ok(labels(54).includes(t.gap.value.toFixed(2)));
  assert.ok(t.leaveOneOut[0] <= t.gap.value && t.leaveOneOut[1] >= t.gap.value);
  assert.equal(moves.bootstrap.block, 20);
  assert.equal(t.gap.validDraws, moves.bootstrap.draws);
  // The two Brier scores are rounded to six decimals before publication.
  near(t.brier.gain, gain(t.brier.base, t.brier.withShock), 0.0015);
  assert.ok(t.gap.low > 0 && t.brier.low < 0 && t.brier.high > 0);
  pct(54, t.brier.gain);
});

test("industry network weights normalize only across observed, outside-sector buyers", () => {
  const groups = network.groups, byCode = new Map(groups.map(g => [g.code, g]));
  assert.equal(byCode.size, network.industries);
  const mapped = groups.flatMap(g => g.symbols);
  assert.equal(mapped.length, network.mapped);
  assert.deepEqual([...mapped, ...network.unmapped].sort(), universe);
  assert.equal(groups.flatMap(g => g.customers).length, network.edges);
  assert.equal(groups.filter(g => g.customers.length).flatMap(g => g.symbols).length, network.stocks);
  assert.equal(groups.filter(g => g.coverage >= 0.4).flatMap(g => g.symbols).length, network.eligible);
  assert.equal(network.eligible, 0);
  for (const g of groups) {
    if (!g.customers.length) {
      assert.equal(g.gain, null);
      assert.ok(g.coverage === 0 || g.coverage === null);
      continue;
    }
    assert.ok(g.coverage > 0 && Number.isFinite(g.gain));
    assert.equal(new Set(g.customers.map(c => c.code)).size, g.customers.length);
    near(total(g.customers, "weight"), 1);
    for (const c of g.customers) {
      assert.ok(c.weight > 0 && byCode.has(c.code));
      assert.notEqual(g.sector, byCode.get(c.code).sector);
    }
  }
  pct(55, 100 * Math.max(...groups.map(g => g.coverage ?? 0)));
});

test("shuffled assignments and real network share a lower-error-is-better comparison", () => {
  const { placebo, interval, baseline, model, gain: actual } = network;
  near(actual, gain(baseline, model), 0.00001);
  assert.ok(actual < 0 && interval[0] < 0 && interval[1] > 0);
  assert.equal(placebo.count, 199);
  assert.equal(placebo.gains.length, placebo.count);
  const ordered = placebo.gains.toSorted((a,b) => a - b);
  near(ordered[99], placebo.median);
  assert.equal(ordered.filter(g => g >= actual).length, placebo.atLeast);
  assert.ok(placebo.low <= placebo.median && placebo.median <= placebo.high);
  pct(55, actual, 3);
});

test("straddles retain missing and invalid endpoints and never manufacture IV or fills", () => {
  assert.equal(options.quotes, options.positive + options.zero + options.crossed + options.locked);
  assert.equal(options.events.length, 4);
  for (const k of ["firstPairs","eligible","matched","missing","invalid","allThree","midUp","afterSpreadUp"])
    assert.equal(total(options.events, k), options[k]);
  for (const e of options.events) {
    assert.ok(!universe.includes(e.ticker));
    assert.ok(e.first < e.event && e.event < e.last);
    assert.equal(e.eligible, e.matched + e.missing + e.invalid);
    assert.ok(e.eligible <= e.firstPairs && e.allThree <= e.matched);
    assert.ok(e.afterSpreadUp <= e.midUp && e.midUp <= e.matched);
    assert.ok(e.nearMoneyDaysMin > 2 && e.nearMoneyDaysMax >= e.nearMoneyDaysMin);
    assert.ok(e.medianAfterSpreadPct <= e.medianMidChangePct && e.medianHurdlePct > 0);
  }
  assert.deepEqual(options.events.filter(e => e.afterSpreadUp).map(e => e.ticker), ["CRC"]);
  assert.equal(options.synchronized, 0);
  for (const k of ["forecast", "impliedEdge", "executable"]) assert.equal(options[k], null);
  pct(56, options.medianHurdlePct);
});

