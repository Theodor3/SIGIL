// All annualized parameters use 252 sessions. Returns, volatilities and
// probabilities are fractions. A catalyst is a fixed log return at one close.
export type Model = "gbm" | "ou" | "merton" | "heston";
export type SimulationInput = {
  model: Model;
  spot: number;
  sessions: number;
  paths: number;
  seed: number;
  drift: number;       // annual arithmetic drift, ignored for OU
  vol: number;         // initial volatility for Heston, constant otherwise
  target: number;
  barrier: number;
  costBps: number;     // round-trip cost as basis points of entry price
  shockStep: number;
  logShock: number;
  meanLevel: number;   // OU equilibrium in price units, reversion is in log space
  kappa: number;       // annual speed of OU or Heston reversion
  longVol: number;     // square root of long-run Heston variance
  volOfVol: number;
  rho: number;
  jumpRate: number;    // expected jumps per year
  jumpMean: number;    // mean LOG jump size
  jumpVol: number;
};

type Band = { step: number; p05: number; p25: number; p50: number; p75: number; p95: number };
export type SimulationResult = {
  bands: Band[];
  samples: number[][];
  histogram: { low: number; high: number; count: number }[];
  mean: number;
  probAbove: number;
  probProfit: number;
  probTouch: number;
  meanSE: number;
  profitSE: number;
};

export function defaults(spot: number): SimulationInput {
  return {
    model: "gbm", spot, sessions: 30, paths: 10_000, seed: 42, drift: 0, vol: .3,
    target: spot * 1.05, barrier: spot * .9, costBps: 10, shockStep: 5, logShock: 0,
    meanLevel: spot, kappa: 4, longVol: .3, volOfVol: .5, rho: -.6,
    jumpRate: 3, jumpMean: -.04, jumpVol: .08,
  };
}

function validate(input: SimulationInput) {
  if (!input || !["gbm", "ou", "merton", "heston"].includes(input.model)) {
    throw new RangeError("Unknown stochastic model");
  }
  function check(name: Exclude<keyof SimulationInput, "model">, min: number, max: number, integer = false) {
    const x = input[name];
    if (!Number.isFinite(x) || x < min || x > max || (integer && !Number.isInteger(x))) {
      throw new RangeError(`Invalid simulation parameter: ${name}`);
    }
  }
  check("sessions", 1, 60, true);
  check("paths", 100, 100_000, true);
  check("seed", 0, 0xffff_ffff, true);
  check("shockStep", 1, input.sessions, true);
  check("spot", Number.MIN_VALUE, Infinity);
  check("meanLevel", Number.MIN_VALUE, Infinity);
  check("target", Number.MIN_VALUE, Infinity);
  check("barrier", Number.MIN_VALUE, input.spot);
  check("costBps", 0, 10_000);
  check("drift", -3, 3);
  check("vol", 0, 3);
  check("logShock", -1, 1);
  check("kappa", 0, 100);
  check("longVol", 0, 3);
  check("volOfVol", 0, 5);
  check("rho", -1, 1);
  check("jumpRate", 0, 100);
  check("jumpMean", -1, 1);
  check("jumpVol", 0, 1);
}

// Separate sfc32 streams keep the diffusion draws fixed when switching models,
// changing jump intensity or adding a shock with the same seed and path count.
function uniform(seed: number, stream: number) {
  let a = seed | 0, b = 0x9e3779b9, c = stream, d = 1;
  function next() {
    const t = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + t) | 0;
    return ((t >>> 0) + .5) / 4294967296;
  }
  for (let n = 0; n < 20; n++) next();
  return next;
}

function normal(seed: number, stream: number) {
  const next = uniform(seed, stream);
  let spare = 0, ready = false;
  return () => {
    if (ready) {
      ready = false;
      return spare;
    }
    let x, y, r;
    do {
      x = next() * 2 - 1;
      y = next() * 2 - 1;
      r = x * x + y * y;
    } while (r >= 1 || r === 0);
    const scale = Math.sqrt(-2 * Math.log(r) / r);
    spare = y * scale;
    ready = true;
    return x * scale;
  };
}

function band(sorted: Float64Array, step: number): Band {
  function quantile(p: number) {
    const index = p * (sorted.length - 1), i = Math.floor(index);
    return sorted[i] + (index - i) * (sorted[i + 1] - sorted[i]);
  }
  return { step, p05: quantile(.05), p25: quantile(.25), p50: quantile(.5), p75: quantile(.75), p95: quantile(.95) };
}

