// Offline. Pass the archived MTA groups JSON and NOAA bulletin, in that order.
// Download URLs and exact SHA-256 values are in the generated public extracts.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const source = (filename, sha) => {
  const raw = readFileSync(filename);
  assert.equal(createHash('sha256').update(raw).digest('hex'), sha);
  return raw.toString('utf8');
};
const save = (name, data) => writeFileSync(new URL(name,import.meta.url),JSON.stringify(data,null,2)+'\n');
const sha256 = '09bac8a2b8043f0bf6258f4405a85fa3dd5142d9aa35698fea89b668f4215d68';
const entries = JSON.parse(source(process.argv[2],sha256));
const dates = Array.from({ length: 14 }, (_,i) => '2026-04-'+(i+13));
const ids = [...new Set(entries.map(row=>row.station_complex_id))];
const stations = [], excluded = [];
for (const id of ids) {
  const records = entries.filter(row=>row.station_complex_id===id);
  const {station_complex:name, latitude, longitude} = records[0];
  assert.equal(new Set(records.map(row=>row.day)).size,records.length);
  const days = dates.map(day=>records.find(row=>row.day.slice(0,10)===day));
  if (!days.every(row=>row && Number(row.hours)===24)) { excluded.push(name); continue; }
  assert.ok(days.every(row=>row.station_complex===name && row.latitude===latitude && row.longitude===longitude));
  const rides = days.map(row=>Number(row.entries));
  assert.ok(rides.every(n=>Number.isSafeInteger(n) && n>=0));
  stations.push({id,name,lat:Number(latitude),lon:Number(longitude),rides});
}
assert.equal(stations.length,19);
assert.equal(excluded.length,3);
save('stations.json',{dates,stations:stations.sort((a,b)=>a.name.localeCompare(b.name,'en-US',{numeric:true})),excluded,
  source:'https://data.ny.gov/Transportation/MTA-Subway-Hourly-Ridership-Beginning-2025/5wq4-mkjj',
  query:'https://data.ny.gov/resource/5wq4-mkjj.json?%24select=date_trunc_ymd%28transit_timestamp%29+AS+day%2Cstation_complex_id%2Cstation_complex%2Clatitude%2Clongitude%2Csum%28ridership%29+as+entries%2Ccount%28distinct+transit_timestamp%29+as+hours%2Ccount%28%2A%29+as+n&%24where=transit_timestamp+%3E%3D+%272026-04-13T00%3A00%3A00%27+AND+transit_timestamp+%3C+%272026-04-27T00%3A00%3A00%27+AND+transit_mode%3D%27subway%27+AND+borough%3D%27Manhattan%27+AND+latitude+between+40.744+and+40.768+AND+longitude+between+-73.999+and+-73.9665&%24group=date_trunc_ymd%28transit_timestamp%29%2Cstation_complex_id%2Cstation_complex%2Clatitude%2Clongitude&%24order=day%2Cstation_complex_id&%24limit=2000',
  sha256, retrieved:'2026-12-22T09:09:05.695848+00:00'});

const checksum='f46ffc0dc2cf22d16c897a40288cd1cb0cb0f06ef0071f67c0fc12105d0f962a';
const text = source(process.argv[3], checksum);
const states=JSON.parse(readFileSync(new URL('../PlantingMap/paths.json', import.meta.url),'utf8')).states;
const special={CA:['NRN CALIF','SRN CALIF'],MT:['W MONTANA','E MONTANA'],TX:['N TEXAS','S TEXAS','W TEXAS'],
  FL:['FL PNHDL','FL PENIN'],ND:['N DAKOTA'],SD:['S DAKOTA'],NH:['NEW HAMP'],MA:['MASS'],CT:['CONN'],
  RI:['RHODE IS'],PA:['PENN'],WV:['W VIRGINIA'],NC:['N CAROLINA'],SC:['S CAROLINA']};
const windows = [['6-10','2023-07-30','2023-08-03'],['8-14','2023-08-01','2023-08-07']].map(([horizon,start,end])=>{
  const lines = text.split(horizon+' DAY OUTLOOK TABLE')[1].split(/\r?\n/).slice(4,24);
  const rows = new Map();
  for(const line of lines) for(const i of [0,23,46]) {
    const name=line.slice(i,i+12).trim(), temperature=line[i+12], precipitation=line[i+17];
    assert.match(temperature+precipitation,/^[ANB]{2}$/);
    rows.set(name,{name,temperature,precipitation});
  }
  assert.equal(rows.size,60);
  const places=states.map(({state,code})=>({code, regions:(special[code]??[state.toUpperCase()]).map(key=>{
    assert.ok(rows.has(key),key);
    return rows.get(key);
  })}));
  assert.equal(new Set(places.flatMap(place=>place.regions.map(region=>region.name))).size,53);
  return {horizon,start,end,places};
});
save('outlooks.json',{issued:'2023-07-24T19:00:00Z',windows,sha256:checksum,
  source:'https://www.cpc.ncep.noaa.gov/products/archives/short_range/2023/07/24/PMDMRD.20230724.txt',
  retrieved:'2026-10-29T07:04:51.324575+00:00'});
