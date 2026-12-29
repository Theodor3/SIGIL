import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {weekly} from './disruptions.mjs';
const data=JSON.parse(readFileSync(process.env.DISRUPTIONS_FILE||new URL('../../web/src/components/Markets/disruptions.json',import.meta.url)));
test('complete Sunday windows use preceding eight weeks, cooldown and first crossing',()=>{
 const rows=['portid,portname,date,n_total'];
 for(let i=0;i<112;i++){
   const day=new Date(Date.parse('2021-11-01')+i*86400000).toISOString().slice(0,10);
   rows.push('chokepoint1,Test,'+day+','+([8,9,11,13].includes(Math.floor(i/7))?7:10));
 }
 const events=weekly(rows.join('\n'),'2022-03-01').events;
 assert.deepEqual(events.map(e=>e.date),['2022-01-02','2022-02-06']);
 assert.equal(events[0].median,70);
 assert.equal(events[0].week,49);
 assert.throws(()=>weekly(rows.slice(0,17).concat(rows.slice(18)).join('\n'),'2022-03-01'),/Missing/);
});
test('all observed returns start after delay, controls precede event and windows never overlap per symbol',()=>{
 assert.equal(data.results.length,11);
 assert.equal(data.signalCount,29);
 for(const r of data.results){
  for(const h of [5,20]){
   let last='';
   const group=r.events.filter(e=>e['status'+h]==='ok');
   assert.equal(group.length,r['n'+h]);
   for(const e of group){
     assert.ok(Date.parse(e.entry)-Date.parse(e.date)>14*86400000);
     assert.ok(e.entry>=last&&e.entry<e['exit'+h]);
     last=e['exit'+h];
     if(e.controlEntry){
       assert.ok(e.controlEntry<e.entry);
       assert.ok(Math.abs(e['adjusted'+h]-e['excess'+h]+e['control'+h])<.001);
     }
   }
   assert.ok(Math.abs(group.reduce((s,e)=>s+e['excess'+h],0)/group.length-r['mean'+h])<.001);
  }
 }
});
