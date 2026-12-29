// All prices are USD per share. Levels are best first. An event shows the
// displayed book AFTER the optional aggressor print, never inferred depth.
export type Side = "buy" | "sell";
export type Level = { price: number; size: number };
export type BookEvent = {
  time: string;
  bids: Level[];
  asks: Level[];
  kind: "quote" | "add" | "cancel" | "trade";
  trade: { side: Side; price: number; size: number } | null;
};

const MAX_EVENTS = 5_000;
const validSize = (n: number) => Number.isInteger(n) && n > 0 && n <= 1_000_000_000;
const mid = (e: BookEvent) => (e.bids[0].price + e.asks[0].price) / 2;
const width = (e: BookEvent) => e.asks[0].price - e.bids[0].price;

/** Immediate sweep at displayed sizes. Stop at the last visible level. */
export function sweep(event: BookEvent, side: Side, size: number) {
  if (!validSize(size)) throw new RangeError("Enter 1 to 1,000,000,000 whole shares.");
  const buy = side === "buy";
  const levelsToTake = buy ? event.asks : event.bids;
  let remaining = size, notional = 0, levels = 0;
  for (const level of levelsToTake) {
    const used = Math.min(remaining, level.size);
    notional += used * level.price;
    remaining -= used;
    levels++;
    if (remaining === 0) break;
  }
  const filled = size - remaining;
  const average = notional / filled;
  const slippageBps = (buy ? 1 : -1) * 10_000 * (average / mid(event) - 1);
  return { filled, remaining, average, slippageBps, levels };
}

/** Signed best-queue flow. Repricing replaces a queue, a tie changes its size. */
function flow(before: BookEvent, after: BookEvent) {
  const b0 = before.bids[0], b1 = after.bids[0], a0 = before.asks[0], a1 = after.asks[0];
  return (b1.price >= b0.price ? b1.size : 0) - (b1.price <= b0.price ? b0.size : 0)
    - (a1.price <= a0.price ? a1.size : 0) + (a1.price >= a0.price ? a0.size : 0);
}

// VPIN proxy from explicit aggressor signs. Split prints across fixed
// 500-share buckets anchored to the start of the tape. Ignore the open bucket.
function volumeImbalance(events: BookEvent[], index: number) {
  const bucket = 500, window = 5;
  let volume = 0;
  for (let i = 0; i <= index; i++) volume += events[i].trade?.size ?? 0;
  if (volume < bucket * window) return null;
  let skip = volume % bucket, open = 0, net = 0, sum = 0, complete = 0;
  for (let i = index; i >= 0; i--) {
    const trade = events[i].trade;
    if (!trade) continue;
    const discard = Math.min(skip, trade.size);
    skip -= discard;
    let size = trade.size - discard;
    while (size) {
      const take = Math.min(size, bucket - open);
      open += take;
      net += (trade.side === "buy" ? take : -take);
      size -= take;
      if (open === bucket) {
        sum += Math.abs(net);
        if (++complete === window) return sum / (bucket * window);
        open = net = 0;
      }
    }
  }
  return null;
}

// Event count to the first recovery of the spread before the most recent
// widening. A pending recovery stays unknown, even if a later row exists.
function spreadRecovery(events: BookEvent[], index: number) {
  for (let i = index; i > 0; i--) {
    const prior = width(events[i - 1]);
    if (width(events[i]) <= prior + 1e-9) continue;
    for (let j = i + 1; j <= index; j++) {
      if (width(events[j]) <= prior + 1e-9) return j - i;
    }
    break;
  }
  return null;
}

