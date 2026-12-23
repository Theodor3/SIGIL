import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arms, joinSeries, select, cycle, performance, evaluate } from './sector-risk.mjs';

const report = JSON.parse(readFileSync(new URL('../../web/src/data/sectorRisk.json', import.meta.url)));
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-12, String(a) + ' vs ' + b);
const synthetic = () => ['G','F','E','D','C','B','A'].map((ticker,i) => ({
  ticker, sector: i < 3 ? 'One' : 'Two', prices: Array.from({length:149}, (_,j) => 100 + (j % 2)*(i+1)),
}));

test('splice uses the newer adjustment basis and rejects mismatched overlaps', () => {
  const older = Array.from({length:25}, (_,i) => ({date:String(i+10),adj:50,close:100}));
  const newer = Array.from({length:30}, (_,i) => ({date:String(i+15),adj:100,close:100}));
  const joined = joinSeries(older,newer);
  assert.equal(joined.length,35);
  assert.ok(joined.every(r => r.adj === 100));
  newer[5].adj *= 1.01;
  assert.throws(()=>joinSeries(older,newer), /Adjustment break/);
  assert.throws(()=>joinSeries(older.slice(0,24),newer), /Overlap/);
});

test('mean-centering, tie order, weight sums, and no future prices in selection', () => {
  const stocks = synthetic();
  // Equal momentum in a sector must yield six names in ascending order.
  for (const s of stocks) s.prices[105] = 102;
  const picks = select(stocks,126);
  for (const arm of picks) close(arm.reduce((s,x) => s+x.weight,0),1);
  assert.equal(picks[0].map(x=>x.ticker).join(''),'ABCDEF');
  assert.equal(picks[1].map(x=>x.ticker).join(''),'ABCDEF');
  assert.ok(picks[2][0].weight < picks[2][5].weight);
  const prior = picks.map(list => list.map(x=>[x.ticker,x.weight]));
  stocks[0].prices[148] *= 100;
  assert.deepEqual(select(stocks,126).map(list=>list.map(x=>[x.ticker,x.weight])),prior);
  // A negative absolute return can lead its own sector.
  for(const [i,s] of stocks.entries()) s.prices[105]=[98,60,60,115,116,117,118][i];
  assert.equal(select(stocks,126)[1][0].ticker,'G');
  assert.equal(select(stocks,126)[0][0].ticker,'A');
  stocks[3].prices.fill(10);
  assert.throws(()=>select(stocks,126),/volatility/);
});

test('next close entry, t+22 exit, repeated fee and rebalance drawdown', () => {
  const stocks = synthetic();
  for(const s of stocks) { s.prices[127] = 50; s.prices[148] = 55; }
  const spy = stocks[0].prices.slice();
  spy[148] = 40;
  const gross = cycle(stocks,spy,126);
  gross.slice(0,5).forEach(v=>close(v,.1));
  close(gross[5],-.2);
  const stats = performance([.05,-.2],10,365.25);
  close(stats.drawdown,-.201);
  close(stats.annual,1.049*.799-1);
});

test('retained report spans aligned 120-cycle grids and independently reset halves', () => {
  assert.equal(report.sourceHash,'93079f00272b6090927635776991d1610d6000b6d25e2365ff358df213cafcc0');
  assert.equal(report.sessions,2725);
  assert.deepEqual(report.arms, arms);
  assert.equal(report.panels.length,6);
  for (const cost of [10,25]) {
    const [all,first,last] = ['all','early','late'].map(span => report.panels.find(p=>p.span===span && p.cost===cost).rows);
    for (const grid of [all,first,last]) {
      assert.equal(grid.length,21);
      assert.ok(grid.every((r,i)=>r.offset===i && (!i||r.start<grid[i-1].start) &&
        r.start<r.end && r.drawdown.every(d=>d<=0 && d>-1)));
    }
    assert.equal(all[0].end,report.asOf);
    const multiple=(row,index)=>(1+row.annual[index])**((Date.parse(row.end)-Date.parse(row.start))/86400000/365.25);
    for (const [i,full] of all.entries()) {
      assert.equal(first[i].start,full.start);
      assert.equal(first[i].end,last[i].start);
      assert.equal(last[i].end,full.end);
      arms.forEach((_,j)=>close(multiple(full,j),multiple(first[i],j)*multiple(last[i],j)));
    }
    const wins=(a,b)=>all.filter(x=>x.annual[a]>x.annual[b]).length;
    assert.equal(wins(3,0),4);
    assert.equal(wins(3,4),21);
    assert.equal(wins(1,0),17);
  }
  assert.equal(evaluate(report.panels),false);
  assert.equal(report.pass,false);
});

test('both benchmarks must pass and zero gaps fail strict progression', () => {
  const panels = structuredClone(report.panels);
  for (const p of panels) for (const row of p.rows) row.annual = [0,0,0,.1,0,0];
  assert.equal(evaluate(panels),true);
  for (const row of panels[0].rows.slice(0,6)) row.annual[4] = .1;
  assert.equal(evaluate(panels),true);
  panels[0].rows[6].annual[4]=.1;
  assert.equal(evaluate(panels),false);
  panels[0].rows[6].annual[4]=0;
  for (const row of panels[2].rows.slice(0,11)) row.annual[0]=.1;
  assert.equal(evaluate(panels),false);
});
