import assert from "node:assert/strict";
import test from "node:test";
import raw from "../src/components/GasMap/demand.json" with {type:"json"};
import {dates, deliveries, descriptions, heating, layers, legend, mapValue, readWeek, regionOf,
  sources, states, weekEnds} from "../src/components/GasMap/demand.ts";
import {storageWeeks} from "../src/components/GasMap/storage.ts";
import {weatherWeeks} from "../src/components/GasMap/weather.ts";

const cold="2025-01-24";
const codes=states.map(s=>s.code);
const sum=values=>values.reduce((a,b)=>a+b,0);

test("all 48 map states belong to exactly one EIA storage region",()=>{
  // EIA Working Gas region definitions. DC has no polygon in this map.
  const expected={
    East:"CT DE FL GA MA MD ME NH NJ NY NC OH PA RI SC VT VA WV",
    Midwest:"IL IN IA KY MI MN MO TN WI",
    Mountain:"AZ CO ID MT NE NM NV ND SD UT WY",
    Pacific:"CA OR WA",
    "South Central":"AL AR KS LA MS OK TX",
  };
  assert.equal(codes.length,48);
  assert.equal(new Set(codes).size,48);
  for(const [name,list] of Object.entries(expected)) {
    assert.deepEqual(codes.filter(c=>regionOf(c)===name).sort(),list.split(" ").sort());
  }
  for (const outside of ["AK","DC","HI","CONUS","__proto__"]) assert.equal(regionOf(outside),undefined);
  assert.deepEqual(Object.keys(raw.observations).sort(),[...codes,"CONUS"].sort());
});

test("each outlook covers one complete Saturday–Friday period and predates the EIA release",()=>{
  assert.deepEqual(weekEnds,["2025-01-17",cold,"2025-01-31"]);
  assert.deepEqual(dates,Array.from({length:21},(_,i)=>"2025-01-"+(11+i)));
  for(const [i,week] of weekEnds.entries()) {
    const {w,s,gas}=readWeek(week,[...weatherWeeks].reverse(),[...storageWeeks].reverse());
    assert.equal(w.start,dates[7*i]);
    assert.equal(w.end,week);
    assert.equal(s.week,w.end);
    assert.ok(w.issued<w.start && s.release>week);
    assert.equal(s.release,["2025-01-23","2025-01-30","2025-02-06"][i]);
    assert.deepEqual([gas.actual,gas.typical,gas.gap],[[235,208.9,26.1],[285,207.1,77.9],[206,203.2,2.8]][i]);
    for(const code of codes) {
      const p=raw.observations[code], h=heating(code,week);
      assert.equal(h.actual,sum(p.days.slice(i*7,i*7+7)));
      assert.equal(h.typical,+sum(p.baseline.slice(i*7,i*7+7)).toFixed(1));
      assert.equal(h.gap,+(h.actual-h.typical).toFixed(1));
    }
  }
});

