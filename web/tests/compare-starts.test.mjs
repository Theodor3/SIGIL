import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compareStarts,drawdownEpisode } from "../src/lib/compareStarts.ts";
const rows=JSON.parse(readFileSync(new URL('../src/data/portfolioStarts.json',import.meta.url)));
test("matches the frozen offset pairs, including both directions",()=>{
  const r=compareStarts([...rows].reverse());
  assert.deepEqual([r.fullWins,r.reducedWins,r.lostWins,r.gainedWins,r.lowerStrategyReturns],[13,7,8,2,16]);
  assert.equal((100*r.medianPairedChange).toFixed(2),'-25.22');
  assert.deepEqual(r.transitions.filter(s=>s.fullState==='loss'&&s.reducedState==='win').map(s=>s.offset),[2,3]);
  assert.equal(rows.filter(r=>r.full>r.simple).length,7);
});
test("rejects missing, duplicate, and nonnumeric pairs; ties count separately",()=>{
  for(const invalid of [{benchmark:null},{offset:1},{reduced:-1.1},{full:'2'}])
    assert.throws(()=>compareStarts([{...rows[0],...invalid},...rows.slice(1)]));
  assert.throws(()=>compareStarts(rows.slice(1)));
  const r=compareStarts(rows.map(({offset})=>({offset,benchmark:0,full:0,reduced:.1})));
  assert.equal(r.gainedWins,20); assert.equal(r.fullWins,0); assert.equal(r.bestPairedChange.offsets.length,20);
});
test('peak, trough and recovery survive later highs, equal troughs and missing data',()=>{
  assert.deepEqual(drawdownEpisode([100,100,50,50,75,100,200,150]),{peak:0,trough:2,recovery:5,drawdown:-.5});
  assert.deepEqual(drawdownEpisode([100,120,90]),{peak:1,trough:2,recovery:null,drawdown:-.25});
  assert.deepEqual(drawdownEpisode([100,101]),{peak:0,trough:0,recovery:null,drawdown:0});
  for(const x of [[],[0],[NaN,10],[10,0],[10,Infinity]]) assert.throws(()=>drawdownEpisode(x));
});
