import test from 'node:test';
import assert from 'node:assert/strict';
import { matchCase, seasonalCheck } from '../src/components/CropChain/chain.ts';
import { weatherWeeks } from '../src/components/CropChain/weather.ts';
import { marketEvents } from '../src/components/CropChain/market.ts';

test('only pair identical observation weeks, USDA releases, forecast inputs and national levels',()=>{
  const weeks=['2024-05-12','2024-05-19'];
  assert.deepEqual(weeks.map(w=>matchCase(w).event.surprise),[-10,5]);
  assert.deepEqual(weeks.map(w=>matchCase(w).weather.statePlanted),[57,78]);
  assert.equal(matchCase('2024-05-26'),null);
  const [a,b]=weeks.map(w=>matchCase(w).event);
  for (const overrides of [{release:b.release},{entry:a.release},{exit:a.entry},{targetWeek:b.targetWeek},
    {actual:57},{actual:0.49},{predicted:0.59},{CORN:NaN},{asOf:b.asOf}]) {
    assert.equal(matchCase(weeks[0],weatherWeeks,[{...a,...overrides}]),null);
  }
  assert.equal(matchCase(weeks[0],weatherWeeks,[a,a]),null);
  assert.equal(matchCase(weeks[0],[weatherWeeks[0],...weatherWeeks]),null);
  assert.equal(matchCase(weeks[0],[{...weatherWeeks[0],issue:b.release}]),null);
});
test('seasonality check uses controls only from matching weeks of other years and counts unmatched events',()=>{
  const sample=(targetWeek,slow,CORN)=>({release:targetWeek,targetWeek,slow,CORN,DBA:0,SPY:0});
  const rows=[sample('2021-04-04',true,110),sample('2022-04-03',false,60),sample('2023-04-02',false,100),
    sample('2024-04-07',true,150),sample('2024-04-14',true,850),sample('2023-04-16',false,950)];
  const r=seasonalCheck(rows,10);
  assert.deepEqual([r.pairs.length,r.controls,r.all.trades],[2,2,3]);
  assert.deepEqual([r.matched,r.baseline,r.difference],[120,70,50]);
  assert.equal(seasonalCheck([rows[0]],10).difference,null);
  assert.equal(seasonalCheck([],10).range,null);
});
test('full archive seasonal gap uses bp and a single round-trip charge on each side',()=>{
  const r=seasonalCheck(marketEvents,10);
  assert.deepEqual([r.all.reports,r.all.trades,r.others,r.pairs.length,r.controls],[88,38,50,37,49]);
  assert.equal((r.all.CORN/100).toFixed(2),'-0.37');
  assert.equal((r.difference/100).toFixed(2),'-0.47');
  assert.deepEqual(r.range.map(x=>(x/100).toFixed(2)),['-0.58','-0.11']);
  const high=seasonalCheck(marketEvents,25);
  assert.ok(Math.abs(high.difference-r.difference)<1e-9);
  assert.ok(Math.abs(r.matched-high.matched-15)<1e-9);
});
