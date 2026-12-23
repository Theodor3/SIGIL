// Run under Node 24+ with local research receipts. No service, credentials or network.
import { volumeStudy, rules } from '../../web/src/lib/volumeStudy.ts';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const dir=process.argv[2];
const symbols=JSON.parse(readFileSync(new URL('./grouping.json',import.meta.url))).top_ideas;
const receipts={};
function load(ticker) {
  const bytes=readFileSync(join(dir,ticker+'.json'));
  const meta=JSON.parse(readFileSync(join(dir,ticker+'.receipt')));
  assert.equal(meta.sourceUrl,'https://query1.finance.yahoo.com/v8/finance/chart/'+ticker+'?period1=1455926400&period2=1771545600&interval=1d');
  assert.equal(bytes.length,meta.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),meta.sha256);
  receipts[ticker]=meta;
  const chart=JSON.parse(bytes).chart.result[0];
  assert.equal(chart.meta.symbol,ticker);
  assert.equal(chart.meta.dataGranularity,'1d');
  assert.equal(chart.meta.currency,'USD');
  const q=chart.indicators.quote[0],adj=chart.indicators.adjclose[0].adjclose;
  const bars=chart.timestamp.map((ts,i)=>({date:new Date(ts*1000).toISOString().slice(0,10),adj:adj[i],close:q.close[i],volume:q.volume[i]})).slice(-2143);
  assert.equal(bars.length,2143);
  assert.equal(bars.at(-1).date,'2026-02-19');
  for(const [i,b] of bars.entries()){
    assert.ok(Number.isFinite(b.adj)&&b.adj>0&&Number.isSafeInteger(b.volume)&&b.volume>0);
    if(i)assert.ok(b.date>bars[i-1].date && Date.parse(b.date)-Date.parse(bars[i-1].date)<=5*86400000);
  }
  return bars;
}
const calendar=load('SPY').map(b=>b.date);
const rows=symbols.map(({ticker})=>{
  const bars=load(ticker);
  assert.deepEqual(bars.map(b=>b.date),calendar);
  return {ticker,bars};
});
assert.equal(new Set(rows.map(r=>r.ticker)).size,36);
const replay=offset=>volumeStudy({rows:rows.map(r=>({...r,bars:r.bars.slice(20-offset,2143-offset)})),omitted:[]},10);
const test=replay(0);
assert.equal(test.windows.length,100);
function stats(windows){
  const returns={};
  for(const r of rules){
    let wealth=1,peak=1,maxDrawdown=0;
    for(const w of windows){
      wealth*=1+w.net(r);
      peak=Math.max(peak,wealth);
      maxDrawdown=Math.min(maxDrawdown,wealth/peak-1);
    }
    returns[r]={total:wealth-1,annualized:wealth**(12/windows.length)-1,maxDrawdown};
  }
  return {start:windows[0].entry,end:windows.at(-1).exit,periods:windows.length,
    vsMomentum:windows.filter(w=>w.net('Combined')>w.net('Momentum')).length,
    vsBasket:windows.filter(w=>w.net('Combined')>w.net('Basket')).length,returns};
}
const {windows}=test;
// Post-hoc stability check. These use overlapping return histories, never count them as independent trials.
const phase=Array.from({length:21},(_,i)=>stats(replay(i).windows));
const timing=phase.map((p,offset)=>({offset,start:p.start,end:p.end,
  deltaMomentum:p.returns.Combined.annualized-p.returns.Momentum.annualized,
  deltaBasket:p.returns.Combined.annualized-p.returns.Basket.annualized}));
console.log(JSON.stringify({first:stats(windows.slice(0,50)),second:stats(windows.slice(50)),all:stats(windows),
  timing,
  windows:windows.map(w=>({decision:w.date,entry:w.entry,exit:w.exit,net:Object.fromEntries(rules.map(r=>[r,w.net(r)]))})),receipts}));
