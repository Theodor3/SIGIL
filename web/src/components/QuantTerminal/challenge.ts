import { defaults, simulate, type Model } from "./simulation.ts";

// Forecast gross returns, independently of the terminal's editable scenarios.
export const contenders = ["flat", "historical", "gbm", "ou", "heston", "merton"] as const;
export type Contender = typeof contenders[number];
export type Prediction = { p05: number; p50: number; p95: number };
export type ChallengeRow = {
  date: string;
  endDate: string;
  startIndex: number;
  actual: number;
  vol: number;
  meanLevel: number;
  seed: number;
  predictions: Record<Contender, Prediction>;
};
export type ChallengeScore = {
  pinballBps: number;
  coverage: number;
  medianAEbps: number;
};
export type ChallengeResult = {
  rows: ChallengeRow[];
  scores: Record<Contender, ChallengeScore> | null;
  available: number;
  required: number;
  paths: number;
  skipped: number;
};

const lookback = 252;
const recent = 63;
const limit = 48;
const paths = 1536;

function quantile(sorted: number[], q: number) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
}

function gross(from: number, to: number) {
  const change = (to - from) / from;
  if (!Number.isFinite(change)) throw new RangeError("Check the price scale.");
  return change;
}

// The complete empirical distribution of historical contiguous blocks, not
// independent draws of individual returns. Training blocks may overlap.
function empirical(training: readonly number[], sessions: number): Prediction {
  const changes = [];
  for (let i = sessions; i < training.length; i++) {
    changes.push(gross(training[i - sessions], training[i]));
  }
  changes.sort((a, b) => a - b);
  return { p05: quantile(changes, .05), p50: quantile(changes, .5), p95: quantile(changes, .95) };
}

// Shared with seed sensitivity runs. The seed changes, but the fixed model
// parameters, fitted inputs, path count and scoring conventions must not.
export function challengeForecast(
  model: Model, spot: number, sessions: number, seed: number, vol: number, meanLevel: number,
): Prediction {
  const { p05, p50, p95 } = simulate({
    ...defaults(spot), model, seed, sessions, paths, vol, meanLevel, longVol: vol,
    costBps: 0, drift: 0, logShock: 0,
    kappa: 4, rho: -.6, volOfVol: .5, jumpRate: 3, jumpMean: -.04, jumpVol: .08,
  }).bands[sessions];
  return { p05: gross(spot, p05), p50: gross(spot, p50), p95: gross(spot, p95) };
}

// Accept exactly one trailing window, without access to its future outcome.
function forecast(training: readonly number[], sessions: number, seed: number) {
  const spot = training[lookback];
  let mean = 0, m2 = 0, logLevel = 0;
  for (let n = 1; n <= recent; n++) {
    const i = lookback - recent + n;
    const r = Math.log(training[i] / training[i - 1]);
    const delta = r - mean;
    mean += delta / n;
    m2 += delta * (r - mean);
    logLevel += Math.log(training[i] / spot);
  }
  const vol = Math.sqrt(252 * m2 / (recent - 1));
  const meanLevel = spot * Math.exp(logLevel / recent);
  if (!Number.isFinite(vol) || !Number.isFinite(meanLevel) || meanLevel <= 0)
    throw new RangeError("Check the price scale.");
  // Outside the engine's supported domain, omit every contender for this
  // origin. Never cap volatility, substitute a prior, or change the grid.
  if (vol > 3) return null;

  const modelForecast = (model: Model) => challengeForecast(model, spot, sessions, seed, vol, meanLevel);
  const predictions = {
    flat: { p05: 0, p50: 0, p95: 0 },
    historical: empirical(training, sessions),
    gbm: modelForecast("gbm"),
    ou: modelForecast("ou"),
    heston: modelForecast("heston"),
    merton: modelForecast("merton"),
  };
  return { vol, meanLevel, seed, predictions };
}

function pinball(error: number, q: number) {
  return error * (error < 0 ? q - 1 : q);
}

export function scoreChallenge(rows: readonly ChallengeRow[], key: Contender): ChallengeScore {
  if (!rows.length) throw new RangeError("At least one scored window is required.");
  let loss = 0, covered = 0;
  const errors = [];
  for (const { actual, predictions } of rows) {
    const { p05, p50, p95 } = predictions[key];
    loss += pinball(actual - p05, .05) + pinball(actual - p50, .5) + pinball(actual - p95, .95);
    if (p05 <= actual && actual <= p95) covered++;
    errors.push(Math.abs(actual - p50));
  }
  errors.sort((a, b) => a - b);
  const pinballBps = 10_000 * loss / (3 * rows.length);
  const medianAEbps = 10_000 * quantile(errors, .5);
  if (!Number.isFinite(pinballBps + medianAEbps)) throw new RangeError("Check the price scale.");
  return { pinballBps, coverage: covered / rows.length, medianAEbps };
}

/**
 * Origins start at observation index 252 and advance one whole horizon.
 * Appending observations can retire old folds, but never shifts a forecast.
 * Both outcomes and prediction quantiles are simple returns in fractions.
 */
export function challenge(
  dates: readonly string[], closes: readonly number[], sessions: number,
): ChallengeResult {
  if (!Number.isInteger(sessions) || sessions < 5 || sessions > 60)
    throw new RangeError("Use a whole horizon from 5 to 60 sessions.");
  if (dates.length !== closes.length) throw new RangeError("Dates and closes must match.");
  for (let i = 0; i < closes.length; i++) {
    const date = dates[i];
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date || (i > 0 && date <= dates[i - 1]))
      throw new RangeError("Use valid YYYY-MM-DD dates in strictly increasing order.");
    if (!(Number.isFinite(closes[i]) && closes[i] > 0))
      throw new RangeError("Closes must be positive and finite.");
  }

  const required = lookback + 1 + sessions;
  const available = Math.max(0, Math.floor((closes.length - 1 - lookback) / sessions));
  const rows: ChallengeRow[] = [];
  let skipped = 0;
  for (let fold = Math.max(0, available - limit); fold < available; fold++) {
    const startIndex = lookback + fold * sessions;
    const end = startIndex + sessions;
    const date = dates[startIndex];
    // One date seed shared across models, independent of the end of the file.
    const seed = Number(date.replace(/-/g, ""));
    const prediction = forecast(closes.slice(startIndex - lookback, startIndex + 1), sessions, seed);
    if (!prediction) {
      skipped++;
      continue;
    }
    rows.push({
      date, endDate: dates[end], startIndex, actual: gross(closes[startIndex], closes[end]), ...prediction,
    });
  }
  const scores = rows.length
    ? Object.fromEntries(contenders.map(key => [key, scoreChallenge(rows, key)])) as Record<Contender, ChallengeScore>
    : null;
  return { rows, scores, available, required, paths, skipped };
}
