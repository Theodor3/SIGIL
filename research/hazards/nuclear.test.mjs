import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {starts,window,build} from './nuclear.mjs';
const ui=new URL('../../web/src/components/Markets/nuclear.json',import.meta.url);
const archive=JSON.parse(fs.readFileSync(fs.existsSync(ui)?ui:new URL('./nuclear.json',import.meta.url)));
test('only consecutive observations establish zero output, gap truncates duration',()=>{
 const s=starts([['20250304',100],['20250301',0],['20250302',100],['20250305',10],['20250306',100],['20250307',0]]);
 assert.deepEqual(s,[{date:'2025-03-02',days:1,partial:true},{date:'2025-03-06',days:1,partial:false}]);
});
test('stock, sector and market aligned to same dates, no quote substitution',()=>{
 const prices={SPY:{a:10,b:11},XLU:{a:50,b:49},A:{a:100,b:101}};
 assert.deepEqual(window(prices,'A',['a','b'],0,1),{through:'b',stock:1,index:-2,excess:3,spy:10});
 assert.equal(window(prices,'A',['a','b'],0,2),null);
 delete prices.XLU.b;
 assert.equal(window(prices,'A',['a','b'],0,1),null);
});
test('archive ownership coverage and no duplicate issuer baselines',()=>{
 const {units,events,summary}=archive;
 assert.equal(new Set(units.map(u=>u.plant)).size,42);
 assert.equal(new Set(units.map(u=>u.ticker)).size,13);
 assert.equal(new Set(units.map(u=>u.id)).size,73);
 assert.equal(events.length,433);
 assert.equal(new Set(events.map(e=>e.ticker+e.base)).size,433);
 assert.equal(events.reduce((n,e)=>n+e.reports.length,0),439);
 for(const e of events){
   assert.ok(e.units.every(id=>units.some(u=>u.id===id&&u.ticker===e.ticker&&u.pct>0)));
   assert.ok(e.windows.every(w=>!w||(w.through>e.base&&Math.abs(w.excess-w.stock+w.index)<.002)));
 }
 assert.deepEqual(summary.map(s=>[s.count,s.under]),[[432,218],[432,215],[430,207]]);
});
test('reproduce pinned historical archive',{skip:!process.env.NUC_STATUS||!process.env.NUC_PRICES},()=>{
 assert.deepEqual(build(fs.readFileSync(process.env.NUC_STATUS),JSON.parse(fs.readFileSync(process.env.NUC_PRICES))),archive);
});
