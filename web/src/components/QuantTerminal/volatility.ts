// Close-to-close variance proxies only. Returns and annualized volatilities
// are decimal fractions. Outcomes are adjacent five-return windows.
const YEAR = 252, HORIZON = 5, DECAY = .94, RIDGE = .10, FLOOR = 1e-12;
const methods = ["rolling", "ewma", "har"] as const;
type Method = typeof methods[number];
type VolScore = { qlike: number; forecastVol: number; firstForecastVol: number };
export type VolBucket = {
  n: number;
  absMove: number | null;
  signedMove: number | null;
  upRate: number | null;
  spyMove: number | null;
  spyAbsMove: number | null;
  excess: number | null;
  beatSpy: number | null;
};
export type EquityVolatility = {
  start: string;
  end: string;
  trainEnd: string;
  split: string;
  testEnd: string;
  trainN: number;
  testN: number;
  vol21: number;
  vol63: number;
  threshold: number;
  correlation: number | null;
  beta: number | null;
  scores: Record<Method, VolScore>;
  high: VolBucket;
  low: VolBucket;
};

type Window = { x: number[]; y: number; origin: number };
const annual = (variance: number) => Math.sqrt(YEAR * variance);
const mean = (xs: readonly number[]) => xs.reduce((a,b) => a+b, 0) / xs.length;

// HAR-style regression on trailing 1, 5 and 21 return mean squares.
// Minimize training MSE + .10 * sum(slope²) after scaling each feature by
// its training RMS. An unpenalized intercept and all slopes are constrained
// nonnegative, so no negative variance has to be clipped after fitting.
function fitHar(train: Window[]) {
  const scale = [0,1,2].map(j => Math.sqrt(mean(train.map(r => r.x[j] ** 2))) || 1);
  const features = (x: number[]) => [1, ...x.map((v,j) => v / scale[j])];
  const gram = Array.from({length:4}, (_,i) => [0,1,2,3].map(j => i === j && i ? RIDGE : 0));
  const rhs = [0,0,0,0], b = [0,0,0,0];
  for (const {x, y} of train) {
    const z = features(x);
    for (let j = 0; j < 4; j++) {
      rhs[j] += y * z[j] / train.length;
      for (let k = 0; k < 4; k++) gram[j][k] += z[j] * z[k] / train.length;
    }
  }
  // Projected coordinate descent in the four-dimensional normal equations.
  const tolerance = Math.max(rhs[0], FLOOR) * 1e-11;
  for (let pass = 0; pass < 2000; pass++) {
    let change = 0;
    for (let j = 0; j < 4; j++) {
      let residual = rhs[j];
      for (let k = 0; k < 4; k++) if (k !== j) residual -= gram[j][k] * b[k];
      const value = Math.max(0, residual / gram[j][j]);
      change = Math.max(change, Math.abs(value - b[j]));
      b[j] = value;
    }
    if (change <= tolerance)
      return (x:number[]) => features(x).reduce((sum,v,j) => sum + v*b[j], 0);
  }
  throw new Error("HAR variance fit did not converge.");
}

function bucket(windows: Window[], stock: readonly number[], spy: readonly number[]): VolBucket {
  const n = windows.length;
  const asset = windows.map(({origin:i}) => stock[i+HORIZON] / stock[i] - 1);
  const benchmark = windows.map(({origin:i}) => spy[i+HORIZON] / spy[i] - 1);
  if (n && ![mean(asset), mean(benchmark)].every(Number.isFinite))
    throw new RangeError("Check the five-session price scale.");
  return {
    n,
    absMove: n ? mean(asset.map(Math.abs)) : null,
    signedMove: n ? mean(asset) : null,
    upRate: n ? asset.filter(v => v > 0).length/n : null,
    spyMove: n ? mean(benchmark) : null,
    spyAbsMove: n ? mean(benchmark.map(Math.abs)) : null,
    excess: n ? mean(asset.map((v,i) => v - benchmark[i])) : null,
    beatSpy: n ? asset.filter((v,i) => v > benchmark[i]).length/n : null,
  };
}

