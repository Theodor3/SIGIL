import assert from "node:assert/strict";
import test from "node:test";
import data from "../src/components/CropChain/weather.json" with {type:"json"};
import national from "../src/data/cornReplay.json" with {type:"json"};
import { matchWeather, summarize, weatherWeeks } from "../src/components/CropChain/weather.ts";

test("Iowa outlooks and crop observations align by dates, with no Friday lookahead",()=>{
  assert.deepEqual(weatherWeeks.map(w=>w.week),["2024-05-12","2024-05-19"]);
  for(const w of weatherWeeks) {
    assert.ok(w.issue<w.prior.report && w.prior.report<w.cutoff);
    assert.ok(w.cutoff<w.before.report && w.before.report<w.report);
    assert.equal(w.us.targetAsOf,w.report);
    assert.equal(w.us.asOf,w.before.report);
    assert.equal(w.heat.start,w.start);
    assert.equal(w.rain.week,w.week);
    assert.equal(new Date(w.cutoff).getUTCDay(),5);
    assert.equal(new Date(w.start).getUTCDay(),1);
    assert.equal(new Date(w.week).getUTCDay(),0);
  }
  assert.deepEqual(weatherWeeks.map(w=>[w.priorDays,w.days,w.stateBefore,w.statePlanted,w.stateGain,w.nationalGain]),
    [[4.2,1.7,47,57,10,13],[1.4,3.8,57,78,21,21]]);
  assert.equal(weatherWeeks.reduce((sum,w)=>sum+Math.abs(w.priorDays-w.days),0)/2,2.45);
});

test("all 260 NOAA labels reproduce the archived Iowa zone counts and signed contour indices",()=>{
  const index = labels=>{
    const weights=data.centers.map(([,lat])=>Math.cos(lat*Math.PI/180));
    return labels.reduce((sum,n,i)=>sum+n/100*weights[i],0)/weights.reduce((sum,n)=>sum+n,0);
  };
  const expected=[0.33,0.5234583266,-0.0149377164,-0.0205974459];
  assert.equal(data.maps.length,4);
  assert.deepEqual(data.maps.map(m=>Object.values(summarize(m.labels))),[
    [65,0,0],[65,0,0],[0,3,62],[0,4,61]
  ]);
  for (const [i,m] of data.maps.entries()) {
    assert.equal(m.labels.length,65);
    assert.ok(Math.abs(index(m.labels)-expected[i])<1e-9);
    assert.match(m.url,/^https:\/\/ftp\.cpc\.ncep\.noaa\.gov\/GIS\/us_tempprcpfcst\/814(prcp|temp)_\d{8}\.zip$/);
    assert.match(m.sha256,/^[a-f0-9]{64}$/);
  }
});

test("district planting changes use consecutive Iowa releases and retain state survey figures",()=>{
  const [a,b]=weatherWeeks;
  assert.equal(a.districts.length,9);
  assert.deepEqual(a.districts[5],{name:"East central",days:2.8,surplus:12,planted:70,gain:22});
  assert.deepEqual(b.districts[2],{name:"Northeast",days:4.3,surplus:8,planted:76,gain:35});
  assert.equal(a.actual.surplus,21);
  assert.equal(b.actual.surplus,16);
  for(const report of data.iowa){
    assert.match(report.url,/^https:\/\/www\.nass\.usda\.gov\/Statistics_by_State\/Iowa\/.+\.pdf$/);
    assert.match(report.sha256,/^[a-f0-9]{64}$/);
  }
});

test("incomplete, duplicate and mismatched weeks stay unavailable",()=>{
  const week="2024-05-12";
  for (const change of [
    d=>d.maps.push(d.maps[0]), d=>d.maps[1].labels.pop(),
    d=>d.iowa[1].report="2024-05-03",d=>d.maps[0].start="2024-05-07",
    d=>d.maps[0].issue="2024-05-06",d=>d.centers[0]=d.centers[1],
    d=>d.iowa[2].days=8,d=>d.iowa[2].districts.days.pop(),
    d=>d.iowa[2].planted=101,d=>d.windows[0].cutoff="2024-05-12T22:00:00Z"
  ]){
    const copy=structuredClone(data);
    change(copy);
    assert.equal(matchWeather(week,copy),undefined,String(change));
  }
  const row=national.rows.find(r=>r.targetWeek===week);
  assert.equal(matchWeather(week,data,[row,row]),undefined);
  assert.equal(matchWeather(week,data,[{...row,targetAsOf:"2024-05-12"}]),undefined);
  assert.equal(matchWeather("2024-05-26"),undefined);
  assert.equal(matchWeather("2023-08-06"),undefined);
});