export function bookMetrics(events: BookEvent[], index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= events.length) {
    throw new RangeError("Select a visible book event.");
  }
  const event = events[index], bid = event.bids[0], ask = event.asks[0];
  const total = bid.size + ask.size;
  const midpoint = mid(event), spread = width(event);
  let ofi = 0;
  for (let i = Math.max(1, index - 19); i <= index; i++) ofi += flow(events[i - 1], events[i]);
  // Aggressor perspective. Each print has equal weight, and must have its
  // full five-event forward window within the currently visible prefix.
  let markout = 0, markoutCount = 0;
  for (let i = index - 5; i >= 0 && markoutCount < 20; i--) {
    const trade = events[i].trade;
    if (!trade) continue;
    markout += (trade.side === "buy" ? 1 : -1) * 10_000 * (mid(events[i + 5]) / trade.price - 1);
    markoutCount++;
  }
  return {
    mid: midpoint, spread, spreadBps: 10_000 * spread / midpoint,
    microprice: (ask.price * bid.size + bid.price * ask.size) / total,
    imbalance: (bid.size - ask.size) / total, ofi,
    vpin: volumeImbalance(events, index),
    markoutBps: markoutCount ? markout / markoutCount : null, markoutCount,
    recoveryEvents: spreadRecovery(events, index),
  };
}

/** Seeded teaching tape, not an estimate of a venue's matching or arrival process. */
export function syntheticBook(spot: number, seed = 42, count = 180): BookEvent[] {
  if (!Number.isFinite(spot) || spot < 0.1 || spot > 1_000_000) throw new RangeError("Invalid starting price.");
  if (!Number.isInteger(count) || count < 1 || count > MAX_EVENTS) throw new RangeError("Invalid event count.");
  if (!Number.isSafeInteger(seed)) throw new RangeError("Invalid seed.");
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const lot = (max: number) => 10 * (1 + Math.floor(random() * max));
  const depth = 8, center = Math.round(spot * 100);
  const level = (tick: number) => ({ price: tick / 100, size: 100 + lot(52) });
  const bids = Array.from({ length: depth }, (_, i) => level(center - 1 - i));
  const asks = Array.from({ length: depth }, (_, i) => level(center + 1 + i));
  const events: BookEvent[] = [];
  let clock = 0;
  for (let i = 0; i < count; i++) {
    let kind: BookEvent["kind"] = "quote", trade: BookEvent["trade"] = null;
    if (i) {
      clock += 35 + Math.floor(random() * 640);
      const pressure = 0.5 + 0.26 * Math.sin(i / 13);
      const upward = random() < pressure;
      const draw = random();
      // At the one-cent lower boundary, only replenish the bid or lift the ask.
      const floor = bids[depth - 1].price <= 0.01;
      let queue: Level[];
      if (draw < 0.40) {
        kind = "trade";
        const side = upward || floor ? "buy" : "sell";
        queue = side === "buy" ? asks : bids;
        const request = random() < 0.21 ? queue[0].size + lot(20) : lot(18);
        // Retain at least one visible lot, including near the price floor.
        const removable = side === "buy" ? depth - 1
          : Math.min(depth - 1, Math.round(queue[depth - 1].price * 100) - 1);
        const available = queue.slice(0, removable + 1).reduce((n, x) => n + x.size, 0);
        const size = Math.min(request, available - 10);
        const { average } = sweep({ time: "", bids, asks, kind, trade }, side, size);
        trade = { side, size, price: average };
        let left = size;
        while (left >= queue[0].size) left -= queue.shift()!.size;
        queue[0].size -= left;
      } else if (draw < 0.64) {
        kind = "cancel";
        queue = upward || floor ? asks : bids;
        const at = Math.floor(random() ** 2 * depth);
        queue[at].size -= lot(26);
        if (queue[at].size <= 0) queue.splice(at, 1);
      } else {
        kind = "add";
        queue = upward || floor ? bids : asks;
        if (asks[0].price - bids[0].price > 0.010001 && random() < 0.8) {
          queue.unshift(level(Math.round(queue[0].price * 100) + (queue === bids ? 1 : -1)));
          queue.pop();
        } else {
          queue[Math.floor(random() ** 2 * depth)].size += lot(23);
        }
      }
      while (queue.length < depth) {
        queue.push(level(Math.round(queue[queue.length - 1].price * 100) + (queue === bids ? -1 : 1)));
      }
    }
    events.push({
      time: new Date(34_200_000 + clock).toISOString().slice(11, 23),
      bids: bids.map(x => ({ ...x })), asks: asks.map(x => ({ ...x })), kind, trade,
    });
  }
  return events;
}

