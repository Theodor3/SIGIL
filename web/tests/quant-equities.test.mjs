import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selectionStudy } from "../src/components/QuantTerminal/selection.ts";
import { blendStudy } from "../src/components/QuantTerminal/blend.ts";

const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),"utf8"));
const archive=read("../src/components/QuantTerminal/equityData.json");
const {weekly,fed}=read("../src/components/Markets/books.json");

test("stock release contains indexed snapshots and derived scores only",()=>{
  const {stocks,through}=archive;
  assert.equal(new Set(stocks.map(s=>s.ticker)).size,150);
  assert.equal(stocks.reduce((sum,s)=>sum+s.n,0),386562);
  assert.ok(stocks.some(s=>s.ticker==="EQT"));
  assert.ok(stocks.some(s=>s.ticker==="TTWO"));
  for(const s of stocks){
    assert.equal(s.dates.length,64);
    assert.equal(s.trend.length,64);
    assert.equal(s.trend[0],100);
    assert.equal(s.dates.at(-1),through);
    assert.ok(!("closes" in s));
    assert.match(s.sha256,/^[0-9a-f]{64}$/);
    const v=s.stats;
    assert.ok(v.trainEnd<v.split && v.split<v.testEnd && v.testEnd<=through);
    assert.equal(v.testN,v.high.n+v.low.n);
    for(const score of Object.values(v.scores))assert.ok(score.qlike>=0&&score.forecastVol>=0);
    for(const r of [s.oilCorr,s.gasCorr])assert.ok(Number.isFinite(r)&&Math.abs(r)<=1);
  }
  const q=stocks.filter(s=>Math.min(s.stats.low.n,s.stats.high.n)>=10);
  assert.equal(q.length,144);
  assert.equal(q.filter(({stats:s})=>s.high.absMove>s.low.absMove).length,109);
  assert.equal(q.filter(({stats:s})=>s.high.excess>s.low.excess).length,80);
});

test("select the early leader using completed exits, not later or spanning returns",()=>{
  const sample=selectionStudy(weekly,10);
  assert.equal(sample.excluded,2);
  assert.equal(sample.rows.length,31);
  assert.equal(sample.mature,99);
  assert.equal(sample.later,148);
  assert.equal(sample.both,0);
  assert.deepEqual(sample.leader.selected,[3]);
  const modified=structuredClone(weekly);
  for(const b of modified.tests.find(t=>t.bps===10).books){
    for(let i=0;i<b.tape.length;i++)if(modified.rows[i].exit>="2024-01-01")b.tape[i][0]=0;
  }
  const changed=selectionStudy(modified,10);
  assert.equal(changed.leader.laterGap,0);
  assert.deepEqual(changed.leader.selected,sample.leader.selected);
  assert.deepEqual(changed.rows.map(r=>r.earlyGap),sample.rows.map(r=>r.earlyGap));
});

test("all 31 frozen choices agree with the stock replay after 2024",()=>{
  for(const source of [weekly,fed])for(const cost of [0,10,25]){
    const {rows}=selectionStudy(source,cost);
    for(const {selected,laterGap} of rows){
      const r=blendStudy(source,selected,cost,2);
      assert.equal(laterGap,r.blend.result-r.basket.result);
    }
  }
});
