// Run from the integration checkout with node research/integration/sector-audit.mjs <work>
// Independent implementation using only the protocol, explicit universe and provider receipts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const archive = process.argv[2];
assert.ok(archive, 'Pass the work directory containing long/raw and equities/raw');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const local = rel => json(new URL(rel,import.meta.url));
const universe = local('../overnight/grouping.json').top_ideas;
const sectors = [...new Set(universe.map(stock=>stock.sector))].sort();
assert.equal(universe.length,36);
assert.equal(new Set(universe.map(stock=>stock.ticker)).size,36);
assert.equal(sectors.length,6);
let sources=0;
function readBatch(symbol, series){
  assert.match(symbol,/^[A-Z]+$/);
  const base = join(archive,series,'raw',symbol);
  const receipt = json(base+'.receipt'), content = readFileSync(base+'.json');
  assert.equal(receipt.size,content.length);
  assert.equal(receipt.sha256,createHash('sha256').update(content).digest('hex'));
  const query = series==='long'?'period1=1455926400&period2=1771545600':'range=2y';
  assert.equal(receipt.sourceUrl,'https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+'?'+query+'&interval=1d');
  assert.equal(new Date(receipt.receivedUtc).toISOString().slice(0,10),'2026-12-22');
  const record = JSON.parse(content).chart.result[0];
  assert.deepEqual([record.meta.symbol,record.meta.currency,record.meta.dataGranularity],[symbol,'USD','1d']);
  const values = record.indicators.adjclose[0].adjclose;
  assert.equal(record.timestamp.length,values.length);
  const out = new Map();
  for(const [index,ts] of record.timestamp.entries()){
    const day = new Date(ts*1000).toISOString().slice(0,10);
    assert.ok(!out.has(day) && Number.isFinite(values[index]) && values[index]>0);
    out.set(day,values[index]);
  }
  sources++;
  return out;
}

const dates=[];
function prices(symbol){
  const old=readBatch(symbol,'long'), recent=readBatch(symbol,'equities');
  const later=[...recent.keys()].filter(d=>d<='2026-12-21').sort().slice(-253);
  const overlap=later.filter(d=>old.has(d));
  assert.equal(overlap.length,42);
  const anchor=overlap.at(-1);
  const rescale=recent.get(anchor)/old.get(anchor);
  for(const d of overlap) assert.ok(Math.abs(old.get(d)*rescale/recent.get(d)-1)<1e-5);
  const all=[...old.keys()].sort().filter(d=>d<later[0]).concat(later);
  if(!dates.length) dates.push(...all);
  assert.deepEqual(all,dates);
  return all.map(d=>d<later[0]?old.get(d)*rescale:recent.get(d));
}
const market=prices('SPY');
const assets=universe.map(({ticker,sector})=>({ticker,sector,p:prices(ticker)}));
assert.equal(dates.length,2725);
assert.equal(dates.at(-1),'2026-12-21');
assert.equal(sources,74);

const mean = xs=>xs.reduce((s,x)=>s+x,0)/xs.length;
// One pass over daily returns, from oldest to most recent, using Welford's recurrence.
function metrics(asset, entry){
  const {p,ticker,sector}=asset;
  let mu=0,m2=0,n=0;
  for(let j=entry-63; j<entry; j++){
    const x=(p[j]-p[j-1])/p[j-1], delta=x-mu;
    mu+=delta/++n;
    m2+=delta*(x-mu);
  }
  assert.ok(m2>0 && Number.isFinite(m2));
  const inv=Math.sqrt((n-1)/m2);
  const score=(p[entry-22]-p[entry-127])/p[entry-127];
  const gain=(p[entry+21]-p[entry])/p[entry];
  return {ticker,sector,score,inv,gain};
}
function portfolios(eligible,entry){
  const groups=Object.groupBy(eligible,s=>s.sector);
  const relative=new Map();
  for(const list of Object.values(groups)){
    const center=mean(list.map(s=>s.score));
    for(const s of list) relative.set(s,s.score-center);
  }
  const top=metric=>eligible.toSorted((a,b)=>metric(b)-metric(a)||a.ticker.localeCompare(b.ticker,'en')).slice(0,6);
  const plain=top(s=>s.score), adjusted=top(s=>relative.get(s));
  const equal=list=>mean(list.map(s=>s.gain));
  const weighted=list=>mean(list.map(s=>s.inv*s.gain))/mean(list.map(s=>s.inv));
  return [equal(plain), equal(adjusted), weighted(plain), weighted(adjusted), equal(eligible), market[entry+21]/market[entry]-1];
}
// All 2,520 distinct decision dates are cached once. Shifted series pick every 21st row.
const candidates=Array.from({length:2520},(_,i)=>{
  const entry=dates.length-22-i;
  return {entry, metrics:assets.map(s=>metrics(s,entry))};
});
function history(keep){
  return candidates.map(r=>portfolios(r.metrics.filter(keep),r.entry));
}
function panel(history,cost,span){
  const bounds={all:[0,120],early:[0,60],late:[60,120]};
  const [first,stop]=bounds[span];
  return Array.from({length:21},(_,offset)=>{
    const newest=offset+21*(120-stop), oldest=offset+21*(119-first);
    const start=dates[candidates[oldest].entry],end=dates[candidates[newest].entry+21];
    const years=(Date.parse(end)-Date.parse(start))/(365.25*86400_000);
    const annual=[],drawdown=[];
    for(let arm=0;arm<6;arm++){
      let logNav=0, high=0, low=0;
      for(let j=oldest;j>=newest;j-=21){
        logNav+=Math.log1p(history[j][arm]-cost*0.0001);
        high=Math.max(high,logNav);
        low=Math.min(low,logNav-high);
      }
      annual.push(Math.expm1(logNav/years));
      drawdown.push(Math.expm1(low));
    }
    return {offset,start,end,annual,drawdown};
  });
}
function stats(rows,arm,control=0){
  const gaps=rows.map(x=>100*(x.annual[arm]-x.annual[control])).sort((x,y)=>x-y);
  return {wins:gaps.filter(g=>g>0).length,medianPp:gaps[10]};
}
const complete=history(()=>true);
const report=local('../../web/src/data/sectorRisk.json');
assert.deepEqual(report.arms,['Momentum','Sector only','Risk only','Combined','All 36','SPY']);
assert.equal(report.sessions,dates.length);
assert.equal(report.groups,sectors.length);
assert.equal(report.asOf,dates.at(-1));
assert.equal(report.panels.length,6);
let maxError=0, comparisons=0, pass=true;
for(const cost of [10,25]) for(const span of ['all','early','late']){
  const {rows}=report.panels.find(p=>p.cost===cost && p.span===span);
  assert.equal(rows.length,21);
  const check=panel(complete,cost,span);
  for(const expected of check){
    const saved=rows.find(x=>x.offset===expected.offset);
    assert.deepEqual([saved.start,saved.end],[expected.start,expected.end]);
    for(const key of ['annual','drawdown']){
      assert.equal(saved[key].length,6);
      for(let j=0;j<6;j++){
        const err=Math.abs(expected[key][j]-saved[key][j]);
        assert.ok(Number.isFinite(saved[key][j]) && err<1e-10,JSON.stringify({cost,span,offset:expected.offset,key,j,err}));
        maxError=Math.max(maxError,err);
        comparisons++;
      }
    }
  }
  for(const control of [0,4]){
    const st=stats(check,3,control);
    if(cost===10 && span==='all') pass &&= st.wins>=15;
    else if(cost===10 || span==='all') pass &&= st.medianPp>0;
  }
}
assert.equal(pass,report.pass);
assert.equal(comparisons,1512);
const sensitivity=[];
for(const excluded of ['None','MSFT and NVDA',...sectors]){
  const keep = s=>excluded==='MSFT and NVDA'?!['MSFT','NVDA'].includes(s.ticker):s.sector!==excluded;
  const modified=excluded==='None'?complete:history(keep);
  const rows=panel(modified,10,'all');
  const sector=stats(rows,1), combined=stats(rows,3);
  sensitivity.push({excluded,stocks:assets.filter(keep).length,sectorWins:sector.wins,sectorPp:sector.medianPp,
    combinedWins:combined.wins,combinedPp:combined.medianPp});
}
console.log(JSON.stringify({sources,comparisons,maxError,pass,sensitivity},null,2));
