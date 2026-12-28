import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {adjusted, ASOF, build, fedRows, fxRates, instrument, treasury} from "./markets.mjs";

const asset = path => JSON.parse(readFileSync(new URL("../../web/src/" + path, import.meta.url)));
const published = asset("components/Markets/markets.json");
const reference = asset("data/fedEvents.json").events;
const sample = published.instruments.find(i => i.ticker === "SPY").dates;
const near = (x, y, tol = 1e-6) => assert(Math.abs(x-y) < tol, x + " vs " + y);
const quote = marks => instrument("X", "test", "Equities", "fixture", marks);
const marks = Object.fromEntries(sample.map((d,i) => [d,100+i]));

test("64 completed marks supply exactly four trailing changes and no future observation", () => {
  const input = {...marks, "2026-12-28":900};
  const view = quote(input);
  assert.deepEqual(view.dates, sample);
  assert.equal(view.trend.at(-1), 163);
  [1,5,21,63].forEach((n,i) => near(view.change[i], 100*n/(163-n)));
  const earlier = quote({...input, [sample[0]]:50});
  assert.deepEqual(earlier.change.slice(0,3), view.change.slice(0,3));
  assert.equal(earlier.change[3],226);
});

test("stale, malformed, shifted, missing and nonpositive prices cannot enter a chart", () => {
  const stale = {...marks, "2026-09-24":90};
  delete stale[ASOF];
  assert.throws(() => quote(stale), /Stale mark/);
  assert.throws(() => quote({}), /Insufficient/);
  assert.throws(() => quote({...marks, "2026-12-20":200}), /Unexpected observation/);
  for (const v of [null, NaN, Infinity, "100", 0, -1])
    assert.throws(() => quote({...marks, [sample[2]]:v}), /positive/);
  const shifted = {...marks, "2026-09-24":95};
  delete shifted[sample[12]];
  assert.throws(() => instrument("X","X","Equities","fixture",shifted,sample), /shifted/);
});

test("ECB crosses preserve base currency, including USD as numerator", () => {
  const first = "Date,USD,GBP,JPY,AUD,CHF,CAD\n";
  const row = "2026-12-24,1.20,0.80,162,1.6,1.08,1.68";
  const rates = fxRates(first + row);
  for (const [pair,want] of Object.entries({"EUR/USD":1.2, "GBP/USD":1.5, "USD/JPY":135,
    "AUD/USD":0.75, "USD/CHF":0.90, "USD/CAD":1.4})) near(rates[pair][ASOF],want);
  assert.throws(() => fxRates(first + row + "\n" + row),/Duplicate/);
  assert.throws(() => fxRates(first + row.replace("162","N/A")),/positive/);
});

test("yield levels retain percent units and changes use basis points", () => {
  const xml = '<entry><d:NEW_DATE t="d">2026-12-24T00:00:00</d:NEW_DATE>' +
    '<d:BC_2YEAR t="d">4.1</d:BC_2YEAR><d:BC_10YEAR t="d">4.2</d:BC_10YEAR>' +
    '<d:BC_30YEAR t="d">4.4</d:BC_30YEAR></entry>';
  assert.equal(treasury(xml)[10][ASOF],4.2);
  assert.throws(() => treasury(xml + xml), /repeated/);
  assert.throws(() => treasury(xml.replace("4.1","N/A")), /Missing/);
  const series = Object.fromEntries(sample.map((d,i) => [d, 4.50-.01*i]));
  const bond = instrument("2Y", "2Y", "Rates", "fixture", series);
  assert.equal(bond.unit,"bp");
  assert.equal(bond.trend[0],4.5);
  assert.deepEqual(bond.change, [-1,-5,-21,-63]);
});

test("fund parser uses adjusted closes and checks source identity, alignment and duplicates", () => {
  const row = {meta:{symbol:"GLD", currency:"USD", dataGranularity:"1d"},
    timestamp:[Date.parse(ASOF)/1000], indicators:{adjclose:[{adjclose:[5]}]}};
  const payload = {chart:{result:[row]}};
  assert.deepEqual(adjusted(payload,"GLD"),{[ASOF]:5});
  assert.throws(() => adjusted(payload,"SLV"), /Unexpected/);
  row.timestamp.push(row.timestamp[0]);
  assert.throws(() => adjusted(payload,"GLD"), /Incomplete/);
  row.indicators.adjclose[0].adjclose.push(5);
  assert.throws(() => adjusted(payload,"GLD"), /Duplicate/);
});

