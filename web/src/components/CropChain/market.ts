import crop from "../../data/cornReplay.json" with { type: "json" };
import tape from "../../data/crossReplay.json" with { type: "json" };

type Report = Pick<(typeof crop.rows)[number], "week" | "asOf" | "targetWeek" | "targetAsOf" |
  "predicted" | "actual" | "sourceUrl" | "targetUrl">;
type Window = (typeof tape.cropEvents)[number];
export type MarketEvent = Report & Window;
export type Cost = 10 | 25;

const isoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const share = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400000;

// The USDA outcome release defines the event. The session calendars and the
// three-session exit come from research/overnight/cross_market.py. Never use
// the Sunday observation, prior forecast date or array offset as a price key.
export function joinMarket(reports: Report[], windows: Window[]): MarketEvent[] {
  const byRelease = new Map(windows.map(w => [w.release, w]));
  if (byRelease.size !== windows.length || reports.length !== windows.length ||
    reports.some(r => !isoDate(r.targetAsOf))) return [];
  const weeks = new Set<string>();
  const events: MarketEvent[] = [];
  for (const r of reports.slice().sort((a, b) => a.targetAsOf.localeCompare(b.targetAsOf))) {
    const w = byRelease.get(r.targetAsOf);
    if (!w || weeks.has(r.targetWeek) || ![r.week, r.asOf, r.targetWeek, w.entry, w.exit].every(isoDate)
      || !(r.week < r.asOf && r.asOf < r.targetWeek && r.targetWeek < w.release && w.release < w.entry)
      || days(r.week, r.targetWeek) !== 7 || new Date(r.targetWeek).getUTCDay() !== 0
      || days(w.release, w.entry) > 5 || days(w.entry, w.exit) < 3
      || (events.length && w.entry < events[events.length - 1].exit)
      || !share(r.actual) || !share(r.predicted)
      || ![w.CORN, w.DBA, w.SPY].every(n => Number.isFinite(n) && n > -10000)) return [];
    const surprise = r.actual - r.predicted;
    const slow = surprise < 0;
    if (slow !== w.slow || surprise !== w.surprise) return [];
    weeks.add(r.targetWeek);
    byRelease.delete(w.release);
    events.push({ ...r, ...w, slow, surprise });
  }
  return events;
}

export const marketEvents = joinMarket(crop.rows, tape.cropEvents);

// Values stay in basis points until display. For matched comparisons all
// funds trade on the same slow reports. For the timing test count idle cash.
export function marketSummary(events: MarketEvent[], fee: Cost) {
  const slow = events.filter(e => e.slow);
  const sum = (rows: MarketEvent[], symbol: "CORN" | "DBA" | "SPY") =>
    rows.reduce((total, e) => total + e[symbol] - fee, 0);
  const mean = (total: number, count: number) => count ? total / count : null;
  const corn = sum(slow, "CORN");
  return {
    reports: events.length,
    trades: slow.length,
    wins: slow.filter(e => e.CORN > fee).length,
    CORN: mean(corn, slow.length),
    DBA: mean(sum(slow, "DBA"), slow.length),
    SPY: mean(sum(slow, "SPY"), slow.length),
    withCash: mean(corn, events.length),
    everyReport: mean(sum(events, "CORN"), events.length),
  };
}

export function marketComparison(events: MarketEvent[], fee: Cost) {
  const split = "2023-01-01";
  const early = events.filter(e => e.exit < split);
  const late = events.filter(e => e.release >= split);
  const included = [...early, ...late];
  const years = [...new Set(included.map(e => e.release.slice(0, 4)))].sort();
  const seasons = years.map(year => ({
    year, ...marketSummary(included.filter(e => e.release.startsWith(year)), fee),
  }));
  return {
    early: marketSummary(early, fee),
    late: marketSummary(late, fee),
    spanning: events.length - early.length - late.length,
    seasons,
  };
}
