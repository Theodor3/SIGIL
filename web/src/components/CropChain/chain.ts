import { weatherWeeks } from "./weather.ts";
import { marketEvents, marketSummary, type MarketEvent, type Cost } from "./market.ts";

export const stages = ["weather", "market", "companies"] as const;
export type Stage = (typeof stages)[number];
export const defaultWeek = "2024-05-12";

// Link dated observations only. Company sensitivities deliberately have no event key.
// Never substitute an adjacent release, interpolate or use the Iowa share as the national share.
export function matchCase(week: string, weather = weatherWeeks, tape = marketEvents) {
  const observations = weather.filter(w => w.week === week);
  const prices = tape.filter(e => e.targetWeek === week);
  if (observations.length !== 1 || prices.length !== 1) return null;
  const w = observations[0], e = prices[0];
  if (w.report !== e.targetAsOf || e.release !== w.report || e.asOf !== w.before.report ||
      w.nationalPlanted !== e.actual || w.us.predicted !== e.predicted ||
      w.issue > w.cutoff.slice(0, 10) || w.cutoff.slice(0, 10) >= w.start ||
      !(w.start < w.week && w.week < w.report && w.report < e.entry && e.entry < e.exit) ||
      !Number.isFinite(e.CORN)) return null;
  return { weather:w, event:e };
}

// April 1–7, April 8–14, etc. Sunday observations can move by a day in different
// years. Match on the growing season, never the subsequent return.
function slot(e: MarketEvent) {
  const year = e.targetWeek.slice(0,4);
  return Math.floor((Date.parse(e.targetWeek) - Date.parse(year + "-04-01")) / 604800000);
}
const yearOf = (row: MarketEvent) => row.targetWeek.slice(0,4);
const mean = (a:number[]) => a.length ? a.reduce((s,v) => s+v, 0) / a.length : null;

export function seasonalCheck(rows: MarketEvent[], fee: Cost) {
  const slow = rows.filter(e => e.slow);
  const others = rows.filter(e => !e.slow);
  const controls = new Set<string>();
  const pairs = slow.flatMap(e => {
    const matches = others.filter(o => yearOf(o) !== yearOf(e) && slot(o) === slot(e));
    if (!matches.length) return [];
    matches.forEach(o => controls.add(o.release));
    return [{ week:e.targetWeek, net:e.CORN - fee, control:mean(matches.map(o => o.CORN - fee))!, count:matches.length }];
  });
  const years = [...new Set(rows.map(yearOf))];
  const removed = years.map(y => marketSummary(rows.filter(e => yearOf(e) !== y), fee).CORN)
    .filter((v):v is number => v !== null);
  return {
    all:marketSummary(rows, fee), pairs, others:others.length, controls:controls.size,
    matched:mean(pairs.map(p=>p.net)), baseline:mean(pairs.map(p=>p.control)),
    difference:mean(pairs.map(p=>p.net-p.control)),
    range:removed.length>1 ? [Math.min(...removed),Math.max(...removed)] : null,
  };
}