// Keep nanosecond precision when sorting exchange timestamps. Equal times use
// input order, and no sorting is performed to conceal a time reversal.
function timestamp(input: string) {
  const numeric = /^(\d{1,22})(?:\.(\d{1,9}))?$/.exec(input);
  const nanos = (s = "") => BigInt(s.padEnd(9, "0"));
  if (numeric) return { format: "number", key: BigInt(numeric[1]) * 1_000_000_000n + nanos(numeric[2]) };
  const clock = /^(?:(\d{4}-\d\d-\d\d)T)?([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,9}))?(Z?)$/.exec(input);
  if (!clock || Boolean(clock[1]) !== Boolean(clock[6])) return null;
  const date = clock[1] || "1970-01-01";
  const ms = Date.parse(date + "T" + clock[2] + ":" + clock[3] + ":" + clock[4] + "Z");
  if (!Number.isFinite(ms) || !new Date(ms).toISOString().startsWith(date)) return null;
  return { format: clock[1] ? "utc" : "time", key: BigInt(ms) * 1_000_000n + nanos(clock[5]) };
}

/** Strict one-instrument top-of-book CSV. Missing prints stay missing. */
export function parseBookCsv(text: string): BookEvent[] {
  if (text.length > 2_000_000) throw new Error("Keep the CSV under 2 MB.");
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2 || lines.length > MAX_EVENTS + 1) throw new Error("Provide a header and 1 to 5,000 events.");
  // Only individual simple fields can be quoted. No free text fields.
  const fields = (s: string) => s.split(",").map(s => s.trim().replace(/^"([^"]*)"$/, "$1").trim());
  const header = fields(lines[0]).map(s => s.toLowerCase().replace(/_/g, "")
    .replace(/^timestamp$/, "time").replace(/^(bid|ask)price$/, "$1").replace(/^trade(side|price|size)$/, "$1"));
  const required = ["time", "bid", "bidsize", "ask", "asksize"];
  const names = header.length === 5 ? required : required.concat("side", "price", "size");
  if (header.length !== names.length || !names.every(s => header.includes(s))) {
    throw new Error("Use time,bid,bidSize,ask,askSize with optional side,price,size.");
  }
  const order = names.map(s => header.indexOf(s));
  let previous: ReturnType<typeof timestamp> = null;
  const events: BookEvent[] = [];
  for (let i = 1; i < lines.length; i++) {
    const error = (reason: string) => new Error("CSV row " + (i + 1) + " — " + reason);
    const row = fields(lines[i]);
    if (row.length !== header.length) throw error("Column count differs from the header.");
    const [time, bid, bidSize, ask, askSize, side, price, size] = order.map(j => row[j]);
    const current = timestamp(time);
    if (!current || (previous && current.format !== previous.format)) {
      throw error("Use one time format throughout. Supply numeric time, HH:MM:SS or ISO UTC ending in Z.");
    }
    if (previous && current.key < previous.key) throw error("Time goes backwards.");
    previous = current;
    const level = (p: string, q: string): Level => {
      if (!/^\d+(?:\.\d{1,8})?$/.test(p) || Number(p) <= 0 || Number(p) > 1_000_000) {
        throw error("Prices must be positive decimals up to $1,000,000.");
      }
      if (!/^\d+$/.test(q) || !validSize(Number(q))) throw error("Use 1 to 1,000,000,000 whole shares.");
      return { price: Number(p), size: Number(q) };
    };
    const bestBid = level(bid, bidSize), bestAsk = level(ask, askSize);
    if (bestBid.price >= bestAsk.price) throw error("The bid must be below the ask.");
    let trade: BookEvent["trade"] = null;
    if (side || price || size) {
      const direction = side.toLowerCase();
      if (direction !== "buy" && direction !== "sell") throw error("Supply buy or sell for each aggressor print.");
      trade = { side: direction, ...level(price, size) };
    }
    events.push({ time, bids: [bestBid], asks: [bestAsk], kind: trade ? "trade" : "quote", trade });
  }
  return events;
}
