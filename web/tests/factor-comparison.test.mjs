import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compareFactors, monthlyReturns, correlation} from '../src/lib/factorComparison.ts';
import {evaluateDiversified} from '../src/lib/diversifiedStrategy.ts';

const data=JSON.parse(readFileSync(new URL('../public/research/diversified-history.json',import.meta.url)));
const panel=JSON.parse(readFileSync(new URL('../src/data/factorPanel.json',import.meta.url)));
const parity=process.env.SIGIL_FACTOR_PARITY && JSON.parse(readFileSync(process.env.SIGIL_FACTOR_PARITY));
const initial=evaluateDiversified(data,{costBpsPerSide:10});

test('A return needs two ends and a later session. Ignore a partial month and a missing month.',()=>{
  const series=['2020-01-02','2020-01-31','2020-02-28','2020-03-02','2020-05-29','2020-06-30','2020-07-01']
    .map((date,i)=>({date,strategy:1+i,benchmark:2+i}));
  const rows=monthlyReturns(series);
  assert.deepEqual(rows.map(r=>r.date),['2020-02-28','2020-06-30']);
  assert.equal(rows[0].trend,50);
  assert.ok(Math.abs(rows[0].gap-100/6)<1e-9);
  assert.throws(()=>monthlyReturns([series[0],series[0]]));
  assert.throws(()=>monthlyReturns([{...series[1],date:'2020-02-31'}]));
  assert.throws(()=>monthlyReturns([{...series[1],strategy:0}]));
});

test('Reject stale strategy versions, gaps, malformed values and constant series',()=>{
  assert.throws(()=>compareFactors(panel,'other',initial.equity,'gap'));
  const compare=p=>compareFactors({...panel,...p},initial.version,initial.equity,'trend');
  assert.throws(()=>compare({dates:panel.dates.slice(2)}));
  assert.throws(()=>compare({dates:[panel.dates[0],...panel.dates.slice(2)]}));
  assert.throws(()=>compare({factors:[{...panel.factors[0],returns:panel.dates.map(()=>NaN)}]}));
  assert.equal(correlation(Array.from({length:30},(_,value)=>({value,reference:3}))),null);
  assert.equal(correlation(Array.from({length:23},(_,value)=>({value,reference:value}))),null);
  assert.equal(correlation(Array.from({length:24},(_,value)=>({value,reference:-value}))),-1);
});

test('Known DuckDB comparisons, including disappearing factors, retain exact dates',()=>{
  const full=compareFactors(panel,initial.version,initial.equity,'gap');
  assert.equal(full.matches.length,212);
  assert.equal(new Set(full.matches.map(m=>m.factor.id)).size,212);
  assert.equal(full.eligible,99);
  assert.equal(full.matches.filter(m=>m.r!==null).length,207);
  const row=full.matches.find(m=>m.factor.id==='CustomerMomentum');
  assert.ok(Math.abs(row.r-0.38956236898)<1e-8);
  assert.deepEqual([row.points[0].date,row.points.at(-1).date],['2017-10-31','2025-12-31']);
  const hidden=full.matches.find(m=>m.factor.id==='Mom12m');
  const shifted={...panel,factors:[{...hidden.factor,returns:[null,...hidden.factor.returns.slice(1)]}]};
  assert.equal(compareFactors(shifted,initial.version,initial.equity,'gap').matches[0].points.length,98);
});

test('All four Sigil runs agree with the supplied DuckDB reference', {skip:!parity},()=>{
  let count=0;
  for(const period of ['full','recent']) for(const cost of [10,25]){
    const result=evaluateDiversified(data,{startDate:period==='recent'?'2023-01-01':undefined,costBpsPerSide:cost});
    const expected=parity.filter(row=>row[0]===period && row[1]===cost);
    for(const [idx,mode] of ['trend','fixed','gap'].entries()){
      const {matches,eligible}=compareFactors(panel,result.version,result.equity,mode);
      assert.equal(eligible,period==='full'?99:35);
      assert.equal(matches.filter(m=>m.r!==null).length,expected.length);
      for(const row of expected){
        const actual=matches.find(m=>m.factor.id===row[2]);
        assert.equal(actual.points.length,row[3]);
        assert.ok(actual.r!==null && Math.abs(actual.r-row[4+idx])<1e-7,row[2]);
        count++;
      }
    }
  }
  assert.equal(count,2442);
});
