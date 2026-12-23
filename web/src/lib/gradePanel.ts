import type { Tape } from "./equityTape.ts";
import type { readFrozenHorizons } from "./frozenHorizons.ts";
import { decemberCalendar } from "./decemberCalendar.ts";
import { frozenOutcome, scoreFrozenBasket } from "./frozenOutcome.ts";

type Forecast = Awaited<ReturnType<typeof readFrozenHorizons>>;
type StockResult = { ticker: string; returnFraction: number; up: boolean; credit: number };
type Period = { count: number; brier: number; baselineBrier: number; share: number; stocks: StockResult[] };
type Report = { ready: true; periods: Period[] } | { ready: false; reason: string };

export function topFiveCredits(returns: readonly number[]): number[] {
  if (returns.length < 5 || !returns.every(Number.isFinite)) throw Error("Expected a complete return panel.");
  const threshold = [...returns].sort((a,b)=>b-a)[4];
  const places = 5 - returns.filter(r=>r>threshold).length;
  const split = places / returns.filter(r=>r===threshold).length;
  return returns.map(r=>r>threshold ? 1 : r===threshold ? split : 0);
}

// The receipt requires the entire panel to mature before even the first score is released.
// The caller supplies only the digest-pinned receipt and a locally validated price file.
export function gradePanel(forecast: Forecast, tape: Tape | null, nowUtc: string): Report {
  const wait = (reason:string):Report => ({ready:false,reason});
  const last = decemberCalendar[20];
  if (!Number.isFinite(Date.parse(nowUtc)) || Date.parse(nowUtc) < Date.parse(last.closeUtc))
    return wait("Scores stay locked until all 108 outcomes mature. The last scheduled close is January 21, 2027 at 4 PM ET.");
  if (forecast.asOf !== decemberCalendar[0].date || forecast.groups.length !== 3 ||
      forecast.groups.some((g,i)=>g.count!==[1,5,20][i] || g.expires_at!==decemberCalendar[g.count].closeUtc))
    return wait("The receipt and the scheduled sessions disagree.");
  if (!tape || tape.asOf < last.date)
    return wait("Use Load prices to import all 36 stocks through January 21, 2027 or later.");
  const expected = decemberCalendar.map(s=>s.date);
  // checkTape also checks that every stock uses exactly the same sequence.
  const observed = tape.rows[0]?.bars.filter(b=>b.date>=forecast.asOf && b.date<=last.date).map(b=>b.date);
  if (!observed || observed.join()!==expected.join())
    return wait("Reported sessions differ from the schedule. Verify the exchange dates before scoring.");
  const periods:Period[]=[];
  for (const group of forecast.groups) {
    const basket=scoreFrozenBasket(tape,group.rows,forecast.asOf,group.expires_at,nowUtc);
    if (basket.status!=="ok") return wait(basket.reason);
    const outcomes:Omit<StockResult,"credit">[]=[];
    for (const row of group.rows) {
      const result=frozenOutcome(tape,row.ticker,forecast.asOf,group.expires_at,nowUtc);
      if (result.status!=="ok") return wait(result.reason);
      outcomes.push({ticker:row.ticker,returnFraction:result.returnFraction,up:result.up});
    }
    const credits=topFiveCredits(outcomes.map(s=>s.returnFraction));
    // Order comes directly from the pinned forecast file, never from the outcomes.
    periods.push({count:group.count, brier:basket.brier, baselineBrier:basket.baselineBrier,
      share:credits.slice(0,5).reduce((a,b)=>a+b,0)/5,
      stocks:outcomes.map((stock,i)=>({...stock,credit:credits[i]}))});
  }
  return {ready:true,periods};
}
