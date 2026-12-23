import { checkTape, type Tape } from "./equityTape.ts";

type Refusal = {
  status: "pending" | "stale" | "missing" | "invalid" | "future";
  reason: string;
};
type Outcome = Refusal | { status: "ok"; returnFraction: number; up: boolean };
type Forecast = { ticker: string; probability: number; baseline: number };
type BasketScore = Refusal | {
  status: "ok"; count: number; brier: number; baselineBrier: number; improvement: number;
};

// Each group of the pinned December receipt has exactly 36 paired forecasts.
const BASKET_SIZE = 36;
const validSymbol = (s: string) => typeof s === "string" && /^[A-Z][A-Z0-9.-]{0,11}$/.test(s);
const validDay = (s: string) => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const probability = (p: number) => Number.isFinite(p) && p >= 0 && p <= 1;

// Fixed-width UTC comparisons retain sub-millisecond receipt precision.
function utc(value: string): string | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4}-\d\d-\d\d)T((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,9}))?(?:Z|\+00:00)$/.exec(value);
  return m && validDay(m[1]) ? m[1] + "T" + m[2] + "." + (m[3] ?? "").padEnd(9, "0") : null;
}

/** Use one imported tape vintage for both adjusted closes. Never substitute adjacent dates. */
export function frozenOutcome(
  tape: Tape, ticker: string, referenceDate: string, targetCloseUtc: string | null, asOfUtc: string,
): Outcome {
  const now = utc(asOfUtc);
  if (!now || !validDay(referenceDate) || !validSymbol(ticker))
    return { status: "invalid", reason: "Provide a ticker, reference date and explicit UTC as-of time." };
  if (targetCloseUtc === null)
    return { status: "pending", reason: "A verified target session close is required." };
  const close = utc(targetCloseUtc);
  if (!close || close.slice(0, 10) <= referenceDate)
    return { status: "invalid", reason: "Target close must be UTC and later than the reference date." };
  if (now < close) return { status: "pending", reason: "The target session has not closed yet." };

  const targetDate = close.slice(0, 10);
  const generated = utc(tape?.generatedUtc);
  if (!generated || !validDay(tape?.asOf) || !Array.isArray(tape.rows))
    return { status: "invalid", reason: "The price tape needs valid dates and rows." };
  if (generated > now) return { status: "future", reason: "The tape was generated after the as-of time." };
  if (generated < close || tape.asOf < targetDate)
    return { status: "stale", reason: "Import a later tape covering the target close." };

  const matches = tape.rows.filter(row => row?.ticker === ticker);
  if (!matches.length) return { status: "missing", reason: "Ticker is absent from the tape." };
  if (matches.length !== 1 || tape.omitted?.some(row => row.ticker === ticker))
    return { status: "invalid", reason: "Ambiguous ticker on the tape." };
  const { bars, receivedUtc } = matches[0];
  const received = utc(receivedUtc);
  if (!received || received > generated || !Array.isArray(bars))
    return { status: "invalid", reason: "Invalid ticker receipt or bar history." };
  if (received < close || received.slice(0, 10) <= tape.asOf)
    return { status: "stale", reason: "The ticker receipt must follow the tape's last price date." };

  let start: number | undefined;
  let end: number | undefined;
  let prior = "";
  for (const bar of bars) {
    if (!validDay(bar?.date) || bar.date <= prior || bar.date > tape.asOf
        || !Number.isFinite(bar.adj) || bar.adj <= 0)
      return { status: "invalid", reason: "Adjusted prices must be positive with unique, ordered dates." };
    if (bar.date === referenceDate) start = bar.adj;
    if (bar.date === targetDate) end = bar.adj;
    prior = bar.date;
  }
  if (start === undefined || end === undefined)
    return { status: "missing", reason: "Both exact closes must appear on the same tape." };
  const returnFraction = end / start - 1;
  if (!Number.isFinite(returnFraction) || returnFraction <= -1)
    return { status: "invalid", reason: "Adjusted return is outside numeric range." };
  return { status: "ok", returnFraction, up: end > start };
}

/** Pass the entire original group from readFrozenHorizons. No scores for partial coverage. */
export function scoreFrozenBasket(
  tape: Tape, rows: readonly Forecast[], referenceDate: string, targetCloseUtc: string | null, asOfUtc: string,
): BasketScore {
  if (!Array.isArray(rows) || rows.length !== BASKET_SIZE
      || Array.from(rows).some(row => !row || !validSymbol(row.ticker)
        || !probability(row.probability) || !probability(row.baseline))
      || new Set(rows.map(r => r.ticker)).size !== BASKET_SIZE)
    return { status: "invalid", reason: "Use all 36 distinct forecasts with their paired baseline probabilities." };

  let loss = 0;
  let baselineLoss = 0;
  for (const row of rows) {
    const result = frozenOutcome(tape, row.ticker, referenceDate, targetCloseUtc, asOfUtc);
    if (result.status !== "ok") return { ...result, reason: row.ticker + " — " + result.reason };
    const observed = Number(result.up);
    loss += (row.probability - observed) ** 2;
    baselineLoss += (row.baseline - observed) ** 2;
  }
  // Recheck the import contract before releasing any aggregate, including cross-row dates.
  try { checkTape(tape); }
  catch { return { status: "invalid", reason: "The complete price tape failed validation." }; }
  const brier = loss / BASKET_SIZE;
  const baselineBrier = baselineLoss / BASKET_SIZE;
  return { status: "ok", count: BASKET_SIZE, brier, baselineBrier, improvement: baselineBrier - brier };
}
