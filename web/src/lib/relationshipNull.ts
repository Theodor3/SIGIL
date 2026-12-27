import { pair } from './relationshipMath.ts';
import type { LagMatch, Panel } from './relationshipMath.ts';

/**
 * Descriptive 95th percentile of the largest absolute later correlation
 * under a common circular shift of the focus. The family covers only this
 * focus and the supplied training-selected peer lags. It does not cover
 * repeated searches over focuses, split dates or settings. This is not a
 * p-value. Rotation preserves most of the time ordering but wraps one seam.
 */
export function stress(
  panel: Panel, focus: number, split: number, maxLag: number, matches: LagMatch[],
): { cutoff: number | null; shifts: number } {
  const unavailable = { cutoff: null, shifts: 0 };
  const source = panel.returns[focus];
  const length = panel.dates.length - split;
  const available = length - 2 * maxLag - 1;
  if (!source || !Number.isInteger(split) || split < 0 || !Number.isInteger(maxLag)
    || maxLag < 1 || available < 39) return unavailable;

  // A null training r denotes an unselected peer. Once selected, a peer
  // must be measurable in the original sample and every rotation.
  const family = matches.filter(m => m.train.r !== null);
  if (!family.length || family.some(m => m.peer === focus || !Number.isInteger(m.lag)
    || !m.lag || Math.abs(m.lag) > maxLag || !Number.isFinite(m.train.r)
    || !Number.isFinite(m.test.r))) return unavailable;

  // Reuse one scratch row. All peers keep their actual dates and mutual
  // dependence, and pair() bounds both legs to the later segment.
  const shifted = source.slice();
  const view = { ...panel, returns: panel.returns.slice() };
  view.returns[focus] = shifted;
  const shifts = Math.min(199, available);
  const peaks: number[] = [];
  for (let i = 0; i < shifts; i++) {
    // Include both endpoints. The step is >= 1, so offsets are distinct.
    const offset = maxLag + 1 + Math.round(i * (available - 1) / (shifts - 1));
    for (let t = 0; t < length; t++) {
      shifted[split + t] = source[split + (t + offset) % length];
    }
    let peak = 0;
    for (const { peer, lag } of family) {
      const { r } = pair(view, focus, peer, lag, split);
      if (r === null || !Number.isFinite(r)) return unavailable;
      peak = Math.max(peak, Math.abs(r));
    }
    peaks.push(peak);
  }
  peaks.sort((a, b) => a - b);
  return { cutoff: peaks[Math.ceil(0.95 * shifts) - 1], shifts };
}
