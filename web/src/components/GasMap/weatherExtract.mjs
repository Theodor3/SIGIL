// Offline rebuild: node weatherExtract.mjs <folder with PMDMRD.202501DD.txt originals>
// The pinned CPC discussions include both horizons. Only use each 8–14 day TEMP column.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const states = JSON.parse(readFileSync(new URL("../PlantingMap/paths.json",import.meta.url),"utf8")).states;
const names = {
  CA:["NRN CALIF","SRN CALIF"], MT:["W MONTANA","E MONTANA"], TX:["N TEXAS","S TEXAS","W TEXAS"],
  FL:["FL PNHDL","FL PENIN"], ND:["N DAKOTA"], SD:["S DAKOTA"], NH:["NEW HAMP"], MA:["MASS"],
  CT:["CONN"], RI:["RHODE IS"], PA:["PENN"], WV:["W VIRGINIA"], NC:["N CAROLINA"], SC:["S CAROLINA"]
};
const hashes = [
  ["03","be937f7766c21d156213fcaa164eeb49c7929c5279958e244459e0316f07087b"],
  ["10","8ee0ab9106854f348bf501beed396000ee226f0f734d6eaf971ac283e21608a5"],
  ["17","887c0a9a1bbe0194c86c8dc8850a1beaaab9a3d69378558517a567b8f807d14d"]
];

export function extractWeather(read) {
  const areas = Object.fromEntries(states.map(({code,state})=>[code,names[code]??[state.toUpperCase()]]));
  const regions = Object.values(areas).flat();
  assert.equal(Object.keys(areas).length,48);
  assert.equal(new Set(regions).size,53);
  const bulletins = hashes.map(([dd,sha256])=>{
    const file = "PMDMRD.202501"+dd+".txt";
    const source = "https://www.cpc.ncep.noaa.gov/products/archives/short_range/2025/01/"+dd+"/"+file;
    const raw = read(file,source);
    assert.equal(createHash("sha256").update(raw).digest("hex"),sha256,file);
    const text = raw.toString("utf8");
    const lines = text.split(/\r?\n/);
    assert.equal(lines[2].trim(),"300 PM EST Fri January "+dd+" 2025");
    assert.match(text,/1991-2020 base period means/);
    const confidence = Number(text.match(/FORECAST CONFIDENCE FOR THE 8-14 DAY PERIOD:[^\n]*?([1-5]) out of 5/)?.[1]);
    assert.ok(Number.isInteger(confidence));
    const pos = lines.findIndex(l=>l.trim()==="8-14 DAY OUTLOOK TABLE");
    assert.ok(pos>0);
    const start=+dd+8, end=+dd+14;
    assert.equal(lines[pos+1].trim(),"Outlook for Jan "+start+" - "+end+" 2025");
    assert.equal(lines[pos+3].trim().replace(/\s+/g," "),"STATE TEMP PCPN STATE TEMP PCPN STATE TEMP PCPN");
    const table = new Map();
    for (const line of lines.slice(pos+4,pos+24)) {
      for(const offset of [0,23,46]) {
        const name=line.slice(offset,offset+12).trim();
        const category=line[offset+12];
        assert.match(category,/^[ANB]$/);
        assert.ok(!table.has(name));
        table.set(name,category);
      }
    }
    assert.equal(table.size,60);
    for (const region of regions) assert.ok(table.has(region),region);
    assert.ok([...table.keys()].every(k=>regions.includes(k)||k.startsWith("AK ")));
    const issued="2025-01-"+dd;
    return {issued,issuedAt:issued+"T20:00:00Z",start:"2025-01-"+start,end:"2025-01-"+end,
      source,sha256,confidence,temperature:Object.fromEntries(regions.map(name=>[name,table.get(name)]))};
  });
  return {areas,bulletins};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  assert.ok(process.argv[2],"Supply a directory with three archived CPC discussions");
  const data=extractWeather(file=>readFileSync(join(process.argv[2],file)));
  writeFileSync(new URL("weather.json",import.meta.url),JSON.stringify(data,null,2)+"\n");
}
