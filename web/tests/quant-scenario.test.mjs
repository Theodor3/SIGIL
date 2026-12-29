import {test} from "node:test";
import assert from "node:assert/strict";
import {combinedShock, initialInput, neutral, readDaily} from "../src/components/QuantTerminal/scenario.ts";
import {simulate} from "../src/components/QuantTerminal/simulation.ts";
const csv = rows => ["date,close",...rows].join("\n");
const rows = Array.from({length:64},(_,i) => new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10)+",100");

test("daily inputs require a valid ordered calendar and enough history",()=>{
  assert.equal(readDaily(csv(rows)).closes.length,64);
  for(const bad of ["2020-02-30,100","2020-02-29,1","2020-03-05,0","2020-03-05,1e3","2020-03-05,","2020-03-05,100,10"])
    assert.throws(()=>readDaily(csv([...rows,bad])));
  assert.throws(()=>readDaily(csv(rows.slice(1))));
  assert.throws(()=>readDaily(csv(rows).replace("close","volume")));
  const p=initialInput(readDaily(csv(rows)));
  assert.equal(p.spot,100);
  assert.equal(p.vol,0);
  assert.equal(p.longVol,0);
  assert.equal(initialInput(readDaily(csv([...rows,"2020-03-05,100000"]))).vol,.42);
});

test("scenario sensitivity units, reset and bounds across all extreme shocks",()=>{
  const settings=neutral();
  assert.equal(combinedShock(settings,0),0);
  settings[0].value=10;settings[1].value=-5;settings[2].value=20;settings[3].value=-50;
  assert.equal(combinedShock(settings,0),.05);
  assert.equal(combinedShock(neutral(),-5),-.05);
  const p=initialInput(readDaily(csv(rows)));
  for(const sign of [1,-1]){
    const drivers=[40,15,40,100].map(value=>({value,beta:4*sign}));
    const logShock=combinedShock(drivers,sign*25);
    assert.equal(logShock,.85*sign);
    const run=simulate({...p,logShock,paths:100});
    assert.ok(Math.abs(run.mean-100*Math.exp(logShock))<1e-8);
  }
});
