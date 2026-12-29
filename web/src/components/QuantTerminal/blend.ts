// Markets/books.json supplies account returns in percentage points, after
// charging the chosen round-trip costs and applying the 25% stake once.
type Decision = { date: string; entry: string; exit: string; picks: readonly number[] };
type Book = { tape: readonly (readonly number[])[] };
export type BlendSource = {
  rows: readonly Decision[];
  tests: readonly { bps: number; books: readonly Book[] }[];
};
export type BlendSummary = { result: number; draw: number; equity: number; exposure: number };
export type BlendPoint = {
  date: string;
  entry: string;
  exit: string;
  picks: number[];
  holdings: { asset: number; count: number; exposure: number }[];
  learned: number;
  lastLearned: string | null;
  sd: number | null;
  scale: number;
  exposure: number;
  blendRound: number;
  basketRound: number;
  scaledRound: number;
  blend: number;
  basket: number;
  scaled: number;
};

const STAKE = 25, WINDOW = 12, TARGET_SD = 1, BASKET = 5;
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function size(rows: readonly Decision[], history: number[], i: number) {
  // A new signal can precede the prior exit, even on a non-overlapping book.
  let stop = i;
  while (stop && rows[stop - 1].exit >= rows[i].date) stop--;
  const sample = history.slice(Math.max(0, stop - WINDOW), stop);
  const learned = sample.length;
  const lastLearned = stop ? rows[stop - 1].exit : null;
  if (learned < WINDOW) return { learned, lastLearned, sd: null, scale: 1 };
  const center = mean(sample);
  const sd = Math.sqrt(sample.reduce((s, x) => s + (x - center) ** 2, 0) / (WINDOW - 1));
  return { learned, lastLearned, sd, scale: sd > TARGET_SD ? TARGET_SD / sd : 1 };
}

function account() {
  const initial = 10_000;
  let equity = initial, peak = initial, draw = 0;
  const result = () => (equity / initial - 1) * 100;
  return {
    apply(round: number) {
      equity *= 1 + round / 100;
      peak = Math.max(peak, equity);
      draw = Math.min(draw, (equity / peak - 1) * 100);
      return result();
    },
    summary(exposure = STAKE): BlendSummary {
      return { result: result(), equity, draw, exposure };
    },
  };
}

/** Replay the selected rule sleeves. Period 0 is all decisions, 1 before
 * 2024, 2 from 2024. Returns, drawdowns and stakes use percent, scale is 0–1. */
export function blendStudy(source: BlendSource, selected: readonly number[], cost = 10, period = 0) {
  if (!selected.length || new Set(selected).size !== selected.length ||
      selected.some(j => !Number.isInteger(j) || j < 0 || j >= BASKET)) {
    throw new RangeError("Choose distinct strategy indices from 0 through 4.");
  }
  if (![0, 1, 2].includes(period)) throw new RangeError("Unknown decision period.");
  const { rows } = source;
  const books = source.tests.find(t => t.bps === cost)?.books;
  if (!books || ![0, 10, 25].includes(cost)) throw new RangeError("Unavailable cost per side.");
  if ([...selected, BASKET].some(j => books[j]?.tape.length !== rows.length)) {
    throw new Error("The account tapes do not match the decision dates.");
  }
  const base = account(), equal = account(), variable = account(), variableEqual = account();
  const history: number[] = [], points: BlendPoint[] = [];
  for (const [i, row] of rows.entries()) {
    const { date, entry, exit } = row;
    if (entry <= date || exit <= entry || (i && (date <= rows[i - 1].date || entry < rows[i - 1].exit))) {
      throw new Error("Expected chronological decisions and non-overlapping holdings.");
    }
    const sizing = size(rows, history, i);
    const returns = selected.map(j => books[j].tape[i]?.[0]);
    const basketRound = books[BASKET].tape[i]?.[0];
    if (!returns.every(Number.isFinite) || !Number.isFinite(basketRound)) throw new Error("Missing net account return.");
    const blendRound = mean(returns);
    // Always learn from full-stake account returns, even outside the view.
    history.push(blendRound);
    if (period && (date < "2024-01-01") !== (period === 1)) continue;

    const exposure = STAKE * sizing.scale;
    const picks = selected.map(j => row.picks[j]);
    const counts = new Map<number, number>();
    for (const asset of picks) {
      if (!Number.isInteger(asset) || asset < 0 || asset >= 8) throw new Error("Unknown instrument.");
      counts.set(asset, (counts.get(asset) ?? 0) + 1);
    }
    const holdings = Array.from(counts, ([asset, count]) => ({ asset, count, exposure: exposure * count / picks.length }));
    const scaledRound = sizing.scale * blendRound;
    variableEqual.apply(sizing.scale * basketRound);
    points.push({
      date, entry, exit, picks, holdings, ...sizing, exposure, blendRound, basketRound, scaledRound,
      blend: base.apply(blendRound), basket: equal.apply(basketRound), scaled: variable.apply(scaledRound),
    });
  }
  if (!points.length) throw new RangeError("No completed decisions in this period.");

  // Ex post diagnostic only. The sample mean is never used to make a decision.
  const averageScale = mean(points.map(p => p.scale));
  const meanExposure = STAKE * averageScale;
  const fixed = account();
  for (const p of points) fixed.apply(p.blendRound * averageScale);
  const matched = fixed.summary(meanExposure), scaled = variable.summary(meanExposure), blend = base.summary();
  return {
    points, blend, basket: equal.summary(), scaled, scaledBasket: variableEqual.summary(meanExposure), matched,
    vsBlend: scaled.result - blend.result, vsMatched: scaled.result - matched.result,
  };
}
