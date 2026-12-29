import type { BookEvent } from "./book.ts";

export type PressureHorizon = 1 | 5 | 10;
export type PressureBin = { label: string; n: number; flat: number; moveBps: number | null };
export type PressureSample = {
  bins: PressureBin[];
  n: number;
  flat: number;
  signals: number;
  hits: number;
  signalFlat: number;
  grossBps: number | null;
  costBps: number | null;
  netBps: number | null;
};

// Symmetric cutoffs. Ties at ±20% and ±60% go into the more extreme bin.
const labels = ["−100 to −60%", "−60 to −20%", "−20 to +20%", "+20 to +60%", "+60 to +100%"];
const mean = (sum: number, n: number) => n ? sum / n : null;
// Both top-of-book sources support at most eight decimal places. Count
// price changes in integer units so identical midpoints stay exactly flat.
const units = (price: number) => Math.round(price * 1e8);

function measure(entry: BookEvent, exit: BookEvent) {
  const bid = entry.bids[0], ask = entry.asks[0];
  const pressure = (bid.size - ask.size) / (bid.size + ask.size);
  const bin = pressure <= -0.6 ? 0 : pressure <= -0.2 ? 1 : pressure < 0.2 ? 2 : pressure < 0.6 ? 3 : 4;
  const direction = Math.sign(bin - 2);
  const b0 = units(bid.price), a0 = units(ask.price);
  const b1 = units(exit.bids[0].price), a1 = units(exit.asks[0].price);
  const scale = 10_000 / (b0 + a0);
  const delta = b1 + a1 - (b0 + a0);
  // Numerators are doubled to avoid rounding half-tick midpoints. The two
  // half spreads subtract from gross in either direction. For one share this
  // gives bid1 − ask0 on buys, and bid0 − ask1 on sells, normalized by mid0.
  const crossed = a0 - b0 + a1 - b1;
  return { bin, direction, move: delta * scale, cost: crossed * scale, net: (direction * delta - crossed) * scale };
}

function summarize(rows: ReturnType<typeof measure>[]): PressureSample {
  const groups = labels.map(label => ({ label, n: 0, flat: 0, sum: 0 }));
  let flat = 0, signals = 0, signalFlat = 0, hits = 0, gross = 0, cost = 0, net = 0;
  for (const row of rows) {
    const group = groups[row.bin];
    group.n++;
    group.sum += row.move;
    if (!row.move) { group.flat++; flat++; }
    if (!row.direction) continue;
    signals++;
    if (!row.move) signalFlat++;
    if (row.direction * row.move > 0) hits++;
    gross += row.direction * row.move;
    cost += row.cost;
    net += row.net;
  }
  return {
    bins: groups.map(({ label, n, flat, sum }) => ({ label, n, flat, moveBps: mean(sum, n) })),
    n: rows.length, flat, signals, hits, signalFlat,
    grossBps: mean(gross, signals), costBps: mean(cost, signals), netBps: mean(net, signals),
  };
}

/** Descriptive replay. Each half anchors its own grid of adjacent returns.
 * The split moves with the cursor. No parameters are fitted on either half. */
export function pressureStudy(events: readonly BookEvent[], index: number, horizon: PressureHorizon = 5) {
  if (!Number.isInteger(index) || index < 0 || index >= events.length) throw new RangeError("Invalid replay index.");
  if (![1, 5, 10].includes(horizon)) throw new RangeError("Choose 1, 5 or 10 events.");
  const end = index + 1;
  const split = Math.floor(end / 2);
  function sample(start: number, stop: number) {
    const rows = [];
    for (let i = start; i + horizon < stop; i += horizon) {
      rows.push(measure(events[i], events[i + horizon]));
    }
    return rows;
  }
  const earlier = sample(0, split), later = sample(split, end);
  return { split, earlier: summarize(earlier), later: summarize(later), all: summarize(earlier.concat(later)) };
}
