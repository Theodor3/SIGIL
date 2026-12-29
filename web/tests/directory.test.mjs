import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { directory, destinations, filterDirectory, parseVotes } from "../src/lib/studyDirectory.ts";
import { errorReduction, plantingSignal, policySignal, sectorSpread, weatherAdjustment } from "../src/lib/researchSignals.ts";

const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),"utf8"));
const registry=read("../public/research/experiments.json").experiments;
const items=directory(registry);
const find=(params,votes=new Set())=>filterDirectory(items,new URLSearchParams(params),votes);

test("quant terminal is discoverable by research topic and excluded from the legacy offline router",()=>{
  for (const q of ["stochastic dynamics", "quantitative microstructure", "Monte Carlo Heston"]) {
    assert.equal(find({kind:"Tool",q})[0].url,"/markets?view=quant");
  }
  assert.equal(directory(registry,true).some(i=>i.url==="/markets?view=quant"),false);
});

test("the index includes every published ID and each unique destination once",()=>{
  assert.equal(items.length,registry.length+destinations.length);
  assert.equal(new Set(items.map(i=>i.key)).size,items.length);
  assert.equal(new Set(items.map(i=>i.url)).size,items.length);
  assert.deepEqual(items.filter(i=>i.record).map(i=>i.record.id),registry.map(i=>i.id));
  for(const [q,path] of [["Fed decisions","replay/fed"],["MTA subway","replay/transit"],
    ["first 5 minutes","opening"],["option scenarios","?desk=options"],["combined factor","?focus=factor-blend"],
    ["gas storage","natural-gas"],["weather map","weather-map"],["cotton map","cotton-forecast"]]){
    assert.ok(find({q}).some(i=>i.url.endsWith(path)),q);
  }
});
test("lead-lag result is a separate searchable study and the scanner is a tool",()=>{
  const pick=find({kind:"Study",q:"XOM CVX covariance",status:"negative_result"});
  assert.deepEqual(pick.map(i=>i.url),["/experiments/MARKET-LEAD-LAG-001"]);
  assert.ok(find({kind:"Study",sort:"registered"}).slice(0,6).some(item=>item.key===pick[0].key));
  assert.equal(find({kind:"Study",q:"market relationships follow-up"}).length,5);
  assert.equal(find({kind:"Tool",q:"Market relationships"})[0].url,"/experiments/relationships");
});
test("embedded studies keep all records and route to embedded tools with the same vote keys",()=>{
  const offline=directory(registry,true);
  assert.equal(offline.filter(item=>item.record).length,registry.length);
  assert.ok(offline.some(item=>item.url==="/experiments/relationships"));
  assert.ok(!offline.some(item=>item.external||/\/(weather-map|corn-chain|research-signals)$/.test(item.url)));
  assert.equal(offline.find(item=>item.url==="/experiments/company-growth").key,
    items.find(item=>item.url==="/research/company-growth/index.html").key);
});
test("format, status, search, votes and stable ordering work together",()=>{
  const votes=new Set([items[4].key]);
  assert.equal(find({sort:"votes"},votes)[0].key,items[4].key);
  assert.deepEqual(find({votes:"mine"},votes).map(i=>i.key),[items[4].key]);
  const transit=items.find(i=>i.url==="/experiments/replay/transit");
  assert.equal(find({q:"weather",sort:"votes"},new Set([transit.key]))[0].key,transit.key);
  const maps=find({kind:"Map"});
  assert.equal(maps.filter(item=>item.url.startsWith("/markets?")).length,9);
  assert.equal(maps.filter(item=>item.url.startsWith("/experiments/")).length,5);
  assert.equal(maps.length,14);
  assert.equal(find({kind:"Study"}).length,registry.length);
  assert.equal(find({q:"fed decisions"},votes)[0].url,"/experiments/replay/fed");
  assert.equal(find({status:"__proto__"}).length,0);
  assert.equal(find({sort:"registered"})[0].record.createdAt,registry.map(r=>r.createdAt).sort().at(-1));
  assert.deepEqual([...parseVotes("broken")],[]);
  assert.deepEqual([...parseVotes('[1,"study:xyz","study:xyz",null,"__proto__"]')],["study:xyz"]);
});
test("a sector spread requires a complete universe and three peers with actual evidence",()=>{
  const rows=[0.92,0.70,0.80,0.50,0.85].map((final_score,i)=>({sector:"Food",ticker:"T"+i,final_score,signal_scores:{momentum:0.2}}));
  rows[4].gate_flags={signal_evidence:false};
  const spread=sectorSpread(rows[0],rows,5);
  assert.equal(spread.n,3);
  assert.ok(Math.abs(spread.gap-22)<1e-9);
  assert.equal(sectorSpread(rows[0],rows.slice(0,4),5),null);
  assert.equal(sectorSpread(rows[0],[...rows,rows[1]],6),null);
  assert.equal(sectorSpread(rows[4],rows,5),null);
  assert.equal(sectorSpread(rows[0],rows.slice(0,3),3),null);
  rows[1].signal_scores={};
  assert.equal(sectorSpread(rows[0],rows,5),null);
  rows[1].gate_flags={signal_evidence:true};
  assert.equal(sectorSpread(rows[0],rows,5).n,3);
  rows[0].signal_scores={};
  assert.equal(sectorSpread(rows[0],rows,5),null);
});
test("signals never depend on the future outcome and reject invalid baselines",()=>{
  assert.equal(plantingSignal({predicted:60,benchmark:55,actual:45}),5);
  assert.equal(plantingSignal({predicted:60,benchmark:55,actual:99}),5);
  assert.deepEqual(["raise","hold","cut","other"].map(policySignal),[1,0,-1,null]);
  assert.equal(weatherAdjustment({with_precip:30,calendar_only:40,rides:60}),-10);
  assert.equal(errorReduction([]),null);
  assert.equal(errorReduction([{model:3,baseline:4,actual:4}]).percent,null);
  assert.equal(errorReduction([{model:NaN,baseline:4,actual:4}]),null);
});
test("research diagnostics reproduce saved planting errors and the negative weather result",()=>{
  const corn=read("../src/data/cornReplay.json");
  const crop=errorReduction(corn.rows.map(r=>({actual:r.actual,model:r.predicted,baseline:r.benchmark})));
  assert.equal(+crop.model.toFixed(5),corn.summary.mae);
  assert.equal(+crop.baseline.toFixed(5),corn.summary.benchmarkMae);
  const rides=read("../src/data/transitRows.json");
  const transit=errorReduction(rides.map(r=>({actual:r.rides,model:r.with_precip,baseline:r.calendar_only})));
  assert.equal(+transit.percent.toFixed(3),read("../src/data/transitSummary.json").test_2025.all.mae_improvement_pct);
  assert.equal(+transit.percent.toFixed(2),-0.93);
});