function qlike(realized: number, forecast: number) {
  // The common floor makes zero-movement windows finite for all contenders.
  const ratio = Math.max(realized,FLOOR) / Math.max(forecast,FLOOR);
  return Math.max(0, ratio - 1 - Math.log(ratio));
}

export function equityVolatility(
  dates: readonly string[], closes: readonly number[], spy: readonly number[],
): EquityVolatility {
  const n = dates.length;
  if (n !== closes.length || n !== spy.length || n < 64)
    throw new RangeError("Supply at least 64 aligned dates, stock and SPY closes.");
  const squares = [0], ewma = [0];
  let weighted = 0, weight = 0;
  let avgX = 0, avgY = 0, xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < n; i++) {
    const date = dates[i];
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10) !== date || (i && date <= dates[i-1]))
      throw new RangeError("Use valid YYYY-MM-DD dates in strictly increasing order.");
    if (![closes[i],spy[i]].every(p => Number.isFinite(p) && p > 0))
      throw new RangeError("Both close series must be positive and finite.");
    if (!i) continue;
    const ratio = closes[i]/closes[i-1];
    const r2 = Math.log(ratio) ** 2;
    squares.push(r2);
    weighted = DECAY*weighted + r2;
    weight = DECAY*weight + 1;
    ewma.push(weighted/weight);
    // Descriptive correlation and beta over the full archive only. Neither
    // enters the forecasts, training threshold or group assignments.
    const x = ratio - 1, y = spy[i]/spy[i-1] - 1;
    const dx = x - avgX, dy = y - avgY;
    avgX += dx/i;
    avgY += dy/i;
    xx += dx * (x - avgX);
    yy += dy * (y - avgY);
    xy += dx * (y - avgY);
  }
  if (![weighted, xx, yy, xy].every(Number.isFinite)) throw new RangeError("Check the price scale.");

  const trailing = (i:number, length:number) => mean(squares.slice(i-length+1,i+1));
  const inputs = (i:number) => [squares[i],trailing(i,5),trailing(i,21)];
  function windows(start: number, stop: number) {
    const rows: Window[] = [];
    for (let i = start; i + HORIZON < stop; i += HORIZON) {
      rows.push({origin:i, x:inputs(i), y:trailing(i+HORIZON,HORIZON)});
    }
    return rows;
  }
  // A training label must have matured strictly before the first test origin.
  // Freeze the regression and threshold, updating only past-return inputs.
  const split = Math.floor(7*n/10);
  const train = windows(21,split), test = windows(split,n);
  const har = fitHar(train);
  const vol = train.map(w => annual(w.x[2])).sort((a,b) => a-b);
  const threshold = (vol[Math.floor((vol.length-1)/2)] + vol[Math.floor(vol.length/2)]) / 2;
  const high = (w:Window) => annual(w.x[2]) > threshold;
  const predict = (x:number[], i:number) => ({rolling:x[2], ewma:ewma[i], har:har(x)});
  const forecasts = test.map(w => predict(w.x,w.origin));
  const latest = predict(inputs(n-1),n-1);
  const scores = {} as Record<Method, VolScore>;
  for (const key of methods) {
    scores[key] = {
      qlike: mean(test.map((w,j) => qlike(w.y,forecasts[j][key]))),
      forecastVol: annual(latest[key]),
      firstForecastVol: annual(forecasts[0][key]),
    };
  }
  return {
    start:dates[0], end:dates[n-1], trainEnd:dates[train[train.length-1].origin+HORIZON],
    split:dates[split], testEnd:dates[test[test.length-1].origin+HORIZON],
    trainN:train.length, testN:test.length, vol21:annual(latest.rolling),
    vol63:annual(trailing(n-1,63)), threshold, scores,
    correlation: xx && yy ? Math.max(-1, Math.min(1,xy/Math.sqrt(xx)/Math.sqrt(yy))) : null,
    beta: yy ? xy/yy : null,
    high:bucket(test.filter(high),closes,spy), low:bucket(test.filter(w => !high(w)),closes,spy),
  };
}
