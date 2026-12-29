// One observation per session. All returns, rates and annual vols are fractions.
const YEAR = 252
const LOOKBACK = 63
const DECAY = 0.94
const Z95 = 1.6448536269514722

export type DynamicsForecast = {
  probability: number
  p05: number
  p95: number
  vol: number
}
export type DynamicsRow = {
  date: string
  endDate: string
  netReturn: number
  win: boolean
  pastProbability: number
  cumulativeLossGap: { flat: number; ewma: number }
  flat: DynamicsForecast
  ewma: DynamicsForecast
}
export type Score = { brier: number | null; coverage: number | null }
export type DynamicsValidation = {
  rows: DynamicsRow[]
  n: number
  wins: number
  winRate: number | null
  flat: Score
  ewma: Score
  coinBrier: number | null
  pastBrier: number | null
  vol21: number | null
  vol63: number | null
  ewmaVol: number | null
  ratio: number | null
  regime: "Elevated" | "Subdued" | "Typical" | "Unavailable"
}

// Upper standard normal tail, x >= 0. A&S 26.2.17, absolute error < 8e-8.
function normalTail(x: number) {
  const t = 1 / (1 + 0.2316419 * x)
  const polynomial = t * (0.319381530 + t * (-0.356563782 + t *
    (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return polynomial * Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI)
}

// Zero expected gross price change. Deduct the round-trip friction once,
// as a fraction of starting value, from each outcome and both interval bounds.
function forecast(vol: number, horizon: number, cost: number): DynamicsForecast {
  const sigma = vol * Math.sqrt(horizon / YEAR)
  const drift = -0.5 * sigma * sigma
  return {
    vol,
    probability: sigma === 0 ? 0 : normalTail((Math.log1p(cost) - drift) / sigma),
    p05: Math.expm1(drift - Z95 * sigma) - cost,
    p95: Math.expm1(drift + Z95 * sigma) - cost,
  }
}

function sampleVol(returns: number[], count: number) {
  let mean = 0, sum = 0
  for (let i = 0; i < count; i++) {
    const value = returns[returns.length - count + i]
    const delta = value - mean
    mean += delta / (i + 1)
    sum += delta * (value - mean)
  }
  return Math.sqrt(YEAR * sum / (count - 1))
}

function score(rows: DynamicsRow[], model: "flat" | "ewma"): Score {
  if (!rows.length) return { brier: null, coverage: null }
  let error = 0, covered = 0
  for (const row of rows) {
    const { probability, p05, p95 } = row[model]
    error += (probability - Number(row.win)) ** 2
    if (p05 <= row.netReturn && row.netReturn <= p95) covered++
  }
  return { brier: error / rows.length, coverage: covered / rows.length }
}

/**
 * Walk forward from 63 completed log returns. Forecast intervals never overlap.
 * Horizon counts observations. Only already resolved windows enter pastProbability.
 * Recent descriptive estimates include the last close even on an incomplete fold.
 */
export function validateDynamics(
  dates: readonly string[], closes: readonly number[], horizon: number, costBps = 0,
): DynamicsValidation {
  if (!Number.isSafeInteger(horizon) || horizon < 1 || !Number.isFinite(costBps) || costBps < 0)
    throw Error("Use a positive whole-session horizon and a nonnegative cost.")
  if (dates.length !== closes.length) throw Error("Dates and closes must match.")
  for (let i = 0; i < closes.length; i++) {
    if (!Number.isFinite(closes[i]) || closes[i] <= 0) throw Error("Closes must be positive and finite.")
    if (!dates[i] || (i && dates[i] <= dates[i - 1])) throw Error("Use dates in strictly increasing order.")
  }

  const cost = costBps / 10_000
  const rows: DynamicsRow[] = []
  const returns: number[] = []
  let weightedSquares = 0, weight = 0
  let wins = 0, pastLoss = 0, flatGap = 0, ewmaGap = 0
  for (let i = 1; i < closes.length; i++) {
    const r = Math.log(closes[i] / closes[i - 1])
    if (!Number.isFinite(r)) throw Error("Check the close price scale.")
    returns.push(r)
    // Normalize the expanding EWMA by the observed weight, avoiding a zero seed.
    weightedSquares = DECAY * weightedSquares + r * r
    weight = DECAY * weight + 1
    const end = i + horizon
    if (i < LOOKBACK || (i - LOOKBACK) % horizon || end >= closes.length) continue
    const flat = forecast(sampleVol(returns, LOOKBACK), horizon, cost)
    const ewma = forecast(Math.sqrt(YEAR * weightedSquares / weight), horizon, cost)
    // The previous exit is known at this origin. Seed the first forecast at
    // 50% with ten pseudo-wins and ten pseudo-losses, fixed for all samples.
    const pastProbability = (10 + wins) / (20 + rows.length)
    const net = (closes[end] - closes[i]) / closes[i] - cost
    if (!Number.isFinite(net)) throw Error("Check the close price scale.")
    // Floating-point roundoff at the exact break-even price isn't a win.
    const netReturn = Math.abs(net) <= Number.EPSILON * Math.max(1, cost) ? 0 : net
    const win = netReturn > 0
    const outcome = Number(win)
    const referenceLoss = (pastProbability - outcome) ** 2
    pastLoss += referenceLoss
    flatGap += (flat.probability - outcome) ** 2 - referenceLoss
    ewmaGap += (ewma.probability - outcome) ** 2 - referenceLoss
    wins += outcome
    rows.push({
      date: dates[i], endDate: dates[end], netReturn, win, flat, ewma, pastProbability,
      cumulativeLossGap: { flat: flatGap, ewma: ewmaGap },
    })
  }

  const n = rows.length
  const vol21 = returns.length >= 21 ? sampleVol(returns, 21) : null
  const vol63 = returns.length >= LOOKBACK ? sampleVol(returns, LOOKBACK) : null
  const ewmaVol = vol63 === null ? null : Math.sqrt(YEAR * weightedSquares / weight)
  const ratio = vol63 && vol21 !== null ? vol21 / vol63 : null
  return {
    rows, n, wins, winRate: n ? wins / n : null,
    flat: score(rows, "flat"), ewma: score(rows, "ewma"), coinBrier: n ? 0.25 : null,
    pastBrier: n ? pastLoss / n : null,
    vol21, vol63, ewmaVol, ratio,
    regime: ratio === null ? "Unavailable" : ratio >= 1.25 ? "Elevated" : ratio <= 0.8 ? "Subdued" : "Typical",
  }
}
