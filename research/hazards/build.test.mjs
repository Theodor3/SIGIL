import {test} from 'node:test';
import assert from 'node:assert/strict';
import {km,build} from './build.mjs';
import {readFileSync} from 'node:fs';
const sample=JSON.parse(readFileSync(new URL('../../web/src/components/Markets/hazards.json',import.meta.url)));
test('longitude wraps and coincident points match',()=>{
 assert.equal(km([0,0],[0,0]),0);
 assert.ok(Math.abs(km([-179.9,0],[179.9,0])-22.24)<0.01);
});
test('snapshot preserves evidence boundaries and repeated plants',()=>{
 assert.equal(sample.events.length,38);
 assert.equal(sample.hits.length,14);
 assert.equal(new Set(sample.hits.map(h=>h.id)).size,13);
 assert.equal(new Set(sample.hits.map(h=>h.event)).size,4);
 assert.ok(sample.hits.every(h=>h.distance<=50&&h.outage===null&&!h.tradable&&sample.events.some(e=>e.id===h.event)));
 assert.ok(sample.events.every(e=>e.time<=sample.end&&sample.end-e.time<=7*86400000));
 assert.ok(sample.end-sample.latest>72*3600000);
});
test('reproduce archive from original pilot files',{skip:!process.env.HAZARD_INPUT},()=>{
 assert.deepEqual(build(process.env.HAZARD_INPUT),sample);
});
