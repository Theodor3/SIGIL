import type { BlendPoint, BlendSource } from "./blend.ts";

// Account returns are percentages. Use the same initial wealth and operation
// order as blendStudy, so zero rotation reproduces its published curve exactly.
const result = (wealth: number) => (wealth / 10_000 - 1) * 100;
const tolerance = 1e-9; // percentage points

function quantile(sorted: number[], p: number) {
  if (!sorted.length) return null;
  const k = p * (sorted.length - 1), i = Math.floor(k);
  return sorted[i] + (k - i) * (sorted[Math.ceil(k)] - sorted[i]);
}

/** Retrospective timing diagnostic. Rotate the realized size sequence as a
 * block, including warm-up. Shifts reuse outcomes and are not independent
 * forecasts, a trading rule or a randomization test with a causal p-value. */
export function timingStudy(points: readonly BlendPoint[]) {
  const n = points.length;
  if (!n || points.some(p => !Number.isFinite(p.blendRound) || !Number.isFinite(p.scale) || p.scale <= 0 || p.scale > 1)) {
    throw new RangeError("Expected full-stake returns and positive size multipliers up to one.");
  }
  function rotate(offset: number) {
    let wealth = 10_000;
    for (let i = 0; i < n; i++) {
      wealth *= 1 + points[i].blendRound * points[(i + offset) % n].scale / 100;
    }
    return result(wealth);
  }
  const actual = rotate(0);
  const constant = points.every(p => p.scale === points[0].scale);
  const values: number[] = [];
  let below = 0, above = 0, tied = 0;
  for (let offset = 1; offset < n; offset++) {
    const value = constant ? actual : rotate(offset);
    values.push(value);
    if (Math.abs(value - actual) <= tolerance) tied++;
    else if (value < actual) below++;
    else above++;
  }
  values.sort((a, b) => a - b);
  const median = quantile(values, 0.5);
  return {
    rotations: values.length, constant, actual, below, tied, above, values,
    min: quantile(values, 0), p10: quantile(values, 0.1), median,
    p90: quantile(values, 0.9), max: quantile(values, 1),
    vsMedian: constant || median === null ? null : actual - median,
  };
}

/** Chain four hypothetical portfolios separately. Adjacent differences in
 * terminal wealth telescope to the full gap, including all compounding.
 * The allocation of interactions depends on this fixed comparison order. */
export function attribution(source: BlendSource, selected: readonly number[], cost: number, points: readonly BlendPoint[]) {
  const books = source.tests.find(t => t.bps === cost)?.books;
  if (!books || !points.length || !selected.length || new Set(selected).size !== selected.length ||
      selected.some(j => !Number.isInteger(j) || j < 0 || j >= 5)) {
    throw new RangeError("Choose valid rules, a cost tape and completed decisions.");
  }
  const dates = new Map(source.rows.map((row, i) => [row.date, i]));
  let basketWealth = 10_000, uniqueWealth = 10_000, blendWealth = 10_000, scaledWealth = 10_000;
  let effective = 0, distinct = 0, duplicateRounds = 0, prior = -1;
  for (const point of points) {
    const i = dates.get(point.date);
    if (i === undefined || i <= prior || point.picks.length !== selected.length) {
      throw new Error("Decision dates or rule choices do not match the source.");
    }
    prior = i;
    // Identical tickers have identical net returns in the official account
    // tapes. Use these values directly instead of rounded raw asset prices.
    const holdings = new Map<number, { count: number; net: number }>();
    let sum = 0;
    for (const [j, rule] of selected.entries()) {
      const asset = source.rows[i].picks[rule], net = books[rule].tape[i]?.[0];
      const held = holdings.get(asset);
      if (point.picks[j] !== asset || !Number.isFinite(net) || (held && held.net !== net)) {
        throw new Error("Missing or inconsistent selected ticker return.");
      }
      holdings.set(asset, { count: (held?.count ?? 0) + 1, net });
      sum += net;
    }
    if (sum / selected.length !== point.blendRound || books[5].tape[i]?.[0] !== point.basketRound ||
        !Number.isFinite(point.basketRound) || point.scale * point.blendRound !== point.scaledRound) {
      throw new Error("Replay and attribution must use the same net return tapes.");
    }
    const names = [...holdings.values()];
    const uniqueRound = names.reduce((acc, h) => acc + h.net, 0) / names.length;
    basketWealth *= 1 + point.basketRound / 100;
    uniqueWealth *= 1 + uniqueRound / 100;
    blendWealth *= 1 + point.blendRound / 100;
    scaledWealth *= 1 + point.scaledRound / 100;
    if (names.length < selected.length) duplicateRounds++;
    distinct += names.length;
    // Inverse HHI of the invested sleeve, excluding cash. Scaling that
    // sleeve leaves relative ticker weights unchanged.
    effective += selected.length ** 2 / names.reduce((acc, h) => acc + h.count ** 2, 0);
  }
  const basket = result(basketWealth), unique = result(uniqueWealth);
  const blend = result(blendWealth), scaled = result(scaledWealth);
  return {
    basket, unique, blend, scaled, selection: unique - basket, duplication: blend - unique,
    sizing: scaled - blend, total: scaled - basket, effectiveNames: effective / points.length,
    uniqueNames: distinct / points.length, duplicateRounds,
  };
}
