import assert from 'node:assert/strict';
import test from 'node:test';
import {worldships} from './worldships.mjs';
const header='#SHIP_ID  YY  MM DD hh LAT LON WDIR\n';
test('preserve report counts, remove fixed stations, future times and out-of-window records',()=>{
 const data=worldships(header+'SHIP 2026 12 29 05 -1.7 122.1\nSHIP 2026 12 29 03 -1.3 122.6\nSHIP 2026 12 29 02 1 2\nSHIP 2026 12 29 06 1 2\n22102 2026 12 29 05 1 2',Date.parse('2026-12-29T05:05Z'));
 assert.equal(data.reports,2);assert.deepEqual(data.cells,[{x:122.5,y:-1.5,n:2,time:data.at}]);
});
test('reject invalid or empty feed',()=>{assert.throws(()=>worldships(header));assert.throws(()=>worldships('not a feed'));});
