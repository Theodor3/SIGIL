import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {replay} from './reactions.mjs';
const load=file=>JSON.parse(fs.readFileSync(new URL('../../web/src/components/Markets/'+file+'.json',import.meta.url)));
test('maps keep original counts and valid geographic bounds',()=>{
 const {cells}=load('thermal'),{jets}=load('aviation');
 assert.equal(cells.reduce((s,c)=>s+c[2],0),8810);
 assert.equal(jets.length,27);
 for(const [x,y] of [...cells,...jets.map(j=>[j.x,j.y])])assert.ok(Math.abs(x)<=180&&Math.abs(y)<=90);
 for(const j of jets)assert.ok(!('hex' in j||'flight' in j||'r' in j));
});
test('one event per issuer cluster, preserve censored horizons',()=>{
 const rows=load('reactions');
 assert.equal(new Set(rows.map(r=>r.date)).size,8);
 assert.equal(rows.filter(r=>r.type==='Forced').length,3);
 const r=rows.find(r=>r.date==='2025-08-26');
 assert.equal(r.windows[0].through,'2025-08-28');
 assert.equal(r.windows[0].excess,+(100*(78.34/79.84-24500.90/24712.05)).toFixed(3));
 assert.equal(rows.at(-1).windows[0].verified,false);
 assert.deepEqual(rows.at(-1).windows.slice(1),[null,null]);
 for(const row of rows)for(const v of row.windows)if(v)assert.ok(Math.abs(v.stock-v.index-v.excess)<0.002);
});
test('reject duplicate sessions and unavailable baseline',()=>{
 assert.throws(()=>replay([{date:'2019-01-01'},{date:'2019-01-01'}]),/unique/);
 assert.throws(()=>replay([]),/absent/);
});
