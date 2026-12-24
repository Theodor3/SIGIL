import data from "./demand.json" with {type:"json"};
import geography from "../PlantingMap/paths.json" with {type:"json"};
import { type StorageRegion, storageRegions, storageWeeks } from "./storage.ts";
import { weatherWeeks } from "./weather.ts";
import { producerMatches } from "./producers.ts";

export const regionsUrl = "https://www.eia.gov/dnav/ng/tbldefs/ng_stor_wkly_tbldef2.asp";
// EIA's five working-gas reporting regions (the map covers 48 states, excluding DC).
const membership:Record<StorageRegion,string[]> = {
  East:"CT DE FL GA MA MD ME NH NJ NY NC OH PA RI SC VT VA WV".split(" "),
  Midwest:"IL IN IA KY MI MN MO TN WI".split(" "),
  Mountain:"AZ CO ID MT NE NM NV ND SD UT WY".split(" "),
  Pacific:["CA","OR","WA"],
  "South Central":"AL AR KS LA MS OK TX".split(" ")
};
export function regionOf(code:string) {
  const found=storageRegions.filter(r=>membership[r].includes(code));
  return found.length===1 ? found[0] : undefined;
}
export const dates = data.dates;
export const sources = data.inputs;
export const states = geography.states;
export const weekEnds = ["2025-01-17","2025-01-24","2025-01-31"];
type Readings = {days:number[]; baseline:number[]; jan:number[]|null};
const points:Record<string,Readings>=data.observations;
const valid=(n:number)=>Number.isFinite(n) && n>=0;
const plus=(a:number,b:number)=>a+b;
export function heating(code:string, week:string, archive=points, days=dates) {
  const p=archive[code];
  const last=days.indexOf(week);
  if (!Object.prototype.hasOwnProperty.call(archive,code) || !p || !weekEnds.includes(week) ||
      days.lastIndexOf(week)!==last || last<6 || days.length!==21 || p.days.length!==days.length ||
      p.baseline.length!==days.length || !p.days.every(valid) || !p.baseline.every(valid) ||
      days.some((d,i)=>d!=="2025-01-"+(11+i))) return null;
  const slice=(values:number[])=>values.slice(last-6,last+1).reduce(plus,0);
  const actual=slice(p.days), typical=+slice(p.baseline).toFixed(1);
  return { actual, typical, gap:+(actual-typical).toFixed(1), series:p.days, reference:p.baseline };
}
// January state deliveries are reported in MMcf. Keep them outside weekly computations.
export function deliveries(code:string, archive=points) {
  const pair=archive[code]?.jan;
  if (!pair || pair.length!==2 || !pair.every(valid)) return null;
  return {residential:pair[0]/1000,commercial:pair[1]/1000,total:(pair[0]+pair[1])/1000};
}

// In this fixed sample all three Friday weeks have Thursday EIA reports.
const offset=(date:string,days:number)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
export function readWeek(week:string, outlooks=weatherWeeks, reports=storageWeeks) {
  if (!weekEnds.includes(week)) return null;
  const obs=outlooks.filter(w=>w.week===week);
  const stats=reports.filter(w=>w.week===week);
  const gas=heating("CONUS",week);
  const w=obs[0], s=stats[0];
  if (!gas || obs.length!==1 || stats.length!==1 || w.end!==week ||
    w.start!==dates[dates.indexOf(week)-6] || w.issued!==offset(week,-14) ||
    s.release!==offset(week,6) ||
    states.length!==48 || !states.every(({code})=>regionOf(code) && w.states[code] && heating(code,week) && deliveries(code))) return null;
  return {w,s,gas};
}
export const layers={
  heating:"Heating need", forecast:"Temperature forecast", deliveries:"Gas deliveries",
  storage:"Storage", producers:"Producers"
};
export type Layer = keyof typeof layers;
export const descriptions={
  heating:"Extra heating degree days against the same dates in 2015–24. Higher values mean more need for heat.",
  forecast:"NOAA’s 8–14 day outlook against 1991–2020 temperatures. A split state has different regional outlooks.",
  deliveries:"Gas delivered to homes and businesses in January 2025. Includes uses beyond heating. Monthly totals stay fixed across weeks.",
  storage:"Weekly draw in each of five EIA regions. Every state in a region shows the same total, including states without storage.",
  producers:"Reported operations of four producers in the study. Colored states indicate locations, not sales destinations or profit."
};
export const legend:Record<Layer,[string,string][]> = {
  heating:[["Below −20","#ed9d68"],["−20 to <0","#d6bfa2"],["0 to <30","#9bcfcb"],["30 to <60","#5db8d4"],["60 to <90","#377fbd"],["90+","#454fa8"]],
  forecast:[["Below normal","#508ed0"],["Near normal","#aec8bc"],["Above normal","#e8a366"],["Split","#aa8ebf"]],
  deliveries:[["Under 10","#c0ddc5"],["10 to <25","#7bc7ad"],["25 to <50","#3ca997"],["50 to <80","#237b77"],["80+","#165556"]],
  storage:[["Under 20","#d9d3e8"],["20 to <50","#aba3d5"],["50 to <80","#8a7bc7"],["80 to <110","#6556af"],["110+","#493285"]],
  producers:[["Outside sample","#374954"],["One producer","#74cfac"],["Two producers","#efbd77"]]
};
export const category={A:"Above normal",B:"Below normal",N:"Near normal",mixed:"Split outlook"};
export const sign=(n:number, digits=0)=>(n>0?"+":"")+n.toFixed(digits);
type Snapshot=NonNullable<ReturnType<typeof readWeek>>;
function bin(n:number,bounds:number[]) {return bounds.filter(b=>n>=b).length}
export function mapValue(code:string, layer:Layer, snap:Snapshot):[number,string] {
  switch (layer) {
    case "forecast": {
      const c=snap.w.states[code];
      return [{B:0,N:1,A:2,mixed:3}[c],category[c]];
    }
    case "heating": {
      const g=heating(code,snap.w.week)!.gap;
      return [bin(g,[-20,0,30,60,90]),sign(g,1)+" HDD"];
    }
    case "deliveries": {
      const v=deliveries(code)!.total;
      return [bin(v,[10,25,50,80]),v.toFixed(1)+" Bcf"];
    }
    case "storage": {
      const region=regionOf(code)!;
      const draw=-snap.s.regions[region].change;
      return [bin(draw,[20,50,80,110]),region+" · "+draw+" Bcf draw"];
    }
    case "producers": {
      const names=producerMatches(code).map(p=>p.ticker);
      return [names.length,names.join(" + ")||"Outside sample"];
    }
  }
}
