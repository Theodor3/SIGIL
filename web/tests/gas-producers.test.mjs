import test from "node:test";
import assert from "node:assert/strict";
import { producerMatches, producers, quarterBcf, settlementCents } from "../src/components/GasMap/producers.ts";

const tickers=state=>producerMatches(state).map(p=>p.ticker);
const byTicker=ticker=>producers.find(p=>p.ticker===ticker);

test("state footprints permit multiple matches but cannot imply a sale from regional storage",()=>{
  assert.deepEqual(tickers("PA"),["EQT"]);
  assert.deepEqual(tickers("WV"),["EQT"]);
  assert.deepEqual(tickers("OH"),["EQT"]);
  assert.deepEqual(tickers("TX"),["CRK","SM"]);
  assert.deepEqual(tickers("LA"),["CRK"]);
  assert.deepEqual(tickers("UT"),["SM"]);
  assert.deepEqual(tickers("CA"),["CRC"]);
  for(const key of ["NY","OK","East","Pacific","South Central","", "constructor"]) assert.deepEqual(tickers(key),[]);
});

test("gas volume keeps sales distinct from production and correctly converts daily vs quarterly reports",()=>{
  assert.equal(byTicker("EQT").gas.kind,"sales");
  assert.equal(quarterBcf(byTicker("EQT")),536.338);
  assert.equal(quarterBcf(byTicker("CRK")),115.029);
  assert.equal(quarterBcf(byTicker("SM")),36.376);
  assert.equal(quarterBcf(byTicker("CRC")),10.53);
});

test("compare the issuer's settled gas price with its pre-settlement price and preserve unavailable costs",()=>{
  assert.equal(byTicker("EQT").before.toFixed(2),"3.82");
  assert.equal(settlementCents(byTicker("EQT")),-16);
  assert.equal(settlementCents(byTicker("CRK")),-6);
  assert.equal(settlementCents(byTicker("SM")),20);
  assert.equal(settlementCents(byTicker("CRC")),null);
  assert.equal(byTicker("CRC").after,4.12);
});

test("GAAP losses retain their sign and public filings postdate every January observation",()=>{
  assert.deepEqual(producers.map(p=>[p.ticker,p.incomeMillion,p.priorIncomeMillion]),[
    ["EQT",315.418,103.063], ["CRK",-115.393,-14.474], ["SM",182.269,131.199], ["CRC",115,-10]
  ]);
  for (const p of producers) {
    assert.ok(p.released>"2025-03-31" && p.released<"2025-06-01");
    assert.match(p.filing,/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[a-z]+-20250331\.htm$/);
    assert.ok(["www.sec.gov","ir.eqt.com","investors.comstockresources.com"].includes(new URL(p.releaseUrl).hostname));
  }
});