test("NOAA utility gas–weighted national HDD and population-weighted states use separate series",()=>{
  assert.equal(sources.length,22);
  const urls=new Set(sources.map(input=>input.url));
  for(const year of Array.from({length:11},(_,i)=>2015+i)) for(const kind of ["StatesCONUS","UtilityGas"]){
    assert.ok(urls.has("https://ftp.cpc.ncep.noaa.gov/htdocs/degree_days/weighted/daily_data/"+year+"/"+kind+".Heating.txt"));
  }
  for(const input of sources) assert.match(input.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(heating("CONUS",cold).series.slice(7,14),[32,38,45,47,44,41,38]);
  const tx=heating("TX",cold);
  assert.deepEqual(tx.series.slice(7,14),[15,31,36,36,30,27,22]);
  assert.deepEqual([tx.actual,tx.typical,tx.gap],[197,102.3,94.7]);
  assert.equal(heating("CA",cold).gap,-0.8);
});

test("monthly home and business flows convert MMcf to Bcf exactly once and stay fixed across weeks",()=>{
  assert.deepEqual(deliveries("TX"),{residential:59.627,commercial:32.481,total:92.108});
  assert.deepEqual(deliveries("NY"),{residential:87.517,commercial:49.061,total:136.578});
  assert.equal(deliveries("CONUS"),null);
  for(const code of codes) {
    const {total,residential,commercial}=deliveries(code);
    assert.equal(total,sum(raw.observations[code].jan)/1000);
    assert.ok(Math.abs(total-residential-commercial)<1e-10);
    for(const week of weekEnds) assert.equal(mapValue(code,"deliveries",readWeek(week))[1],total.toFixed(1)+" Bcf");
  }
});

test("all 720 map readings resolve to a valid legend color and a labeled value",()=>{
  const sizes={heating:6,forecast:4,deliveries:5,storage:5,producers:3};
  assert.deepEqual(Object.keys(layers).sort(),Object.keys(sizes).sort());
  for(const [layer,size] of Object.entries(sizes)) {
    assert.equal(legend[layer].length,size);
    assert.ok(descriptions[layer].length>0);
    for(const [label,color] of legend[layer]) {
      assert.ok(label.length>0);
      assert.match(color,/^#[0-9a-f]{6}$/i);
    }
    for(const week of weekEnds) {
      const snap=readWeek(week);
      for(const code of codes) {
        const [index,value]=mapValue(code,layer,snap);
        assert.ok(Number.isInteger(index) && index>=0 && index<size,week+" "+code+" "+layer);
        assert.ok(value && !/NaN|undefined|Infinity/.test(value));
      }
    }
  }
  const snap=readWeek(cold);
  assert.deepEqual(mapValue("FL","forecast",snap),[3,"Split outlook"]);
  assert.deepEqual(mapValue("TX","heating",snap),[5,"+94.7 HDD"]);
  assert.deepEqual(mapValue("TX","storage",snap),[4,"South Central · 136 Bcf draw"]);
  assert.deepEqual(mapValue("TX","storage",snap),mapValue("LA","storage",snap));
  assert.equal(mapValue("TX","producers",snap)[0],2);
  assert.equal(mapValue("NY","producers",snap)[0],0);
});

test("missing, unsupported, duplicated or mistimed dates cannot silently fall back to a neighboring week",()=>{
  for(const week of [undefined,null,"","2025-01-25","2025-01-32","2025-1-24","2024-01-24","2025-01-24T12:00:00Z"]) {
    assert.equal(heating("TX",week),null);
    assert.equal(readWeek(week),null);
  }
  const {w,s}=readWeek(cold);
  for(const invalid of [[],[w,w],[{...w,start:"2025-01-19"}],[{...w,end:"2025-01-31"}],[{...w,issued:w.start}],
    [{...w,states:{...w.states,NY:undefined}}]]) assert.equal(readWeek(cold,invalid,[s]),null);
  for(const invalid of [[],[s,s],[{...s,release:cold}]]) assert.equal(readWeek(cold,[w],invalid),null);
  for(const invalid of [dates.slice(1),[...dates].reverse(),dates.map((d,i)=>i===7?cold:d)])
    assert.equal(heating("TX",cold,raw.observations,invalid),null);
});

test("require the exact CPC issue and EIA release dates, including across the month boundary",()=>{
  for(const week of weekEnds) {
    const {w,s}=readWeek(week);
    for(const issued of [undefined,null,"","2025-00-03","2025-01-04",w.start])
      assert.equal(readWeek(week,[{...w,issued}],[s]),null);
    for(const release of [undefined,null,"","2025-99-32","2025-02-07",week])
      assert.equal(readWeek(week,[w],[{...s,release}]),null);
  }
});

test("missing observations remain unavailable instead of becoming zeros",()=>{
  const tx=raw.observations.TX;
  for(const bad of [null,NaN,Infinity,-1]) {
    assert.equal(heating("TX",cold,{TX:{...tx,days:tx.days.map((v,i)=>i===7?bad:v)}}),null);
    assert.equal(heating("TX",cold,{TX:{...tx,baseline:tx.baseline.map((v,i)=>i===8?bad:v)}}),null);
    assert.equal(deliveries("TX",{TX:{...tx,jan:[bad,0]}}),null);
  }
  assert.equal(heating("TX",cold,{TX:{...tx,days:tx.days.slice(1)}}),null);
  assert.equal(heating("__proto__",cold),null);
  assert.equal(deliveries("TX",{TX:{...tx,jan:[1]}}),null);
  assert.deepEqual(deliveries("TX",{TX:{...tx,jan:[0,0]}}),{residential:0,commercial:0,total:0});
});
