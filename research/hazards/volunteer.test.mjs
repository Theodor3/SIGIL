import assert from 'node:assert/strict';
import test from 'node:test';
import {aggregate} from './volunteer.mjs';
const at=Date.parse('2026-12-29T05:10:00Z');
const row=(source,mmsi,position_age_s,x=23.2)=>({x,y:59.8,asOf:at,p:{source,mmsi,position_age_s,kind:'vessel'}});
test('only volunteer observations with valid position ages are aggregated',()=>{
 const a=aggregate([row('station',1,10),row('udp',1,5,24.8),row('aishub',2,0),row('aisstream',3,0),row('udp',4,1801),row('unknown',5,0),row('peer',6,0,24.9),row('station',7,undefined)],at);
 assert.equal(a.reports,2);
 assert.deepEqual(a.cells,[{x:24.5,y:59.5,n:2,time:at}]);
 assert.ok(a.license.includes('odbl'));
});
test('missing evidence is not zero',()=>assert.throws(()=>aggregate([row('aishub',3,3)],at)));
