import { challengeForecast, scoreChallenge, type ChallengeResult } from "./challenge.ts";
import type { Instrument } from "./scenario.ts";
import type { Model } from "./simulation.ts";

export const seedCount = 32;
export type SeedRequest = {
  kind: "seedStress";
  model: Model;
  sessions: number;
  sample: Pick<Instrument, "dates" | "closes">;
  result: ChallengeResult;
};
export type SeedSummary = {
  model: Model;
  meanBps: number;
  sdBps: number;
  wins: number;
  gapsBps: number[];
};

/** The first seed reproduces the displayed loss. Each subsequent run adds
 * the same well-spaced unsigned increment to every origin's date seed.
 * No retraining, block resampling or replacement of skipped observations. */
export function seedStress(
  { model, sessions, result, sample }: SeedRequest,
  progress?: (completed: number) => void,
): SeedSummary {
  const { scores, rows } = result;
  if (!scores || !rows.length) throw new RangeError("No scored forecast windows.");
  if (!["gbm", "ou", "merton", "heston"].includes(model))
    throw new RangeError("Choose a stochastic forecast.");
  if (rows.some(({startIndex: i, date, endDate, actual}) => {
    const spot = sample.closes[i], end = i + sessions;
    return sample.dates[i] !== date || sample.dates[end] !== endDate ||
      (sample.closes[end] - spot) / spot !== actual;
  })) throw new RangeError("Test history or horizon changed. Reopen the forecast comparison.");

  const gapsBps: number[] = [];
  const baseline = scores.historical.pinballBps;
  let meanBps = 0, m2 = 0, wins = 0;
  for (let run = 0; run < seedCount; run++) {
    const offset = Math.imul(run, 0x9e3779b9);
    const forecasts = rows.map(row => {
      const seed = (row.seed + offset) >>> 0;
      const prediction = challengeForecast(
        model, sample.closes[row.startIndex], sessions, seed, row.vol, row.meanLevel,
      );
      return { ...row, seed, predictions: { ...row.predictions, [model]: prediction } };
    });
    const loss = scoreChallenge(forecasts, model).pinballBps;
    if (!run && loss !== scores[model].pinballBps)
      throw new Error("Could not reproduce the original forecast loss.");
    const gap = loss - baseline;
    gapsBps.push(gap);
    if (gap < 0) wins++;
    const delta = gap - meanBps;
    meanBps += delta / (run + 1);
    m2 += delta * (gap - meanBps);
    progress?.(run + 1);
  }
  return { model, meanBps, sdBps: Math.sqrt(m2 / (seedCount - 1)), wins, gapsBps };
}
