import assert from 'node:assert/strict';
import test from 'node:test';
import { decemberCalendar as calendar } from '../src/lib/decemberCalendar.ts';
import { gradePanel, topFiveCredits } from '../src/lib/gradePanel.ts';

const rows=Array.from({length:36},(_,i)=>({ticker:'X'+i,rank:i+1,probability:.75,baseline:.5}));
const forecast={asOf:calendar[0].date,groups:[1,5,20].map(count=>({
  count,unit:"session",expires_at:calendar[count].closeUtc,rows
}))};
const now='2027-01-22T03:00:00Z';

// Synthetic stocks only. The prior dates are padding for the importer, never a trading calendar.
function syntheticPrices(){
  const dates=calendar.map(s=>s.date);
  for (let ms=Date.parse(dates[0])-86400000;dates.length<253;ms-=86400000){
    if(new Date(ms).getUTCDay()%6)dates.unshift(new Date(ms).toISOString().slice(0,10));
  }
  return {generatedUtc:now,asOf:dates.at(-1),omitted:[],rows:rows.map(({ticker},i)=>({
    ticker,sector:"Synthetic",receivedUtc:"2027-01-22T02:00:00Z",sha256:'1'.repeat(64),
    sourceUrl:"https://query1.finance.yahoo.com/v8/finance/chart/"+ticker+"?fixture",
    bars:dates.map(date=>({date,close:100,volume:100,adj:date>forecast.asOf ? (i<4 ? 105 : i<6 ? 103 : 100) : 100}))
  }))};
}

test('allocate fractional realized places exactly at position five',()=>{
  assert.deepEqual(topFiveCredits([1,8,6,6,6,9,6,3]),[0,1,.75,.75,.75,1,.75,0]);
  assert.ok(topFiveCredits(Array(36).fill(0)).every(x=>x===5/36));
  assert.throws(()=>topFiveCredits([1,2,3,NaN,5]));
});

test('the December protocol never shows a partial or early panel',()=>{
  const tape=syntheticPrices();
  for(const asOf of [calendar[1].closeUtc,calendar[5].closeUtc,'2027-01-21T20:59:59Z',calendar[20].closeUtc]){
    assert.equal(gradePanel(forecast,tape,asOf).ready,false);
  }
  const oneBad=structuredClone(forecast);
  oneBad.groups[2].rows[35].baseline=NaN;
  const result=gradePanel(oneBad,tape,now);
  assert.equal(result.ready,false);
  assert.ok(!('periods' in result));
  assert.equal(gradePanel(forecast,{...tape,rows:tape.rows.slice(1)},now).ready,false);
  for(const row of tape.rows)row.bars.at(-4).date='2027-01-18';
  assert.equal(gradePanel(forecast,tape,now).ready,false);
});

test('synthetic full 108 results honor adjusted closes, flat outcomes and split ties',()=>{
  const report=gradePanel(forecast,syntheticPrices(),now);
  assert.equal(report.ready,true);
  assert.equal(report.periods.length,3);
  for(const p of report.periods){
    assert.equal(p.stocks.length,36);
    assert.equal(p.share,.9);
    assert.equal(p.brier,(6*.0625+30*.5625)/36);
    assert.equal(p.baselineBrier,.25);
    assert.equal(p.stocks[6].up,false);
  }
});
