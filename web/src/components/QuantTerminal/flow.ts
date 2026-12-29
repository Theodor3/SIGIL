import type { BookEvent } from "./book.ts";

type Move = { x: number; y: 0 | 1 };
export type FlowModel = { center: number; intercept: number; slope: number; base: number };
const logistic = (z: number) => 1 / (1 + Math.exp(-z));
export const upProbability = (model: FlowModel, x: number) =>
  logistic(model.intercept + model.slope * (x - model.center));

function imbalance(event: BookEvent) {
  const bid = event.bids[0].size, ask = event.asks[0].size;
  return (bid - ask) / (bid + ask);
}

// Twice the midpoint in integer units at the CSV reader's maximum precision.
const ticks = (event: BookEvent) =>
  Math.round(event.bids[0].price * 1e8) + Math.round(event.asks[0].price * 1e8);

function fit(train: Move[]): FlowModel | null {
  const n = train.length, ups = train.reduce((sum, r) => sum + r.y, 0);
  if (!ups || ups === n || train.every(r => r.x === train[0].x)) return null;
  const base = (ups + 1) / (n + 2);
  const center = train.reduce((sum, r) => sum + r.x, 0) / n;
  let intercept = Math.log(base / (1 - base)), slope = 0;

  // Newton steps on summed logistic loss + slope²/2. One pseudo-up and
  // one pseudo-down at mean training pressure give the same smoothing as
  // the base rate when the slope is zero. No held-out tuning.
  for (let i = 0; i < 40; i++) {
    const p0 = logistic(intercept);
    let g0 = 2 * p0 - 1, g1 = slope;
    let h00 = 2 * p0 * (1 - p0), h01 = 0, h11 = 1;
    for (const row of train) {
      const x = row.x - center;
      const p = logistic(intercept + slope * x), w = p * (1 - p);
      g0 += p - row.y;
      g1 += (p - row.y) * x;
      h00 += w;
      h01 += w * x;
      h11 += w * x * x;
    }
    const det = h00 * h11 - h01 * h01;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    // Bound changes to the linear predictor even when outcomes separate.
    const bound = Math.abs(da) + 2 * Math.abs(db);
    if (bound < 1e-10) return { center, intercept, slope, base };
    intercept -= da / Math.max(1, bound);
    slope -= db / Math.max(1, bound);
  }
  return null;
}

function score(model: FlowModel, test: Move[]) {
  let loss = 0, baseLoss = 0;
  for (const r of test) {
    loss += (upProbability(model, r.x) - r.y) ** 2;
    baseLoss += (model.base - r.y) ** 2;
  }
  return { model: loss / test.length, base: baseLoss / test.length, gap: (loss - baseLoss) / test.length };
}

/** One forecast per midpoint run, anchored to the first visible quote of
 * that run. A flat stretch is never restarted or relabeled at the split. */
export function flowStudy(events: readonly BookEvent[], index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= events.length) throw new RangeError("Invalid replay index.");
  const split = Math.floor((index + 1) / 2);
  const train: Move[] = [], test: Move[] = [];
  let anchor = 0, midpoint = ticks(events[0]);
  for (let i = 1; i <= index; i++) {
    const next = ticks(events[i]);
    if (next === midpoint) continue;
    if (i < split || anchor >= split) {
      const group = i < split ? train : test;
      group.push({ x: imbalance(events[anchor]), y: next > midpoint ? 1 : 0 });
    }
    anchor = i;
    midpoint = next;
  }
  const model = fit(train);
  return {
    split, anchor, imbalance: imbalance(events[anchor]), trainN: train.length, testN: test.length,
    model, scores: model && test.length ? score(model, test) : null,
  };
}
