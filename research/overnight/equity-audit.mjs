// Usage: node equity-audit.mjs [snapshot.json] [raw-folder] [reference-SPY.json] [grouping.json]
// Private, local inputs. No requests, application imports, credentials or mutations.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const home = dirname(fileURLToPath(import.meta.url));
const [snap=join(home,'equities/snapshot.json'),raw=join(home,'equities/raw'),
  spy=join(home,'feeds/SPY.json'),basket=join(home,'grouping.json')] = process.argv.slice(2);
const read = p => JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const dayFmt = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const day = t => dayFmt.format(t*1000);
const sha = b => createHash('sha256').update(b).digest('hex');
const src = read(snap);
const groups = new Map(read(basket).top_ideas.map(r=>[r.ticker,r.sector]));
assert.equal(groups.size,36);
assert.deepEqual([...src.rows,...src.omitted].map(r=>r.ticker).sort(),[...groups.keys()].sort());
assert.equal(src.rows.length+src.omitted.length,36);
assert.ok(src.rows.length>0 && src.omitted.every(x=>x.reason));
const benchmark = read(spy).chart.result[0];
assert.equal(benchmark.meta.symbol,'SPY');
const calendar = benchmark.timestamp.map(day).filter(d=>d<=src.asOf).slice(-253);
assert.equal(calendar.at(-1),src.asOf);
assert.equal(calendar.length,253);
assert.equal(new Set(calendar).size,253);
assert.ok(calendar.every((d,i)=>!i||calendar[i-1]<d));
const rawByHash = new Map();
for(const e of readdirSync(raw,{withFileTypes:true})){
  if(!e.isFile())continue;
  const b=readFileSync(join(raw,e.name));
  rawByHash.set(sha(b),b);
}
const moves=[],summary=[],sessions=new Set(),hours=new Set(),ohlcIssues=[],adjustmentJumps=[];
let compared=0,maxDelta=0;
for(const r of src.rows){
  const {ticker,sector,bars}=r;
  assert.equal(groups.get(ticker),sector);
  assert.equal(bars.length,253,ticker+' length');
  assert.deepEqual(bars.map(b=>b.date),calendar,ticker+' calendar');
  const source = new URL(r.sourceUrl);
  assert.equal(source.protocol,'https:');
  assert.ok(['query1.finance.yahoo.com','query2.finance.yahoo.com'].includes(source.hostname));
  assert.equal(source.pathname,'/v8/finance/chart/'+ticker);
  const bytes=rawByHash.get(r.sha256);
  assert.ok(bytes,ticker+' raw hash mismatch');
  const receipt=read(join(raw,ticker+'.receipt'));
  assert.equal(receipt.sha256,r.sha256);
  assert.equal(receipt.size,bytes.length);
  assert.equal(receipt.receivedUtc,r.receivedUtc);
  assert.equal(receipt.sourceUrl,r.sourceUrl);
  const chart=JSON.parse(bytes).chart;
  assert.equal(chart.error,null);
  const {meta,timestamp,indicators}=chart.result[0];
  assert.equal(meta.symbol,ticker);
  assert.equal(meta.currency,'USD');
  assert.equal(meta.exchangeTimezoneName,'America/New_York');
  assert.equal(meta.dataGranularity,'1d');
  assert.ok(Date.parse(r.receivedUtc) > Date.parse(src.asOf+'T21:00:00Z'));
  assert.ok(Date.parse(src.generatedUtc)>=Date.parse(r.receivedUtc));
  const stamps=timestamp.map(day);
  assert.equal(new Set(stamps).size,stamps.length,ticker+' duplicated source session');
  const idx=new Map(stamps.map((d,i)=>[d,i]));
  const q=indicators.quote[0],a=indicators.adjclose[0].adjclose;
  let maxAbs=0;
  for(const [i,b] of bars.entries()){
    const k=idx.get(b.date);
    assert.ok(k!==undefined,ticker+' missing '+b.date);
    sessions.add(b.date);
    hours.add(new Date(timestamp[k]*1000).toISOString().slice(11,16));
    assert.ok(Number.isSafeInteger(b.volume)&&b.volume>0,ticker+' volume');
    assert.equal(b.volume,q.volume[k]);
    if(![q.open[k],q.high[k],q.low[k]].every(n=>Number.isFinite(n)&&n>0)
      || q.low[k]>Math.min(q.close[k],q.open[k]) || q.high[k]<Math.max(q.close[k],q.open[k]))
        ohlcIssues.push({ticker,date:b.date});
    for(const [name,expected] of [['close',q.close[k]],['adj',a[k]]]){
      assert.ok(Number.isFinite(b[name])&&b[name]>0&&Number.isFinite(expected)&&expected>0);
      maxDelta=Math.max(maxDelta,Math.abs(b[name]-expected));
      assert.ok(Math.abs(b[name]-expected)<0.00001,ticker+' '+b.date+' '+name+' price mismatch');
    }
    if(i){
      const change=100*(b.adj/bars[i-1].adj-1);
      const drift=change-100*(b.close/bars[i-1].close-1);
      if(Math.abs(drift)>=3)adjustmentJumps.push({ticker,date:b.date,drift:+drift.toFixed(4)});
      maxAbs=Math.max(maxAbs,Math.abs(change));
      if(Math.abs(change)>=15)moves.push({ticker,day:b.date,change:+change.toFixed(4),rawChange:+(100*(b.close/bars[i-1].close-1)).toFixed(4)});
    }
    compared++;
  }
  const ret=n=>+(100*(bars.at(-1).adj/bars.at(-1-n).adj-1)).toFixed(6);
  summary.push({ticker,d1:ret(1),d5:ret(5),d21:ret(21),maxAbs:+maxAbs.toFixed(4)});
}
const comparisons=['d1','d5','d21'].map(k=>{
  const order=summary.toSorted((a,b)=>a[k]-b[k]);
  return {window:k,low:order[0].ticker,min:order[0][k],high:order.at(-1).ticker,max:order.at(-1)[k],
    aboveZero:order.filter(x=>x[k]>0).length,belowZero:order.filter(x=>x[k]<0).length};
});
console.log(JSON.stringify({asOf:src.asOf,first:calendar[0],tickers:src.rows.length,omitted:src.omitted,
  nSessions:sessions.size,compared,maxDelta,barStampsUtc:[...hours],comparisons,moves,ohlcIssues,adjustmentJumps,summary},null,2));
