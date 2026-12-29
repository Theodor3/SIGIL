import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { challenge } from "../src/components/QuantTerminal/challenge.ts";
import { defaults, simulate } from "../src/components/QuantTerminal/simulation.ts";
import { seedCount, seedStress } from "../src/components/QuantTerminal/seed.ts";

function request(closes = Array.from({length:263}, (_, i) => 100 + 2 * Math.sin(i / 3) + .05 * i)) {
  const dates = closes.map((_,i) => new Date(Date.UTC(2022,0,i+1)).toISOString().slice(0,10));
  const result = challenge(dates,closes,5);
  return {kind:"seedStress", model:"heston", sample:{dates, closes}, sessions:5, result};
}
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-9, `${a} differs from ${b}`);

test("32 replicates reproduce the selected forecast first and leave the challenge unchanged", () => {
  const data = request(), snapshot = structuredClone(data);
  for (const model of ["gbm","heston","ou","merton"]) {
    const run = {...data,model};
    const progress = [];
    const actual = seedStress(run,n=>progress.push(n));
    assert.equal(seedCount,32);
    assert.equal(actual.model,model);
    assert.equal(actual.gapsBps.length,32);
    assert.equal(actual.gapsBps[0],data.result.scores[model].pinballBps-data.result.scores.historical.pinballBps);
    assert.deepEqual(progress,Array.from({length:32},(_,i)=>i+1));
    assert.deepEqual(actual,seedStress(run));
    assert.equal(new Set(actual.gapsBps).size,32);
    const mean = actual.gapsBps.reduce((a,b)=>a+b,0)/32;
    const sd = Math.sqrt(actual.gapsBps.reduce((total,x)=>total+(x-mean)**2,0)/31);
    close(actual.meanBps,mean);
    close(actual.sdBps,sd);
    assert.equal(actual.wins,actual.gapsBps.filter(x=>x<0).length);
  }
  assert.deepEqual(data,snapshot);
});

test("date seed shifts, fixed calibrated inputs and pinball differences agree independently", () => {
  const data = request();
  const run = seedStress(data);
  const gaps = data.result.rows.map(row => {
    const spot = data.sample.closes[row.startIndex];
    const seed = (row.seed + 17 * 2654435769) % (2 ** 32);
    const p = simulate({...defaults(spot),model:data.model,seed,vol:row.vol,longVol:row.vol,
      meanLevel:row.meanLevel,sessions:5,paths:1536,costBps:0}).bands[5];
    function loss(q,prediction) {
      const error = row.actual-prediction;
      return Math.max(q*error,(q-1)*error);
    }
    const difference = (q,key) => loss(q,p[key]/spot-1)-loss(q,row.predictions.historical[key]);
    return 10_000/3*(difference(.05,"p05")+difference(.5,"p50")+difference(.95,"p95"));
  });
  close(run.gapsBps[17],gaps.reduce((a,b)=>a+b,0)/gaps.length);
});

test("constant prices produce exact ties and skipped folds stay excluded", () => {
  const closes = Array(263).fill(100);
  const unchanged = seedStress(request(closes));
  assert.equal(unchanged.wins,0);
  assert.equal(unchanged.meanBps,0);
  assert.equal(unchanged.sdBps,0);
  closes[189] = 10;
  const skipped = request(closes);
  assert.equal(skipped.result.skipped,1);
  assert.equal(skipped.result.rows.length,1);
  assert.deepEqual(seedStress(skipped),unchanged);
});

test("reject missing windows, non-stochastic models and mismatched inputs", () => {
  const data = request();
  assert.throws(()=>seedStress(request([100])),/No scored/);
  assert.throws(()=>seedStress({...data,model:"historical"}),/stochastic/);
  assert.throws(()=>seedStress({...data,sessions:10}),/horizon/);
  data.result.scores.heston.pinballBps++;
  assert.throws(()=>seedStress(data),/reproduce/);
});

test("the worker preserves simulation and historical calls, and streams seed progress", async () => {
  const bundle = await build({
    entryPoints:[fileURLToPath(new URL("../src/components/QuantTerminal/paths.worker.ts",import.meta.url))],
    format:"iife",platform:"browser",bundle:true,write:false,
  });
  const messages = [];
  const worker = {postMessage:msg=>messages.push(msg)};
  new Function("self",bundle.outputFiles[0].text)(worker);
  const run = data=>worker.onmessage({data});
  const scenario = {...defaults(100),paths:100};
  run(scenario);
  assert.deepEqual(messages.shift(),{result:simulate(scenario)});
  const data = request();
  run({...data.sample,sessions:data.sessions});
  assert.deepEqual(messages.shift(),{result:data.result});
  run(data);
  assert.deepEqual(messages.pop(),{result:seedStress(data)});
  assert.deepEqual(messages.splice(0),Array.from({length:32},(_,i)=>({progress:i+1})));
  run({...data,sessions:10});
  assert.match(messages.shift().error,/horizon/);
});
