import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {calendar,evaluate} from "./protocol.mjs";

// Synthetic times, values and IDs for testing only. No measured storage or forecasts.
const close="2030-04-30T16:00:00Z";
const slots=calendar();
const shift=(time,ms)=>new Date(Date.parse(time)+ms).toISOString();

function synthetic(index=0,baseline=-100,adjusted=-120,outcome=-115) {
  const {week,cutoff,end}=slots[index];
  const make=(kind,method,value,time=cutoff)=>({
    synthetic:true,week,kind,method,region:"Lower 48",vintage:"original",value,
    unit:kind==="hdd"?"HDD":"Bcf",publishedAt:time,receivedAt:time,
    id:createHash("sha256").update("synthetic/"+week+"/"+kind).digest("hex"),
  });
  const hdd=make("hdd","gas-customer-weighted-forecast",200,shift(cutoff,-1000));
  const seasonal=make("seasonal","five-year-seasonal",baseline,shift(cutoff,-1000));
  const challenger={...make("challenger","five-year-seasonal+gas-hdd",adjusted),
    hddId:hdd.id,seasonalId:seasonal.id};
  return [hdd,seasonal,challenger,make("actual","eia-first-weekly-change",outcome,shift(end,5*86400000))];
}

test("three complete Nov–Mar calendars use the prior Friday at noon in New York",()=>{
  assert.equal(slots.length,66);
  assert.equal(slots[0].week,"2027-11-05");
  assert.equal(slots.at(-1).week,"2030-03-29");
  for (const [i,slot] of slots.entries()) {
    assert.equal(new Date(slot.week).getUTCDay(),5);
    assert.equal(slot.winter,2027+Math.floor(i/22));
    if (i%22) assert.equal(Date.parse(slot.week)-Date.parse(slots[i-1].week),7*86400000);
  }
  assert.equal(slots[1].cutoff,"2027-11-05T16:00:00.000Z");
  assert.equal(slots[2].cutoff,"2027-11-12T17:00:00.000Z");
  assert.equal(slots[19].cutoff,"2028-03-10T17:00:00.000Z");
  assert.equal(slots[20].cutoff,"2028-03-17T16:00:00.000Z");
});

test("no interim errors, no 2025 development observations and no imputed zero scores",()=>{
  const early=evaluate(synthetic(),shift(close,-1));
  assert.deepEqual(early,{status:"sealed",closesAt:shift(close,0)});
  for (const time of [null,undefined,"2030-02-30T12:00:00Z","2030-05-01","2030-05-01T12:00:00"])
    assert.throws(()=>evaluate([],time),TypeError);
  const result=evaluate(synthetic().map(r=>({...r,week:"2025-01-24"})),close);
  assert.equal(result.excluded.length,4);
  assert.deepEqual(result.pooled,{scheduled:66,matched:0,seasonalMaeBcf:null,challengerMaeBcf:null});
  assert.ok(result.weeks.every(w=>w.reason==="hdd/missing"));
});

test("both MAEs use identical weeks, retain losses by winter and weight pooled errors by weeks",()=>{
  const input=[...synthetic(),...synthetic(1,0,0,0),...synthetic(22,12,-8,10),...synthetic(44).slice(0,3)];
  const result=evaluate(input,close);
  assert.deepEqual(result,evaluate([...input].reverse(),close));
  assert.deepEqual(result.pooled,{scheduled:66,matched:3,seasonalMaeBcf:17/3,challengerMaeBcf:23/3});
  assert.deepEqual(result.winters,[
    {winter:2027,scheduled:22,matched:2,seasonalMaeBcf:7.5,challengerMaeBcf:2.5},
    {winter:2028,scheduled:22,matched:1,seasonalMaeBcf:2,challengerMaeBcf:18},
    {winter:2029,scheduled:22,matched:0,seasonalMaeBcf:null,challengerMaeBcf:null},
  ]);
  assert.equal(result.weeks[44].reason,"actual/missing");
  assert.equal(result.weeks[44].seasonalErrorBcf,undefined);
});

test("missing, duplicate, late, revised and unverifiable receipts block the entire pair",()=>{
  for (const i of [0,1,2,3]) {
    const rows=synthetic();
    assert.equal(evaluate(rows.filter((_,j)=>i!==j),close).pooled.matched,0);
    assert.equal(evaluate([...rows,rows[i]],close).weeks[0].reason,rows[i].kind+"/duplicate");
    const deadline=i===3?slots[0].deadline:slots[0].cutoff;
    for (const patch of [{vintage:"revised"},{vintage:null},{receivedAt:shift(deadline,1)},
      {unit:"MMcf"},{value:null},{value:NaN},{value:Infinity},{value:"0"},{kind:"unknown"},
      {region:"East"},{id:null},{receivedAt:null},{publishedAt:"2027-10-29"},
      {publishedAt:shift(rows[i].receivedAt,1)}]) {
      const bad=rows.map((r,j)=>i===j?{...r,...patch}:r);
      assert.equal(evaluate(bad,close).pooled.matched,0);
    }
  }
  const first=synthetic(), second=synthetic(1);
  second[3].id=first[3].id;
  assert.equal(evaluate([...first,...second],close).pooled.matched,0);
});

test("the challenger must use the exact available forecast and baseline before the first outcome",()=>{
  for (const [i,patch] of [[0,{value:-1}],[0,{value:"below normal"}],[0,{method:"population-weighted"}],
    [1,{method:"survey"}],[2,{hddId:null}],[2,{seasonalId:"other"}],[2,{publishedAt:shift(slots[0].cutoff,-2000)}],
    [3,{method:"stock-difference"}],[3,{publishedAt:shift(slots[0].end,-1)}]]) {
    const rows=synthetic();
    Object.assign(rows[i],patch);
    assert.equal(evaluate(rows,close).pooled.matched,0);
  }
  const rows=synthetic();
  rows[0].value=0;
  rows[3].receivedAt=slots[0].deadline;
  assert.equal(evaluate(rows,close).pooled.matched,1);
});
