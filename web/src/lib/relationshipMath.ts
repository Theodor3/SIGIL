/** Aligned, finite daily returns in percentage points, indexed [symbol][session]. */
export type Panel = { dates: string[]; symbols: string[]; returns: number[][] };
export type Stats = { r: number | null; cov: number | null; n: number };
export type LagMatch = { peer: number; lag: number; train: Stats; test: Stats };

function missing(n = 0): Stats {
  return { r: null, cov: null, n };
}

/**
 * At +k compare A[t] with B[t+k]. Both dates must lie inside [start, end).
 * Covariance is the sample estimate in squared percentage points.
 */
export function pair(
  panel: Panel, a: number, b: number, lag: number, start = 0, end = panel.dates.length,
): Stats {
  const x = panel.returns[a], y = panel.returns[b];
  if (!x || !y || !Number.isInteger(lag) || !Number.isInteger(start) || !Number.isInteger(end)
    || start < 0 || end > panel.dates.length) return missing();
  const n = Math.max(0, end - start - Math.abs(lag));
  if (n < 2) return missing(n);
  const ia = start + Math.max(0, -lag), ib = start + Math.max(0, lag);

  // Center around the first pair before summing. A constant decimal series
  // then has exactly zero variance, even if its ordinary mean would round.
  const x0 = x[ia], y0 = y[ib];
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[ia + i] - x0;
    my += y[ib + i] - y0;
  }
  mx /= n;
  my /= n;
  let xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[ia + i] - x0 - mx, dy = y[ib + i] - y0 - my;
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  if (!Number.isFinite(xy)) return missing();
  const r = xx > 0 && yy > 0 ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : null;
  return { r, cov: xy / (n - 1), n };
}

/** Select one nonzero lag per peer in training only. Preserve panel order. */
export function scan(panel: Panel, focus: number, maxLag: number, split: number): LagMatch[] {
  const matches: LagMatch[] = [];
  if (!Number.isInteger(maxLag) || maxLag < 1 || !Number.isInteger(split)
    || split < 0 || split > panel.dates.length || !panel.returns[focus]) return matches;
  for (let peer = 0; peer < panel.symbols.length; peer++) {
    if (peer === focus) continue;
    let lag = 1;
    let train = pair(panel, focus, peer, lag, 0, split);
    // Resolve numerical ties by shortest delay, then positive direction.
    for (let k = 1; k <= Math.min(maxLag, split - 2); k++) {
      for (const candidate of [k, -k]) {
        if (candidate === 1) continue;
        const stats = pair(panel, focus, peer, candidate, 0, split);
        if (stats.r !== null && (train.r === null || Math.abs(stats.r) > Math.abs(train.r) + 1e-12)) {
          lag = candidate;
          train = stats;
        }
      }
    }
    // A null training correlation means no lag was estimable. Never turn
    // the placeholder +1 into a reported holdout result.
    const test = train.r === null ? missing() : pair(panel, focus, peer, lag, split);
    matches.push({ peer, lag, train, test });
  }
  return matches;
}

/** Same-session matrix over up to window observations before exclusive end. */
export function matrix(panel: Panel, window: number, end = panel.dates.length): Stats[][] {
  const start = Math.max(0, end - window);
  const rows: Stats[][] = panel.symbols.map(() => []);
  for (let a = 0; a < rows.length; a++) {
    for (let b = 0; b <= a; b++) {
      rows[a][b] = rows[b][a] = pair(panel, a, b, 0, start, end);
    }
  }
  return rows;
}

/** One point per complete trailing window, labeled by its last session. */
export function rolling(
  panel: Panel, a: number, b: number, window: number, lag = 0,
): Array<Stats & { date: string }> {
  const points: Array<Stats & { date: string }> = [];
  if (!Number.isInteger(window) || window < 1) return points;
  for (let end = window; end <= panel.dates.length; end++) {
    points.push({ date: panel.dates[end - 1], ...pair(panel, a, b, lag, end - window, end) });
  }
  return points;
}
