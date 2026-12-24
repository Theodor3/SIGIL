import test from "node:test";
import assert from "node:assert/strict";
import {weatherWeeks, weekOutlook} from "../src/components/GasMap/weather.ts";
import raw from "../src/components/GasMap/weather.json" with {type:"json"};
import boundary from "../src/components/PlantingMap/paths.json" with {type:"json"};
import {extractWeather} from "../src/components/GasMap/weatherExtract.mjs";

test("NOAA 8–14 day forecasts are issued before each Saturday to Friday window",()=>{
  assert.deepEqual(weatherWeeks.map(w=>[w.issued,w.start,w.end,w.confidence]),[
    ["2025-01-03","2025-01-11","2025-01-17",2],
    ["2025-01-10","2025-01-18","2025-01-24",3],
    ["2025-01-17","2025-01-25","2025-01-31",2],
  ]);
  for(const w of weatherWeeks) {
    assert.equal(w.week,w.end);
    assert.equal(w.issuedAt,w.issued+"T20:00:00Z");
    assert.equal(new Date(w.end).getUTCDay(),5);
    assert.deepEqual(Object.keys(w.states).sort(),boundary.states.map(s=>s.code).sort());
    assert.equal(Object.values(w.regions).flat().length,53);
    assert.equal(new Set(Object.values(w.regions).flat().map(row=>row.name)).size,53);
    assert.match(w.source,new RegExp("PMDMRD[.]"+w.issued.replaceAll("-","")+"[.]txt$"));
  }
});

test("cold outlook preserves Florida split and never averages discordant regions",()=>{
  const [first,cold,last]=weatherWeeks;
  assert.deepEqual(weatherWeeks.map(w=>["B","N","A","mixed"].map(code=>
    Object.values(w.states).filter(v=>v===code).length)),[[29,12,5,2],[47,0,0,1],[32,15,1,0]]);
  assert.equal(cold.states.FL,"mixed");
  assert.deepEqual(cold.regions.FL,[{name:"FL PNHDL",temperature:"B"},{name:"FL PENIN",temperature:"N"}]);
  assert.deepEqual(first.regions.CA.map(row=>row.temperature),["A","N"]);
  assert.deepEqual(first.regions.MT.map(row=>row.temperature),["N","A"]);
  assert.equal(first.states.CA,"mixed");
  assert.equal(first.states.MT,"mixed");
  assert.equal(last.states.FL,"A");
  assert.equal(last.states.NY,"N");
  assert.equal(last.states.TX,"B");
  assert.equal(cold.regions.TX.length,3);
});

test("unknown weeks, duplicate forecasts, shifted dates and bad inputs cannot produce a map",()=>{
  assert.equal(weekOutlook("2025-01-25"),null);
  assert.equal(weekOutlook("2026-01-24"),null);
  for(const mutate of [
    x=>x.bulletins.push(x.bulletins[1]),
    x=>x.bulletins[1].issuedAt="2025-01-10T15:00:00Z",
    x=>x.bulletins[1].issued="2025-01-17",
    x=>x.bulletins[1].start="2025-01-19",
    x=>x.bulletins[1].source=x.bulletins[0].source,
    x=>x.bulletins[1].temperature.GEORGIA="C",
    x=>delete x.bulletins[1].temperature["N TEXAS"],
    x=>x.areas.TX[0]="W TEXAS",
    x=>x.bulletins[1].confidence=6,
  ]) {
    const clone=structuredClone(raw);
    mutate(clone);
    assert.equal(weekOutlook("2025-01-24",clone),null);
  }
  assert.throws(()=>extractWeather(()=>Buffer.from("not a CPC report")),/PMDMRD/);
});
