import data from "./weather.json" with {type:"json"};
import national from "../../data/cornReplay.json" with {type:"json"};

const date = (day: string, offset: number) =>
  new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0,10);
const single = <T,>(rows:T[]) => rows.length===1 ? rows[0] : undefined;
const pct = (n:number) => Number.isFinite(n) && n>=0 && n<=100;
const nCenters = 65;
export const grid = {centers:data.centers, outline:data.outline};
export const districts = ["Northwest","North central","Northeast","West central","Central",
  "East central","Southwest","South central","Southeast"];
export function summarize(labels:number[]) {
  const above = labels.filter(n=>n>0).length;
  const below = labels.filter(n=>n<0).length;
  return {above, below, normal:labels.length-above-below};
}

// Align by civil week. The two planting levels are both published AFTER the Friday
// cutoff. The prior fieldwork baseline is the report from two Sundays earlier.
export function matchWeather(week:string, archive=data, rows=national.rows) {
  const sample = single(archive.windows.filter(row=>row.week===week));
  if (!sample || !/^2024-05-(12|19)$/.test(week) || sample.cutoff!==date(week,-9)+"T21:00:00Z") return;
  const findMap = (variable:string)=>single(archive.maps.filter(m=>m.week===week && m.variable===variable));
  const rain=findMap("precipitation"), heat=findMap("temperature");
  if (!rain || !heat || archive.centers.length!==nCenters ||
      new Set(archive.centers.map(pair=>pair.join(","))).size!==nCenters ||
      [rain,heat].some(m=>m.issue!==date(week,-14) || m.start!==date(week,-6) ||
        m.labels.length!==nCenters || !m.labels.every(n=>Number.isFinite(n) && Math.abs(n)<=100))) return;
  const getIowa=(end:string)=>single(archive.iowa.filter(r=>r.week===end));
  const prior=getIowa(date(week,-14)), before=getIowa(date(week,-7)), actual=getIowa(week);
  if (!prior || !before || !actual || [prior,before,actual].some(r=>r.report!==date(r.week,1) ||
      !pct(r.planted) || !pct(r.surplus) || !(r.days>=0 && r.days<=7) ||
      [r.districts.planted,r.districts.surplus,r.districts.days].some(values=>values.length!==9 || !values.every(pct))
      || r.districts.days.some(n=>n>7))) return;
  const us=single(rows.filter(r=>r.targetWeek===week));
  if (!us || us.targetAsOf!==actual.report || us.asOf!==before.report || us.week!==before.week ||
      !pct(us.current) || !pct(us.actual)) return;
  const wet=summarize(rain.labels), warm=summarize(heat.labels);
  const outlook=wet.above===nCenters && warm.above===nCenters ? "Warmer and wetter"
    : wet.normal>nCenters/2 && warm.normal>nCenters/2 ? "Mostly near normal" : "Mixed outlook";
  return {
    week, start:rain.start, cutoff:sample.cutoff, report:actual.report, issue:rain.issue, outlook,
    label:"May "+Number(rain.start.slice(-2))+"–"+week.slice(-2)+", 2024",
    priorDays:prior.days, days:actual.days, stateBefore:before.planted, statePlanted:actual.planted,
    stateGain:actual.planted-before.planted, nationalBefore:us.current, nationalPlanted:us.actual,
    nationalGain:us.actual-us.current, prior,before,actual,rain,heat,us,
    districts:districts.map((name,i)=>({name,days:actual.districts.days[i],surplus:actual.districts.surplus[i],
      planted:actual.districts.planted[i],gain:actual.districts.planted[i]-before.districts.planted[i]}))
  };
}
export const weatherWeeks=data.windows.map(({week})=>matchWeather(week)).filter(w=>w!==undefined);