function histogram(sorted: Float64Array) {
  const min = sorted[0], max = sorted[sorted.length - 1];
  if (max === min) return [{ low: min, high: max, count: sorted.length }];
  const width = (max - min) / 32;
  let index = 0;
  return Array.from({ length: 32 }, (_, i) => {
    const low = min + i * width, high = i === 31 ? max : min + (i + 1) * width;
    const start = index;
    if (i === 31) index = sorted.length;
    else while (index < sorted.length && sorted[index] < high) index++;
    return { low, high, count: index - start };
  });
}

// Preserve equality at deterministic thresholds after a log/exp round trip,
// e.g. 100 * exp(log(1.1)) evaluates to 110.00000000000001.
function exceeds(price: number, threshold: number) {
  return price - threshold > 8 * Number.EPSILON * threshold;
}

export function simulate(input: SimulationInput): SimulationResult {
  validate(input);
  const { model, paths, sessions, seed, spot, vol, drift, kappa, rho, barrier, target } = input;
  const dt = 1 / 252;
  const diffusion = normal(seed, 1), independent = normal(seed, 2), jumpDraw = uniform(seed, 3);
  const variance = vol * vol;
  const volStep = vol * Math.sqrt(dt);
  const driftStep = (drift - .5 * variance) * dt;
  // Exact transition for x = log(S / spot), including the kappa -> 0 limit.
  const ouPull = -Math.expm1(-kappa * dt);
  const ouMean = Math.log(input.meanLevel) - Math.log(spot);
  const ouVol = kappa === 0 ? volStep : vol * Math.sqrt(-Math.expm1(-2 * kappa * dt) / (2 * kappa));
  const longVariance = input.longVol ** 2, otherWeight = Math.sqrt(1 - rho * rho);
  const noJump = Math.exp(-input.jumpRate * dt);
  const compensation = input.jumpRate * Math.expm1(input.jumpMean + input.jumpVol ** 2 / 2) * dt;
  const logReturns = new Float64Array(paths);
  const variances = new Float64Array(paths).fill(variance);
  const touched = new Uint8Array(paths).fill(barrier === spot ? 1 : 0);
  const prices = new Float64Array(paths).fill(spot);
  const bands = [band(prices, 0)];
  const samples = Array.from({ length: 10 }, () => [spot]);

  // Store only the current cross-section and the ten paths shown on the chart.
  for (let step = 1; step <= sessions; step++) {
    const event = input.shockStep === step ? input.logShock : 0;
    for (let i = 0; i < paths; i++) {
      const z = diffusion();
      let x = logReturns[i];
      if (model === "ou") {
        x += ouPull * (ouMean - x) + ouVol * z;
      } else if (model === "heston") {
        // Full truncation Euler. Both S and v use the pre-step positive part.
        const v = Math.max(0, variances[i]), scale = Math.sqrt(v * dt);
        x += (drift - .5 * v) * dt + scale * z;
        variances[i] += kappa * (longVariance - v) * dt
          + input.volOfVol * scale * (rho * z + otherWeight * independent());
      } else {
        x += driftStep + volStep * z;
        if (model === "merton") {
          // Poisson count by product, then one conditional normal sum of jumps.
          let count = 0, product = jumpDraw();
          while (product > noJump) {
            count++;
            product *= jumpDraw();
          }
          x -= compensation;
          if (count) x += count * input.jumpMean + input.jumpVol * Math.sqrt(count) * independent();
        }
      }
      logReturns[i] = x + event;
      const price = spot * Math.exp(logReturns[i]);
      if (!(price > 0 && Number.isFinite(price))) throw new RangeError("Price exceeded numeric range");
      if (!exceeds(price, barrier)) touched[i] = 1;
      prices[i] = price;
      if (i < samples.length) samples[i].push(price);
    }
    bands.push(band(prices.sort(), step));
  }

  const breakEven = spot * (1 + input.costBps / 10_000);
  let above = 0, profitable = 0, hits = 0, mean = 0, m2 = 0;
  for (let i = 0; i < paths; i++) {
    const price = prices[i];
    if (exceeds(price, target)) above++;
    if (exceeds(price, breakEven)) profitable++;
    hits += touched[i];
    const delta = price - mean;
    mean += delta / (i + 1);
    m2 += delta * (price - mean);
  }
  if (!Number.isFinite(m2)) throw new RangeError("Price variance exceeded numeric range");
  const probProfit = profitable / paths;
  return {
    bands, samples, histogram: histogram(prices), mean,
    probAbove: above / paths, probProfit, probTouch: hits / paths,
    meanSE: Math.sqrt(m2 / (paths - 1) / paths),
    profitSE: Math.sqrt(probProfit * (1 - probProfit) / paths),
  };
}
