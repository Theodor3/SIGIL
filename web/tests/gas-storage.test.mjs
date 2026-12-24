import test from "node:test";
import assert from "node:assert/strict";
import { storageWeeks, storageRegions, regionSources, storageComparison } from "../src/components/GasMap/storage.ts";

test("EIA gas snapshots pair Friday stocks with the correct published reports",()=>{
  assert.deepEqual(storageWeeks.map(w=>[w.week,w.release,w.national.stock,w.national.change]),[
    ["2025-01-17","2025-01-23",2892,-223],
    ["2025-01-24","2025-01-30",2571,-321],
    ["2025-01-31","2025-02-06",2397,-174],
  ]);
  assert.deepEqual(storageRegions.map(key=>regionSources[key].match(/_r(\d+)_/)[1]),["31","32","34","35","33"]);
  assert.deepEqual(storageWeeks.map(w=>storageRegions.map(key=>w.regions[key].change)),[
    [-56,-64,-11,-14,-77],
    [-61,-83,-17,-23,-136],
    [-45,-56,-12,-16,-47],
  ]);
  for (const row of storageWeeks) {
    assert.match(row.source,/_r48_bcfw\.htm$/);
    assert.ok([row.normalSource,row.expectationSource,row.releaseSource].every(url=>url.startsWith("https://")));
    assert.ok(row.week<row.expectationDate && row.expectationDate<row.release);
    assert.equal(new Date(row.week).getUTCDay(),5);
    assert.equal(new Date(row.release).getUTCDay(),4);
    assert.ok([row.national,...Object.values(row.regions)].every(level=>level.flow===null));
  }
  // Region totals differ from Lower 48 because series are rounded independently.
  assert.deepEqual(storageWeeks.map(w=>Object.values(w.regions).reduce((n,r)=>n+r.stock,0)-w.national.stock),[0,1,-1]);
});

test("a bigger withdrawal is negative and the seasonal average is separate",()=>{
  assert.deepEqual(storageWeeks.map(w=>[w.expected,w.surprise,w.normalChange]),[
    [-242,19,-167],[-317,-4,-189],[-168,-6,-174]
  ]);
  assert.match(storageWeeks[0].expectationLabel,/midpoint.*240.*244/);
  assert.equal(storageWeeks[1].national.change-storageWeeks[1].normalChange,-132);
  assert.equal(storageWeeks[2].national.change-storageWeeks[2].normalChange,0);
});

test("unknown, late, wrong-week or malformed forecasts cannot produce surprises",()=>{
  const valid=[-321,-317,"2025-01-28","2025-01-24","2025-01-30"];
  for (const [index,value] of [[0,NaN],[1,null],[1,Infinity],[2,null],[2,"2025-01-23"],
    [2,"2025-01-30"],[2,"2025-01-31"],[2,"2025-01-28T10:00"],[3,"2025-01-32"],[4,"2025-02-29"]]){
    const row=[...valid]; row[index]=value;
    assert.deepEqual(storageComparison(...row),{expected:null,surprise:null});
  }
  assert.equal(storageComparison(12,12,...valid.slice(2)).surprise,0);
});
