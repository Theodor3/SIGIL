import test from "node:test";
import assert from "node:assert/strict";
import { rankReplay, syntheticRanks } from "../src/components/QuantTerminal/rankReplay.ts";
import { checkTape } from "../src/lib/equityTape.ts";
import { parseRankings } from "../src/lib/savedRankings.ts";

const rules={top:3,horizon:5,costBps:10};
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+" differs from "+y);

// Mock file metadata exercises the real upload validators. No network requests.
function fixture() {
  const {page,tape}=syntheticRanks();
  tape.generatedUtc="2026-01-10T00:00:00Z";
  for (const row of tape.rows) {
    row.sha256="f".repeat(64);
    row.receivedUtc=tape.generatedUtc;
    row.sourceUrl="https://query1.finance.yahoo.com/v8/finance/chart/"+row.ticker+"?fixture";
  }
  return {page:parseRankings(page),tape:checkTape(tape)};
}

test("chronological selection, overlap, missing outcomes and imported order",()=>{
  const {page,tape}=fixture();
  const report=rankReplay(page,tape,rules,0);
  assert.equal(report.windows.length,9);
  assert.equal(report.overlaps,2);
  assert.deepEqual(report.skipped.map(r=>r.id),["Demo 2","Demo 8","Demo 12"]);
  assert.match(report.skipped[2].reason,/later prices/);
  assert.deepEqual(report,rankReplay({...page,runs:[...page.runs].reverse()},tape,rules,0));
  assert.equal(page.runs[0].run_id,"Demo 1");
  assert.deepEqual(report.windows[0].pairs.map(p=>p.ticker),["DEMO1","DEMO2","DEMO3"]);
  close(report.stats.breakEvenBp,9.51500995229806);
  close(report.stats.leaveOneOut.low,-6.965089236094916);
  close(report.stats.leaveOneOut.high,22.915487603219717);
});

test("a shared endpoint is allowed and tied run timestamps use lexical identity",()=>{
  const {page,tape}=fixture();
  const first=page.runs[0];
  const next=tape.rows[0].bars[7].date+"T20:00:00Z";
  page.runs=[{...first,run_id:"B"},{...first,run_id:"A"},{...first,run_id:"C",decision_at:next}];
  const {windows,skipped}=rankReplay(parseRankings(page),tape,rules,10);
  assert.deepEqual(windows.map(w=>w.id),["A","C"]);
  assert.equal(windows[0].exit,windows[1].entry);
  assert.equal(skipped[0].id,"B");
});

test("sub-millisecond decisions retain chronological priority across UTC offsets",()=>{
  const {page,tape}=fixture();
  const first=page.runs[0];
  page.runs=[
    {...first,run_id:"A",decision_at:"2025-01-06T17:00:00.123999-05:00"},
    {...first,run_id:"B",decision_at:"2025-01-07T00:00:00.123001+02:00"},
  ];
  const {windows,skipped}=rankReplay(parseRankings(page),tape,rules,0);
  assert.deepEqual(windows.map(w=>w.id),["B"]);
  assert.deepEqual(skipped.map(w=>w.id),["A"]);
});

test("equal instants with trailing fractional zeros fall back to run ID",()=>{
  const {page,tape}=fixture();
  const first=page.runs[0];
  page.runs=[
    {...first,run_id:"B",decision_at:"2025-01-06T22:00:00.1234Z"},
    {...first,run_id:"A",decision_at:"2025-01-06T17:00:00.123400000-05:00"},
  ];
  const {windows,skipped}=rankReplay(parseRankings(page),tape,rules,0);
  assert.deepEqual(windows.map(w=>w.id),["A"]);
  assert.deepEqual(skipped.map(w=>w.id),["B"]);
});

test("common costs cancel and only differential execution costs reduce the peer gap",()=>{
  const {page,tape}=fixture();
  const base=rankReplay(page,tape,{...rules,costBps:0},0).stats;
  const stressed=rankReplay(page,tape,{...rules,costBps:25},10).stats;
  close(base.picksBp-stressed.picksBp,35);
  close(base.peersBp-stressed.peersBp,25);
  close(base.gapBp-stressed.gapBp,10);
  close(base.breakEvenBp,stressed.breakEvenBp);
  close(base.leaveOneOut.low-stressed.leaveOneOut.low,10);
  assert.ok(base.gapBp>0 && stressed.gapBp<0);
});

test("exact break-even is a tie and single windows have no sensitivity range",()=>{
  const {page,tape}=fixture();
  page.runs=page.runs.slice(0,1);
  for (const [i,row] of tape.rows.entries()) {
    row.bars[3].adj=100;
    row.bars[8].adj=i<3?100.1:100;
  }
  const {stats}=rankReplay(page,tape,rules,10);
  assert.equal(stats.gapBp,0);
  assert.equal(stats.wins,0);
  assert.equal(stats.leaveOneOut,null);
  close(stats.breakEvenBp,10);
});

test("missing peer tape and legacy run both stay visible, no aggregate manufactured",()=>{
  const {page,tape}=fixture();
  page.runs=[page.runs[0],{run_id:"unscored",score_status:"legacy_unavailable",
    universe_size:null,row_count:0,decision_at:null,rows:[]}];
  tape.rows.pop();
  const report=rankReplay(parseRankings(page),checkTape(tape),rules,10);
  assert.equal(report.stats,null);
  assert.match(report.skipped[0].reason,/Missing prices for DEMO8/);
  assert.match(report.skipped[1].reason,/older run/);
  assert.equal(report.overlaps,0);
});

test("invalid replay settings fail closed",()=>{
  const {page,tape}=fixture();
  for(const extra of [NaN,Infinity,101,-1,.5])assert.throws(()=>rankReplay(page,tape,rules,extra),/assumptions/);
  for(const p of [{top:4},{horizon:2},{costBps:50}])
    assert.throws(()=>rankReplay(page,tape,{...rules,...p},0),/assumptions/);
});
