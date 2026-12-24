import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {classify, compareCsv, routes, stationWindow} from "../src/components/ResearchMaps/analysis.ts";

const file = name => readFileSync(new URL("../src/components/ResearchMaps/"+name, import.meta.url));
const data = JSON.parse(file("stations.json"));
const archive = JSON.parse(file("outlooks.json"));
const [short,long] = archive.windows;

test("Midtown weekly and day-of-week counts reconcile to all complete hours",()=>{
  assert.equal(data.stations.length,19);
  assert.equal(data.excluded.length,3);
  assert.equal(new Set(data.stations.map(s=>s.id)).size,19);
  for (const station of data.stations) {
    assert.ok(station.lat>=40.744 && station.lat<=40.768 && station.lon>=-73.999 && station.lon<=-73.9665);
  }
  assert.equal(data.dates.length,14);
  data.dates.forEach((date,i)=>assert.equal(date,"2026-04-"+(13+i)));
  const weeks=stationWindow(data.stations,-1);
  assert.deepEqual([weeks.first,weeks.second],[5126641,5267720]);
  for (const field of ["first","second"]) {
    const days=Array.from({length:7},(_,i)=>stationWindow(data.stations,i)[field]);
    assert.equal(days.reduce((a,b)=>a+b,0),weeks[field]);
  }
  assert.throws(()=>stationWindow(data.stations,7));
  assert.throws(()=>stationWindow([{rides:Array(13).fill(0)}],0));
  assert.throws(()=>stationWindow([{rides:[-1,...Array(13).fill(0)]}],0));
});

test("Each schematic connection follows a service listed at both stations",()=>{
  for(const [line,,stops] of routes) {
    assert.equal(new Set(stops).size,stops.length);
    for(const id of stops) {
      const station=data.stations.find(s=>s.id===id);
      assert.ok(station.name.match(/\((.*)\)$/)[1].split(",").includes(line));
    }
  }
});

test("NOAA table coverage matches the contiguous-state boundaries for both issue windows",()=>{
  const geo=JSON.parse(file("../PlantingMap/paths.json"));
  assert.equal(archive.issued,"2023-07-24T19:00:00Z");
  assert.deepEqual([short.start,short.end,long.start,long.end],["2023-07-30","2023-08-03","2023-08-01","2023-08-07"]);
  for (const period of archive.windows) {
    assert.equal(period.places.length,48);
    assert.deepEqual(period.places.map(p=>p.code),geo.states.map(s=>s.code));
    const regions=period.places.flatMap(p=>p.regions);
    assert.equal(new Set(regions.map(r=>r.name)).size,53);
    for(const region of regions) assert.match(region.temperature+region.precipitation,/^[ANB]{2}$/);
  }
  assert.equal(classify(short.places.find(s=>s.code==="CA").regions,"temperature"),"mixed");
  assert.equal(classify(short.places.find(s=>s.code==="TX").regions,"pair"),"mixed");
  assert.equal(classify(short.places.find(s=>s.code==="LA").regions,"pair"),"both");
  assert.equal(classify(long.places.find(s=>s.code==="LA").regions,"pair"),"other");
  assert.equal(classify(short.places.find(s=>s.code==="IA").regions,"precipitation"),"A");
  assert.equal(classify(long.places.find(s=>s.code==="IA").regions,"precipitation"),"N");
});

test("Public extracts are pinned separately from their source receipts",()=>{
  for(const [name,source,pin] of [
    ["stations.json",data,"fdd3aef9c15cb4b6f1df95638890db6554dfd1cf23527b5477d78a71b1360d55"],
    ["outlooks.json",archive,"6569d167d894b9bd466fdb3ab4ac8b47f1f017b0763ca7667116ec7be0999bce"],
  ]) {
    assert.match(source.sha256,/^[0-9a-f]{64}$/);
    assert.match(source.source,/^https:\/\/(data\.ny\.gov|www\.cpc\.ncep\.noaa\.gov)\//);
    const raw = file(name).toString().replace(/\r\n/g,"\n");
    assert.equal(createHash("sha256").update(raw).digest("hex"),pin);
  }
});

const header="model,issued_utc,start,end,state,temperature,precipitation";
const sample="Example,2023-07-24T18:00:00Z,2023-07-30,2023-08-03,IA,A,N";

test("Alternate forecasts retain issue time and never fill absent states",()=>{
  const model=compareCsv(header+"\r\n"+sample+"\r\n",short);
  assert.equal(model.issued,"2023-07-24T18:00:00Z");
  assert.equal(model.regions.size,1);
  assert.equal(model.regions.get("NE"),undefined);
  assert.equal(classify([model.regions.get("IA")],"temperature"),"A");
});

test("Mismatched dates, invalid classes, mixed issues, duplicate states and lookahead are rejected",()=>{
  const second=sample.replace(",IA,",",OH,");
  for(const bad of [sample.replace("07-24","07-30"),sample.replace("07-24","06-31"),
    sample.replace("07-24","07-!4"),sample.replace("A,N","A,X"),sample.replace("IA","XX"),
    sample+"\n"+sample,sample+"\n"+second.replace("Example","Test"),
    sample+"\n"+second.replace("07-24","07-25"),sample+",extra",""]) {
    assert.throws(()=>compareCsv(header+"\n"+bad,short));
  }
  assert.throws(()=>compareCsv(header+"\n"+sample,long));
  assert.throws(()=>compareCsv("bad\n"+sample,short));
});
