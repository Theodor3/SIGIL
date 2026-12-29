import type { BlendPoint } from "./blend.ts";

type Round = Pick<BlendPoint, "date" | "exit" | "sd" | "learned" | "lastLearned" | "blendRound" | "basketRound">;
const cutoff = "2024-01-01";
// Presentation guard only. Ten observations do not establish significance.
export const minimumGroup = 10;

function summarize(rows: readonly Round[]) {
  const n = rows.length;
  // Both legs already include the chosen costs on a fixed 25% account stake.
  // Percentage points × 100 = bp. Equal weight per completed round.
  const gapBp = n ? 100 * rows.reduce((s, p) => s + (p.blendRound - p.basketRound), 0) / n : null;
  const moveBp = n ? 100 * rows.reduce((s, p) => s + Math.abs(p.blendRound), 0) / n : null;
  return { n, gapBp, moveBp, small: n > 0 && n < minimumGroup };
}

function group(rows: readonly Round[]) {
  // Use precisely the sizing rule's prior *sample* SD, before the upcoming
  // round enters the history. Its own return cannot determine its group.
  return {
    low: summarize(rows.filter(p => p.sd! <= 1)),
    high: summarize(rows.filter(p => p.sd! > 1)),
  };
}

export function regimeStudy(points: readonly Round[]) {
  const eligible: Round[] = [];
  let warmup = 0, unavailable = 0;
  for (const point of points) {
    const { learned, lastLearned, date, sd, blendRound, basketRound } = point;
    if (learned < 12) { warmup++; continue; }
    if (learned !== 12 || !lastLearned || lastLearned >= date || sd === null || sd < 0 ||
        ![sd, blendRound, basketRound].every(Number.isFinite)) {
      unavailable++;
      continue;
    }
    eligible.push(point);
  }
  // Use completed exits for the earlier era. Boundary-crossing trades are
  // still valid in the overall chart, but belong to neither stability cell.
  const earlier = eligible.filter(p => p.exit < cutoff);
  const later = eligible.filter(p => p.date >= cutoff);
  return {
    ...group(eligible), warmup, unavailable,
    earlier: group(earlier), later: group(later), spanning: eligible.length - earlier.length - later.length,
    bothEras: points.some(p => p.date < cutoff) && points.some(p => p.date >= cutoff),
  };
}
