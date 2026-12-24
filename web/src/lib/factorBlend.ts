import { compareFactors, correlation, minMonths, monthlyReturns } from './factorComparison.ts';
import type { EquityPoint, FactorPanel, Mode } from './factorComparison.ts';

export const coreBasket = ['Mom12m', 'BM', 'OperProf'];
export const laterStart = '2023-01-01';
export const minGroup = 5;

type Observation = {
  date: string;
  parts: number[];
  basket: number;
  target: number;
  outcomeDate: string | null;
  outcome: number | null;
};

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

function describe(rows: Observation[], ids: string[]) {
  const paired = rows.filter(row => row.outcome !== null);
  const positive = paired.filter(row => row.basket > 0);
  const other = paired.filter(row => row.basket <= 0);
  function group(sample: Observation[]) {
    return { n: sample.length, value: mean(sample.map(row => row.outcome!)) };
  }
  const baseline = group(paired);
  const up = group(positive);
  const rest = group(other);
  const contrast = baseline.n >= minMonths && up.n >= minGroup && rest.n >= minGroup
    ? up.value! - baseline.value! : null;

  // Every row of the chart has exactly the same months, even for the single factors.
  const scores = ['Basket', ...ids].map((id, i) => {
    const points = rows.map(row => ({
      date: row.date, value: row.target, reference: i === 0 ? row.basket : row.parts[i - 1],
    }));
    const constant = points.every(p => p.reference === points[0].reference) ||
      points.every(p => p.value === points[0].value);
    return { id, r: constant ? null : correlation(points) };
  });
  return { scores, baseline, up, rest, contrast, n: rows.length };
}

/** Research diagnostic. No returns are fitted or used to choose or sign weights. */
export function factorBlend(
  panel: FactorPanel, version: string, equity: readonly EquityPoint[], mode: Mode, ids: string[],
) {
  if (ids.length < 2 || ids.length > 4 || new Set(ids).size !== ids.length) {
    throw Error('Choose two to four distinct factors.');
  }
  const factors = ids.map(id => {
    const found = panel.factors.filter(f => f.id === id);
    if (found.length !== 1) throw Error('Missing or ambiguous factor.');
    return found[0];
  });
  // Reuse the single-factor validation and exact close-date join. Restore user
  // order since compareFactors returns rows in descending absolute correlation.
  const { matches, eligible } = compareFactors({ ...panel, factors }, version, equity, mode);
  const series = ids.map(id => new Map(matches.find(m => m.factor.id === id)!.points
    .map(p => [p.date, p.reference])));
  const returns = new Map(monthlyReturns(equity).map(m => [m.date, m[mode]]));
  const observations: Observation[] = [];
  for (const [index, date] of panel.dates.entries()) {
    const target = returns.get(date);
    if (target === undefined || !series.every(s => s.has(date))) continue;
    const parts = series.map(s => s.get(date)!);
    // The published panel is rounded to 9 decimals. Sum signed integer units
    // before comparing with zero so 0.1 + 0.2 - 0.3 cannot trigger a signal.
    const total = parts.reduce((sum, v) => sum + Math.round(v * 1e9), 0);
    if (!Number.isSafeInteger(total) || !Number.isFinite(target)) throw Error('Invalid return.');
    const basket = total / (1e9 * parts.length);
    // Advance on the complete archive calendar, never on a compressed sample.
    // Missing future factor data must not censor an available ETF outcome.
    const future = panel.dates[index + 2];
    const outcome = future && (date < laterStart) === (future < laterStart)
      ? returns.get(future) ?? null : null;
    observations.push({
      date, parts, basket, target, outcomeDate: outcome === null ? null : future, outcome,
    });
  }
  return {
    observations, eligible,
    early: describe(observations.filter(row => row.date < laterStart), ids),
    later: describe(observations.filter(row => row.date >= laterStart), ids),
  };
}

export type BlendReport = ReturnType<typeof factorBlend>;
