import { contenders, type ChallengeResult, type ChallengeRow, type Contender } from "./challenge.ts";

export type Competitor = Exclude<Contender, "historical">;
export const competitors = contenders.filter((key): key is Competitor => key !== "historical");
const settings = {
  reference: "historical", method: "paired circular block bootstrap, max absolute centered mean",
  blockLength: 3, minimum: 24, draws: 4_000, familyLevel: .95, seed: 20261229,
} as const;

type Gap = {
  meanBps: number | null;
  lowerBps: number | null;
  upperBps: number | null;
  pairedBps: number[];
};
type Status = "ok" | "short" | "skipped" | "gapped" | "degenerate";
export type GapResult = typeof settings & {
  n: number;
  status: Status;
  radiusBps: number | null;
  gaps: Record<Competitor, Gap>;
};

// Same three equally weighted check losses as challenge.ts, per origin in bp.
function loss(row: ChallengeRow, key: Contender) {
  const { p05, p50, p95 } = row.predictions[key];
  const e = row.actual;
  if (![e, p05, p50, p95].every(Number.isFinite) || p05 > p50 || p50 > p95)
    throw new RangeError("Expected a finite outcome and ordered forecast quantiles.");
  const check = (d: number, q: number) => d >= 0 ? q * d : (q - 1) * d;
  const value = (check(e - p05, .05) + check(e - p50, .5) + check(e - p95, .95)) * 10_000 / 3;
  if (!Number.isFinite(value)) throw new RangeError("Forecast loss exceeded numeric range.");
  return value;
}

// Each block starts uniformly on the circle. Its indices apply to ALL five
// comparisons. Truncate the last block at n, without dropping real windows.
function bootstrap(centered: number[][], n: number) {
  const { draws, blockLength, familyLevel } = settings;
  const maxima = new Float64Array(draws);
  const sums = new Float64Array(centered.length);
  let state: number = settings.seed;
  for (let b = 0; b < draws; b++) {
    sums.fill(0);
    for (let i = 0; i < n; i += blockLength) {
      // Deterministic xorshift32 for repeatable resampling.
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const start = Math.floor((state >>> 0) / 4294967296 * n);
      for (let j = 0; j < blockLength && i + j < n; j++) {
        const at = (start + j) % n;
        for (let k = 0; k < centered.length; k++) sums[k] += centered[k][at];
      }
    }
    for (const sum of sums) maxima[b] = Math.max(maxima[b], Math.abs(sum) / n);
  }
  // Nearest-rank empirical quantile of the maximum absolute discrepancy.
  return maxima.sort()[Math.ceil(familyLevel * draws) - 1];
}

/** Negative = lower loss than history. Never resample across omitted windows.
 * The five comparisons are one family for this instrument and horizon only. */
export function forecastGap(result: ChallengeResult): GapResult {
  const { rows } = result, n = rows.length;
  const baseline = rows.map(row => loss(row, "historical"));
  const gaps = {} as Record<Competitor, Gap>;
  const centered = competitors.map(key => {
    const pairedBps = rows.map((row, i) => loss(row, key) - baseline[i]);
    const mean = n ? pairedBps.reduce((sum, x) => sum + x / n, 0) : 0;
    gaps[key] = { pairedBps, meanBps: n ? mean : null, lowerBps: null, upperBps: null };
    return pairedBps.map(x => x - mean);
  });
  const summary = { ...settings, n, gaps, radiusBps: null };
  if (result.skipped) return { ...summary, status: "skipped" };
  if (n < settings.minimum) return { ...summary, status: "short" };
  const stride = rows[1].startIndex - rows[0].startIndex;
  if (!Number.isInteger(stride) || stride <= 0 || rows.some((row, i) => i &&
    (row.date !== rows[i - 1].endDate || row.startIndex - rows[i - 1].startIndex !== stride))) {
    return { ...summary, status: "gapped" };
  }
  const radiusBps = bootstrap(centered, n);
  if (!Number.isFinite(radiusBps)) throw new RangeError("Resampled gap exceeded numeric range.");
  // Flat or exactly periodic blocks can have no variation apart from roundoff.
  const scale = Math.max(1, ...competitors.map(k => Math.abs(gaps[k].meanBps!)));
  if (radiusBps <= Number.EPSILON * 128 * scale) return { ...summary, status: "degenerate" };
  for (const key of competitors) {
    const gap = gaps[key];
    gap.lowerBps = gap.meanBps! - radiusBps;
    gap.upperBps = gap.meanBps! + radiusBps;
  }
  return { ...summary, status: "ok", radiusBps };
}
