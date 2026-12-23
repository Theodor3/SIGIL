import { openingStudy, SHORT_DAYS, tradingDate, type OpeningPanel } from "./openingStudy.ts";

// The previous *exchange* session may be separated by weekends or holidays.
// Never walk past a missing, partial or shortened session to an older price.
function priorTradingDate(day: string) {
  const midnight = Date.parse(day + "T00:00:00Z");
  for (let ms = midnight - 86400000; ms >= Date.UTC(2024, 0, 1); ms -= 86400000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    if (tradingDate(date)) return date;
  }
  return null;
}

const mean = (xs: number[]) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;

// This accepts only parseOpeningCSV's validated panel of complete symbol-days.
// It does not consume the separate IBM pilot's aggregate results.
export function intradayComparison(panel: OpeningPanel, bps: number) {
  const original = openingStudy(panel, bps);
  const bySession = new Map(panel.sessions.map(s => [s.day + "|" + s.ticker, s]));
  let short = 0;
  let noPrior = 0;
  const pairs = original.rows.flatMap(row => {
    if (SHORT_DAYS.has(row.day) || row.lateOpen === null) {
      short++;
      return [];
    }
    const previousDay = priorTradingDate(row.day);
    const prior = previousDay && bySession.get(previousDay + "|" + row.ticker);
    if (!prior || SHORT_DAYS.has(prior.day)) {
      noPrior++;
      return [];
    }
    const first = (row.tenClose - prior.exit) / prior.exit;
    const last = (row.exit - row.lateOpen) / row.lateOpen;
    const lateNet = last - bps / 10000;
    return [{
      day: row.day, ticker: row.ticker, priorDay: prior.day, previousClose: prior.exit,
      tenClose: row.tenClose, lateOpen: row.lateOpen, exit: row.exit, first, last,
      buyFive: row.buy, buyThirty: first > 0,
      originalNet: row.baseline, lateNet,
    }];
  });
  type Pair = typeof pairs[number];
  function evaluate(buy: (p: Pair) => boolean, net: (p: Pair) => number) {
    const active = pairs.filter(buy);
    return {
      trades: active.length,
      strategy: mean(pairs.map(p => buy(p) ? net(p) : 0)),
      always: mean(pairs.map(net)),
      gap: mean(pairs.map(p => buy(p) ? 0 : -net(p))),
    };
  }
  const up = pairs.filter(p => p.buyThirty);
  const flatOrDown = pairs.filter(p => !p.buyThirty);
  return {
    pairs, short, noPrior,
    five: evaluate(p => p.buyFive, p => p.originalNet),
    fiveLate: evaluate(p => p.buyFive, p => p.lateNet),
    thirty: evaluate(p => p.buyThirty, p => p.lateNet),
    lastAfterUp: mean(up.map(p => p.last)),
    lastAfterFlatOrDown: mean(flatOrDown.map(p => p.last)),
  };
}
