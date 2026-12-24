import test from "node:test";
import assert from "node:assert/strict";
import { evidence } from "../src/components/Catalyst/evidence.ts";
import { producers } from "../src/components/GasMap/producers.ts";
import { weekEnds } from "../src/components/GasMap/demand.ts";

const week="2025-01-24";
const pa=(step,archive)=>evidence("PA","EQT",week,step,archive);

test("each cutoff withholds unverified and future results even after opening the archive",()=>{
  for (const p of producers) for (const state of p.states) for (const date of weekEnds) {
    const full=evidence(state,p.ticker,date,3,true);
    assert.equal(full.length,4);
    assert.equal(full[3].date,p.released);
    for (const step of [3,2,1,0]) for (const archive of [true,false]) {
      const rows=evidence(state,p.ticker,date,step,archive);
      assert.equal(rows.length,4);
      for (const [i,row] of rows.entries()) {
        assert.equal(row.status,i>step?"future":archive?"archive":"unverified");
        assert.equal(row.date,full[i].date);
        if (row.status==="archive") {
          assert.deepEqual(row,full[i]);
          assert.ok(row.value);
          assert.match(row.source,/^https:\/\//);
        } else {
          assert.equal(row.value,null);
          assert.equal(row.source,null);
          assert.doesNotMatch(row.detail,/\d|https|HDD|Bcf|\$|normal|outlook/i);
          assert.deepEqual(Object.keys(row).sort(),["date","detail","label","source","status","value"]);
        }
      }
    }
  }
});

test("PA joins a dated outlook, state HDD, Lower 48 storage and a later quarterly result",()=>{
  const rows=pa(3,true);
  assert.deepEqual(rows.map(r=>r.date),["2025-01-10",week,"2025-01-30","2025-04-22"]);
  assert.deepEqual(rows.map(r=>r.value),["Below normal","343 HDD","-321 Bcf","$315.4M"]);
  assert.match(rows[1].detail,/PA .*\+93\.2/);
  assert.match(rows[1].source,/2025\/StatesCONUS\.Heating\.txt$/);
  assert.match(rows[2].detail,/Lower 48.*-4 Bcf.*-317 Bcf.*2025-01-28/);
  assert.match(rows[2].source,/r48_bcfw/);
  assert.match(rows[3].detail,/\$103\.1M.*2024/);
  assert.match(rows[3].source,/ir\.eqt\.com/);
});

test("signed storage differences, split outlooks and negative heating gaps survive replay",()=>{
  const jan=evidence("CA","CRC","2025-01-17",2,true);
  assert.equal(jan[0].value,"Split outlook");
  assert.match(jan[0].detail,/above normal.*near normal/);
  assert.equal(jan[2].value,"-223 Bcf");
  assert.match(jan[2].detail,/\+19 Bcf.*-242 Bcf/);
  assert.match(evidence("CA","CRC",week,1,true)[1].detail,/-0\.8/);
  const feb=evidence("PA","EQT","2025-01-31",2,true)[2];
  assert.equal(feb.date,"2025-02-06");
  assert.match(feb.detail,/-6 Bcf.*-168 Bcf/);
});

test("Texas supports two distinct issuers without carrying over a date, release or prior result",()=>{
  const crk=evidence("TX","CRK",week,3,true);
  const sm=evidence("TX","SM",week,3,true);
  assert.deepEqual(crk.slice(0,3),sm.slice(0,3));
  assert.equal(crk[1].value,"197 HDD");
  assert.equal(crk[3].date,"2025-04-30");
  assert.equal(crk[3].value,"-$115.4M");
  assert.match(crk[3].detail,/-\$14\.5M/);
  assert.equal(sm[3].date,"2025-05-01");
  assert.equal(sm[3].value,"$182.3M");
  assert.notEqual(crk[3].source,sm[3].source);
});

test("mismatched identities, missing weeks and malformed controls cannot select an archive fallback",()=>{
  for (const [state,ticker] of [["NY","EQT"],["PA","SM"],["TX","EQT"],["PA","eqt"],["__proto__","CRK"]])
    assert.equal(evidence(state,ticker,week,3,true),null);
  for (const date of [null,undefined,"","2025-01-23","2025-01-24T00:00Z"])
    assert.equal(evidence("PA","EQT",date,3,true),null);
  for (const bad of [null,undefined,-1,.5,4,"3",NaN,Infinity]) assert.equal(pa(bad,true),null);
  for (const bad of [null,undefined,1,"true","false",{}]) assert.equal(pa(3,bad),null);
});
