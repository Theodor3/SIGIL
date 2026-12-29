import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aggregate} from './flows.mjs';
const locations='portid,portname,X,Y\na,Example,35,-21';
const header='portid,date,n_total,n_tanker,n_container';
const records=Array.from({length:15},(_,i)=>'a,2026/12/'+String(i+1).padStart(2,'0')+','+(i<7?'0,0,0':'4,2,1'));
const run=(data,day='2026-12-14')=>aggregate([header,...data].join('\n'),locations,day);
test('Seven-day windows exclude future rows and handle zero baseline',()=>{
 const {rows:[a],end}=run(records);
 assert.equal(end,'2026-12-14');
 assert.deepEqual([a.current,a.prior,a.tankers,a.containers,a.changePct],[28,0,14,7,null]);
 const b=run(records,'2026-12-20');
 assert.equal(b.lagDays,5);
 assert.equal(b.rows[0].changePct,600);
});
test('Reject holes, duplicate site dates and empty counts',()=>{
 assert.throws(()=>run(records.slice(1)),/Incomplete/);
 assert.throws(()=>run([...records,records[0]]),/Duplicate/);
 assert.throws(()=>run([records[0].replace('0,0,0',',0,0'),...records.slice(1)]),/Incomplete/);
});
