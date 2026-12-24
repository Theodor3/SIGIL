// Usage: node demandExtract.mjs <directory of unmodified NOAA text files>
// For every year 2015..2025 save {kind}.Heating.txt as {kind}.{year}.txt.
// No service calls. Revisions change hashes. Review before replacing the frozen map.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import paths from "../PlantingMap/paths.json" with {type:"json"};

// January 2025, million cubic feet, residential and commercial respectively.
// EIA Natural Gas Monthly, Nov 2026 issue, table 14 and table 15, page 4 each.
// https://www.eia.gov/naturalgas/monthly/pdf/table_14.pdf
// https://www.eia.gov/naturalgas/monthly/pdf/table_15.pdf
// The links are rolling editions. Totals include AK/HI/DC. Individual rows round.
const deliveries={
  AL: [8773,5555],
  AZ: [7814,4783],
  AR: [6874,7916],
  CA: [64171,34279],
  CO: [26084,10783],
  CT: [10518,9557],
  DE: [3074,1933],
  FL: [3405,7694],
  GA: [32799,12777],
  ID: [6521,4335],
  IL: [83610,41616],
  IN: [29293,18722],
  IA: [14114,10111],
  KS: [15218,7607],
  KY: [12282,8546],
  LA: [9000,5557],
  ME: [636,1734],
  MD: [19263,12019],
  MA: [25536,16505],
  MI: [63627,31554],
  MN: [29803,21446],
  MS: [6152,4046],
  MO: [22669,12615],
  MT: [3479,4096],
  NE: [8063,5983],
  NV: [8604,4540],
  NH: [1513,1875],
  NJ: [50627,26789],
  NM: [8053,4146],
  NY: [87517,49061],
  NC: [20613,13234],
  ND: [2563,3123],
  OH: [64455,36750],
  OK: [15164,9019],
  OR: [8093,4977],
  PA: [53783,32246],
  RI: [4050,2721],
  SC: [10333,4841],
  SD: [2791,2331],
  TN: [17914,10866],
  TX: [59627,32481],
  UT: [15322,8287],
  VT: [727,1076],
  VA: [20567,12931],
  WA: [14359,8758],
  WV: [5559,4023],
  WI: [29183,19747],
  WY: [2420,2156],
  AK: [2669,1968],
  HI: [55,197],
  DC: [2591,2614],
  Total: [1021933,602526]
};
for(const i of [0,1]) {
  const sum=Object.entries(deliveries).reduce((n,[code,r])=>code==="Total"?n:n+r[i],0);
  assert.ok(Math.abs(sum-deliveries.Total[i])<=3);
}
const source="https://ftp.cpc.ncep.noaa.gov/htdocs/degree_days/weighted/daily_data";
const dir=process.argv[2];
assert(dir,"Pass the archive directory.");
const inputs=[];
function january(year,kind){
  const bytes=readFileSync(join(dir,kind+"."+year+".txt"));
  const [product,regions,weights,header,...lines]=bytes.toString("ascii").trim().split(/\r?\n/);
  assert.equal(product.trim(),"Product: Daily Heating Degree Days");
  assert.ok(regions.trim().endsWith(kind==="UtilityGas"?"::CensusDivisions":"::StatesCONUS"));
  assert.equal(weights.trim(),"Weights: "+(kind==="UtilityGas"?"Utility Gas":"Population"));
  const dates=header.trim().split("|");
  const positions=Array.from({length:21},(_,i)=>{
    const key=year+"01"+(i+11);
    const col=dates.indexOf(key);
    assert.ok(col>0 && dates.lastIndexOf(key)===col);
    return col;
  });
  const rows=new Map();
  for(const line of lines) {
    const fields=line.trim().split("|");
    assert.ok(!rows.has(fields[0]));
    const values=positions.map(i=>{
      assert.ok(/^\d+$/.test(fields[i]),"Missing observation "+fields[0]+" "+dates[i]);
      return Number(fields[i]);
    });
    rows.set(fields[0],values);
  }
  inputs.push({url:source+"/"+year+"/"+kind+".Heating.txt",sha256:createHash("sha256").update(bytes).digest("hex")});
  return rows;
}
const dates=Array.from({length:21},(_,i)=>"2025-01-"+(i+11));
const codes=paths.states.map(s=>s.code).concat("CONUS");
const history=Object.fromEntries(codes.map(code=>[code,[]]));
for (let year=2015;year<=2025;year++){
  const local=january(year,"StatesCONUS"), national=january(year,"UtilityGas");
  for(const code of codes) {
    const row=(code==="CONUS"?national:local).get(code);
    assert.equal(row?.length,21);
    if (code!=="CONUS") assert.ok(deliveries[code]?.every(Number.isFinite));
    history[code].push(row);
  }
}
const observations=Object.fromEntries(codes.map(code=>{
  const records=history[code];
  const baseline=dates.map((_,i)=>records.slice(0,10).reduce((n,r)=>n+r[i],0)/10);
  const jan=deliveries[code]??null;
  return [code,{days:records[10],baseline,jan}];
}));
writeFileSync(new URL("demand.json",import.meta.url),JSON.stringify({dates,inputs,observations})+"\n");
