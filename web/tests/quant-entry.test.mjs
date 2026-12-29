import test from "node:test";
import assert from "node:assert/strict";
import { columns, entrySecond, entryStudy, entryTemplate, parseEntryCsv, syntheticEntry } from "../src/components/QuantTerminal/entry.ts";
import { rankReplay, syntheticRanks } from "../src/components/QuantTerminal/rankReplay.ts";

const a="2025-05-15", b="2025-05-16";
const day=(entry,...names)=>({entry,pairs:names.map(ticker=>({ticker}))});
const csv=rows=>[columns,...rows].join("\n");
const quote=(date,ticker,s,later,release)=>[date,ticker,s,"99.99",s<release?1:7,"100.01",13,later].join(",");
const series=(date,ticker,release=3,ask=100.01)=>Array.from({length:31},(_,i)=>
  quote(date,ticker,i,i===0?100.04:i===10?99.99:ask,release));
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+" differs from "+y);

test("entry timing reads only sizes through the first qualifying second, including the exact tie",()=>{
  const q=Array.from({length:31},(_,i)=>({
    get bidSize(){assert.ok(i<=5);return i===5?7:6},
    get askSize(){assert.ok(i<=5);return 13},
    get ask250ms(){throw Error("Read a future price to decide when to enter")},
  }));
  assert.equal(entrySecond(q),5);
  assert.throws(()=>entrySecond(q.slice(0,30)),/31/);
});

test("same-second best queue triggers first, all arms use the 250ms ask and initial midpoint",()=>{
  const result=entryStudy([day(a,"A")],parseEntryCsv(csv(series(a,"A").reverse())));
  const p=result.days[0].picks[0];
  assert.equal(p.second,3);
  assert.equal(p.mid,100);
  assert.equal(p.now,100.04);
  assert.equal(p.fixed,99.99);
  assert.equal(p.timed,100.01);
  close(result.summary.vsNow,3);
  close(result.summary.vsFixed,-2);
  const later=series(a,"A",3,105);
  const newDay=entryStudy([day(a,"A")],parseEntryCsv(csv(later))).days[0];
  assert.equal(newDay.picks[0].second,3);
  close(newDay.vsNow,-496);
});

test("unfavorable queues force the last second, favorable queues can enter immediately",()=>{
  const rows=[...series(a,"A",31,99.97),...series(a,"B",0)];
  const {days,summary}=entryStudy([day(a,"A","B")],parseEntryCsv(csv(rows)));
  assert.deepEqual(days[0].picks.map(p=>p.second),[30,0]);
  assert.equal(summary.forced,1);
  close(summary.vsNow,3.5);
  close(summary.vsFixed,-1.5);
});

test("one missing second for any pick invalidates the entire date, even after all decisions",()=>{
  const rows=[...series(a,"A"),...series(a,"B").slice(0,30),...series(b,"A"),...series(b,"C")];
  const tape=parseEntryCsv(csv(rows));
  const report=entryStudy([day(a,"A","B"),day(b,"A")],tape);
  assert.equal(report.summary.used,1);
  assert.equal(report.requested,3);
  assert.equal(report.unmatched,1);
  assert.deepEqual(report.skipped,[{entry:a,missing:["B (30/31)"]}]);
  assert.equal(report.days[0].entry,b);
  const missing=entryStudy([day(b,"B")],tape);
  assert.equal(missing.summary,null);
  assert.deepEqual(missing.skipped,[{entry:b,missing:["B (0/31)"]}]);
});

test("equal-weight dates after averaging the same ranked names inside each date",()=>{
  const rows=[...series(a,"A",2,100.06),...series(a,"B",2,100.04),...series(b,"A",3,99.99)];
  const report=entryStudy([day(a,"A","B"),day(b,"A")],parseEntryCsv(csv(rows)));
  close(report.days[0].vsNow,-1);
  close(report.days[1].vsNow,5);
  close(report.summary.vsNow,2);
});

test("reject malformed columns, dates, seconds, duplicate identities and incomplete quote values",()=>{
  const line=series(a,"A")[0];
  assert.throws(()=>parseEntryCsv("date,second,bid\n"+line),/header/);
  assert.throws(()=>parseEntryCsv(csv([line,line])),/Duplicate/);
  for (const [i,value] of [[0,"2025-02-29"],[1,"a"],[2,-1],[2,31],[2,"10:00:00"],[2,"0.1"],
      [3,"Infinity"],[3,100.01],[4,0],[4,2.5],[5,-1],[6,""],[7,"NaN"],[7,""]]) {
    const fields=line.split(",");
    fields[i]=value;
    assert.throws(()=>parseEntryCsv(csv([fields.join(",")])),/Line 2/);
  }
});

test("per-selection template contains only date, ticker and second, synthetic labels never leak into prices",()=>{
  const {page,tape}=syntheticRanks();
  const {windows}=rankReplay(page,tape,{top:3,horizon:5,costBps:10},10);
  const template=entryTemplate(windows).split("\n");
  assert.equal(template.length,1+31*27);
  assert.equal(template[0],columns);
  assert.equal(template[1],"2025-01-07,DEMO1,0,,,,,");
  assert.equal(template[31],"2025-01-07,DEMO1,30,,,,,");
  const report=entryStudy(windows,syntheticEntry(windows));
  assert.equal(report.days.length,9);
  assert.equal(report.summary.used,27);
  assert.equal(report.skipped.length,0);
  assert.deepEqual(report.days[0],entryStudy(windows.slice(0,1),syntheticEntry(windows.slice(0,1))).days[0]);
});
