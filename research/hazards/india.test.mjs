import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {calculate} from './india.mjs';
const file=['./india.json','../../web/src/components/Markets/india.json'].map(name=>new URL(name,import.meta.url)).find(f=>existsSync(f));
const data=JSON.parse(readFileSync(file,'utf8'));
test('NHPC · distinguish unit, plant, event and session counts',()=>{
 assert.equal(data.length,34);
 assert.equal(new Set(data.map(e=>e.id)).size,14);
 assert.equal(new Set(data.map(e=>e.base)).size,33);
 assert.equal(new Set(data.map(e=>e.date)).size,34);
 const units=data.flatMap(e=>e.units);
 assert.equal(units.length,36);
 for(const u of units){
   const actual=(Date.parse(u.returned+'+05:30')-Date.parse(u.start+'+05:30'))/3600000;
   assert.ok(u.hours>=24&&Math.abs(actual-u.hours)<.05);
 }
});
test('NHPC · match August flood and flag overlapping windows',()=>{
 const flood=data.find(e=>e.date==='2025-08-26');
 assert.equal(flood.windows[0].through,'2025-08-28');
 assert.equal(flood.windows[0].excess,-1.024);
 assert.equal(data.filter(e=>e.windows[0].excess<0).length,17);
 assert.equal(data.filter(e=>e.windows[2].overlap).length,27);
 assert.equal(data.filter(e=>e.windows[0].exDividend).length,1);
 assert.ok(data.every(e=>e.windows.every(w=>w.verified&&Math.abs(w.stock-w.index-w.excess)<.002)));
});
test('NHPC · reject wrong headers',()=>assert.throws(()=>calculate('date,price'),/columns/));
test('NHPC · reproduce derived returns from private price file',{skip:!process.env.NHPC_CSV},()=>{
 assert.deepEqual(calculate(readFileSync(process.env.NHPC_CSV,'utf8')),data);
});
