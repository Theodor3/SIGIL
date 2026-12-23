// Optional reproduction from the private Sigil Paper Lab 01 folder.
// node scripts/check-opening-archive.mjs <strategy-lab directory>
// Read only derived decisions, frozen protocol and summaries. No price files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import results from "../src/data/ibmOpening.json" with {type: "json"};

const dir = process.argv[2];
assert.ok(dir, "Supply the existing strategy-lab directory");
function verified(name, digest) {
  const bytes = readFileSync(resolve(dir, name));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),digest, name + " changed");
  return bytes.toString("utf8");
}
verified("protocol.md","aa068fe0f7bbb33bd7507314bdf80011ac4dcc8cc592b75412772431b47c295a");
verified("opening-paper-results.md","13cbfe96e0f5f0e8b7cc34b431af7ec3d8fc0911a0fd73cb077b2895f1ecd84b");
assert.deepEqual(results, JSON.parse(verified("results.json",
  "9d70cb498e8a3c561af9af5c2354f02c9d34e200684c388fcd24419fdc28b054")));
const lines = verified("decisions.csv","bcc62d82f8ffb2a8608c414fac8fd1c0d1678e40767984ec8713991024b2109e")
  .trim().split(/\r?\n/);
assert.equal(lines.shift(),"mapping,cost_bp,date,first_bar_bp,net_per_unit_bp,fixed_units,capped_units,entry_open_proxy");
assert.equal(lines.length,80);
const records = lines.map(line => {
  const [mapping, cost, date, opening, net, fixed, capped] = line.split(",");
  return {mapping, cost:Number(cost), date, opening:Number(opening), net:Number(net), fixed:Number(fixed), capped:Number(capped)};
});
const calendar = Array.from({length:31},(_, i)=>new Date(Date.UTC(2009,0,i+1)))
  .filter(d=>d.getUTCDay()%6!==0 && ![1,19].includes(d.getUTCDate()))
  .map(d=>d.toISOString().slice(0,10));
for (const scenario of results) {
  const days = records.filter(r=>r.mapping===scenario.mapping && r.cost===scenario.cost_bp);
  assert.deepEqual(days.map(r=>r.date), calendar);
  assert.equal(days.filter(r=>r.capped===2).length, scenario.doubled);
  days.forEach((r,i)=>{
    assert.equal(r.fixed,Number(r.opening>0));
    const prior=days[i-1];
    assert.equal(r.capped,r.fixed && prior?.capped===1 && prior.net<0 ? 2 : r.fixed);
  });
  for (const [arm,column] of [["daily",null],["green","fixed"],["green_capped","capped"]]) {
    let high = 0, balance = 0, worst = 0, dd = 0, units = 0, trades = 0;
    for (const r of days) {
      const size = column ? r[column] : 1;
      trades += Number(size>0);
      units += size;
      balance += size*r.net;
      high = Math.max(high,balance);
      worst = Math.min(worst,size*r.net);
      dd = Math.min(dd,balance-high);
    }
    const summary = scenario[arm];
    assert.equal(trades,summary.trades);
    assert.equal(units,summary.gross_units);
    for (const [k,n] of Object.entries({mean_net_bp:balance/days.length,mean_per_deployed_unit_bp:balance/units,
      drawdown_bp:dd,worst_day_bp:worst})) {
      assert.ok(Math.abs(summary[k]-n)<=0.005,scenario.mapping+" "+arm+" "+k);
    }
  }
}
console.log("IBM Paper Lab 01 verified against 80 decisions, 12 strategy summaries and 4 frozen source hashes.");