test("event returns start strictly after the meeting and average stock returns before taking magnitude", () => {
  const date = sample[0], start = sample[1], end = sample[6];
  const event = {date, action:"hold", fx_start:start, spy_start:start, fx_end:end, spy_end:end,
    spy_pct:10, eurusd_pct:0, gbpusd_pct:0, usdjpy_pct:0};
  const ts = sample.slice(0,7);
  const series = change => Object.fromEntries(ts.map(d => [d,[100,d===end ? 100+change : 100]]));
  const bars = {SPY:series(10), USO:series(8), UNG:series(-4), COP:series(-20), CVX:series(15),
    OXY:series(5), SLB:series(0), XOM:series(0)};
  const flat = Object.fromEntries(ts.map(d => [d,3]));
  const fx = {"EUR/USD":flat, "GBP/USD":flat, "USD/JPY":flat};
  const one = e => fedRows([e],bars,fx)[0];
  assert.equal(one(event).moves.Energy,0);
  assert.equal(one(event).matched,true);
  assert.throws(() => one({...event, spy_start:date}), /window/);
  assert.throws(() => one({...event, spy_end:ts[5]}), /window/);
  assert.throws(() => one({...event, eurusd_pct:5}), /mismatch/);
  assert.throws(() => fedRows([event,event],bars,fx), /Unexpected Fed/);
});

test("published charts use distinct tickers, aligned end dates and internally consistent values", () => {
  const {instruments} = published;
  assert.equal(published.asof, ASOF);
  assert.equal(new Set(instruments.map(i => i.ticker)).size, 54);
  assert.equal(instruments.length,54);
  for (const [group,n] of Object.entries({Equities:37, FX:6, Commodities:8, Rates:3}))
    assert.equal(instruments.filter(i=>i.group===group).length,n);
  for (const data of instruments) {
    const {dates, trend, change, group, unit, through} = data;
    assert.equal(through,ASOF);
    assert.equal(dates.at(-1),ASOF);
    assert.equal(new Set(dates).size,64);
    assert.deepEqual(dates,[...dates].sort());
    assert.equal(trend.length,64);
    assert.equal(change.length,4);
    assert.equal(unit,group==="Rates" ? "bp" : "%");
    if (unit === "%") assert.equal(trend[0],100);
    [1,5,21,63].forEach((n,i) => {
      const first = trend.at(-1-n), last = trend.at(-1);
      near(change[i], unit==="bp" ? 100*(last-first) : 100*(last/first-1), 5e-6);
    });
  }
});

test("all 32 meetings are reconciled, including 15 holds and 5 mismatches", () => {
  const events = published.events;
  assert.equal(events.length, 32);
  assert.deepEqual(events.map(e=>e.date),reference.map(e=>e.date));
  assert.equal(events.filter(e=>e.action==="hold").length,15);
  assert.equal(events.filter(e=>e.action==="hold" && e.matched).length,12);
  assert.equal(events.filter(e=>e.matched).length,27);
  for (const [i,e] of events.entries()) {
    const r = reference[i];
    assert.equal(e.action, r.action);
    assert.equal(e.matched,r.fx_start===r.spy_start && r.fx_end===r.spy_end);
    assert.deepEqual([e.start,e.end,e.fxStart,e.fxEnd],[r.spy_start,r.spy_end,r.fx_start,r.fx_end]);
    for (const k of ["EURUSD","GBPUSD","USDJPY"]) assert.equal(e.moves[k],r[k.toLowerCase()+"_pct"]);
    near(e.moves.SPY,r.spy_pct,1e-4);
    assert.deepEqual(Object.keys(e.moves).sort(), ["EURUSD","Energy","GBPUSD","SPY","UNG","USDJPY","USO"]);
    assert(Object.values(e.moves).every(Number.isFinite));
  }
  const sorted = events.filter(e=>e.matched && e.action==="hold").map(e=>Math.abs(e.moves.Energy)).sort((a,b)=>a-b);
  near((sorted[5]+sorted[6])/2, 2.176967);
});

if (process.env.SIGIL_MARKET_INPUTS) test("private source files exactly rebuild the public derived records", () => {
  assert.deepEqual(build(process.env.SIGIL_MARKET_INPUTS), published);
});
