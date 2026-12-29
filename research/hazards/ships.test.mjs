import assert from 'node:assert/strict';
import test from 'node:test';
import {marine} from './ships.mjs';
const at=Date.parse('2026-12-28T00:00:00Z');
const make=(mmsi,age)=>({geometry:{coordinates:[24.35849,60.21451]},properties:{mmsi,sog:102.3,cog:360,timestampExternal:at-age}});
const vessels=[{mmsi:1,shipType:70},{mmsi:2,shipType:30},{mmsi:3,shipType:80}];
const collect=(...features)=>marine({dataUpdatedTime:new Date(at).toISOString(),features},vessels);
test('commercial AIS filters by age and type, keeps newest point, drops vessel identity',()=>{
 const {ships}=collect(make(1,500),make(1,200),make(2,0),make(3,900001),make(3,-1));
 assert.deepEqual(ships,[{x:24.358,y:60.215,type:'Cargo',speed:null,track:null,time:at-200}]);
});
test('unusable snapshot does not replace prior evidence',()=>assert.throws(()=>collect(make(2,1))));
