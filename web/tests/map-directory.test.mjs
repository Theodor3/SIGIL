import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {directory,filterDirectory} from '../src/lib/studyDirectory.ts';

const read=n=>JSON.parse(readFileSync(new URL('../src/components/Markets/'+n+'.json',import.meta.url)));
test('Studies collects maps with unique links and excludes online layers in offline builds',()=>{
 const lookup=(q='',offline=false)=>filterDirectory(directory([],offline),new URLSearchParams('kind=Map&q='+q),new Set());
 const maps=lookup();
 assert.equal(new Set(maps.map(m=>m.url)).size,maps.length);
 assert.ok(maps.length>=14);
 assert.equal(lookup('',true).some(m=>m.url.startsWith('/markets?')),false);
 assert.ok(lookup('portwatch').some(m=>m.url.endsWith('mode=Ports')));
 for(const layer of ['Jets','Connections','Night lights','Heat map','Chokepoints','Baltic AIS','Ships']){
  assert.ok(maps.some(m=>new URL(m.url,'https://local').searchParams.get('layer')===layer));
 }
});
test('modeled lanes and sourced trade links match PortWatch identifiers',()=>{
 const ids=new Set(read('flows').rows.map(r=>r.id));
 for(const l of read('lanes')){
  assert.ok(l.points.length>1&&l.ids.length);
  for(const i of l.ids)assert.ok(ids.has('chokepoint'+i));
  for(const [x,y] of l.points)assert.ok(Math.abs(x)<=180&&Math.abs(y)<=90);
 }
 for(const [id,rows] of Object.entries(read('cargoLinks'))){
  assert.ok(ids.has(id));
  for(const r of rows)assert.ok(r.commodity&&r.company&&r.ticker&&r.link&&new URL(r.source).protocol==='https:');
 }
 const ports=read('geo/ports');
 assert.ok(ports.length>1800);
 assert.ok(ports.every(p=>Math.abs(p.x)<=180&&Math.abs(p.y)<=90&&p.calls>=0));
});
