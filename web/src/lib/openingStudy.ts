// Opening study v1. Hold equal dollars per observed ticker and session.
// Freeze the signal at 09:35 ET, leave one minute for action, then use the
// 09:36 bar open. Compare a long-only filter to buying every complete pair.
// The exchange dates mirror research/offline/session_clock.py. See parity test.
export const CLOSED_DAYS = new Set((
  "2024-01-01 2024-01-15 2024-02-19 2024-03-29 2024-05-27 2024-06-19 2024-07-04 2024-09-02 2024-11-28 2024-12-25 " +
  "2025-01-01 2025-01-09 2025-01-20 2025-02-17 2025-04-18 2025-05-26 2025-06-19 2025-07-04 2025-09-01 2025-11-27 2025-12-25 " +
  "2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25"
).split(" "));
export const SHORT_DAYS = new Set(
  "2024-07-03 2024-11-29 2024-12-24 2025-07-03 2025-11-28 2025-12-24 2026-11-27 2026-12-24".split(" ")
);
export const MAX_BYTES = 16 * 1024 * 1024;
const minute = 60_000;
const hourET = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23",
});

export function tradingDate(day: string) {
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  return weekday > 0 && weekday < 6 && !CLOSED_DAYS.has(day);
}

function clock(day: string) {
  const midnight = Date.parse(day + "T00:00:00Z");
  if (!(day >= "2024-01-01" && day <= "2026-12-31") || !Number.isFinite(midnight)
    || new Date(midnight).toISOString().slice(0, 10) !== day || !tradingDate(day))
    throw Error("Use an open stock market date in 2024–2026.");
  // Offset is constant throughout regular hours on accepted exchange days.
  const lag = 17 - Number(hourET.format(midnight + 17 * 60 * minute));
  return {
    openMs: midnight + ((9 + lag) * 60 + 30) * minute,
    count: SHORT_DAYS.has(day) ? 210 : 390,
    zone: "-0" + lag + ":00",
  };
}

type Session = {
  ticker: string;
  day: string;
  opening: number;
  signalClose: number;
  tenClose: number;
  lateOpen: number | null;
  entry: number;
  exit: number;
};
type PartialDay = Session & {
  seen: Set<number>;
  expected: number;
};
export type OpeningPanel = {
  sessions: Session[];
  incomplete: { ticker: string; day: string; missing: number }[];
  absent: number;
  first: string;
  last: string;
  symbols: number;
  dates: number;
};

const columns = ["symbol", "timestamp", "open", "high", "low", "close", "volume"];
const stamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:00(?:\.0{1,3})?(Z|\+00:00|-04:00|-05:00)$/;
const decimal = /^(?:\d+\.?\d*|\.\d+)$/;
function cells(line: string) {
  return line.split(",").map(cell => cell.trim().replace(/^"([^"]*)"$/, "$1"));
}

// The input is a regular-session minute file only. Reject malformed data
// atomically. Missing minutes exclude a whole pair from both strategies.
export function parseOpeningCSV(csv: string, nowMs = Date.now()): OpeningPanel {
  if (csv.length > MAX_BYTES) throw Error("Use a CSV up to 16 MiB.");
  const lines = csv.trim().split(/\r?\n/);
  const header = cells(lines[0]).map(s => s.toLowerCase() === "ticker" ? "symbol" : s.toLowerCase());
  const index = columns.map(k => header.indexOf(k));
  if (new Set(header).size !== header.length || index.includes(-1))
    throw Error("Use unique headers including " + columns.join(", ") + ".");
  if (lines.length < 2 || lines.length > 200001) throw Error("Use 1 to 200,000 minute rows.");
  const groups = new Map<string, PartialDay>();
  const clocks = new Map<string, ReturnType<typeof clock>>();
  const symbols = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    try {
      const row = cells(lines[i]);
      if (row.length !== header.length) throw Error("Column count differs from the header.");
      const [name, time, ...values] = index.map(j => row[j]);
      const ticker = name.toUpperCase();
      if (!/^[A-Z][A-Z0-9.-]{0,11}$/.test(ticker)) throw Error("Invalid ticker.");
      const match = stamp.exec(time);
      if (!match) throw Error("Expected an ISO minute start in UTC or New York time with explicit offset.");
      const [, day, zone] = match;
      const c = clocks.get(day) ?? clock(day);
      clocks.set(day, c);
      if (zone.startsWith("-") && zone !== c.zone) throw Error("Wrong New York offset for the date.");
      const offset = (Date.parse(time) - c.openMs) / minute;
      if (!Number.isInteger(offset) || offset < 0 || offset >= c.count)
        throw Error("Use regular hours only, with the start time of each bar.");
      if (!(c.openMs + c.count * minute <= nowMs)) throw Error("Session has not closed yet.");
      const [open, high, low, close, volume] = values.map(Number);
      if (values.some((s, n) => !decimal.test(s) || !Number.isFinite(Number(s)) || Number(s) <= 0 ||
        (n < 4 && (Number(s) < 1e-8 || Number(s) > 1e10)))
        || !Number.isSafeInteger(volume) || low > Math.min(open, close) || high < Math.max(open, close))
        throw Error("Check OHLC bounds and positive whole-share volume.");
      const key = day + "|" + ticker;
      const group = groups.get(key) ?? {
        ticker, day, seen: new Set<number>(), expected: c.count,
        opening: 0, signalClose: 0, tenClose: 0, lateOpen: null, entry: 0, exit: 0,
      };
      if (group.seen.has(offset)) throw Error("Duplicate ticker and minute.");
      group.seen.add(offset);
      if (offset === 0) group.opening = open;
      if (offset === 4) group.signalClose = close;
      if (offset === 6) group.entry = open;
      if (offset === 29) group.tenClose = close; // 09:59 bar ends at 10:00 ET.
      if (offset === 360) group.lateOpen = open; // 15:30 ET, absent on short days.
      if (offset === c.count - 1) group.exit = close;
      groups.set(key, group);
      symbols.add(ticker);
    } catch (e) {
      throw Error("Row " + (i + 1) + " · " + (e instanceof Error ? e.message : "Invalid minute."));
    }
  }
  const sessions: Session[] = [];
  const incomplete: OpeningPanel["incomplete"] = [];
  for (const key of [...groups.keys()].sort()) {
    const { expected, seen, ...session } = groups.get(key)!;
    if (seen.size !== expected) {
      incomplete.push({ day: session.day, ticker: session.ticker, missing: expected - seen.size });
    } else sessions.push(session);
  }
  const days = [...clocks.keys()].sort();
  const first = days[0], last = days[days.length - 1];
  let dates = 0;
  for (let ms = Date.parse(first); ms <= Date.parse(last); ms += 86400000) {
    if (tradingDate(new Date(ms).toISOString().slice(0, 10))) dates++;
  }
  return { sessions, incomplete, absent: dates * symbols.size - groups.size, first, last, symbols: symbols.size, dates };
}

export function openingStudy(panel: OpeningPanel, bps: number) {
  if (!Number.isInteger(bps) || bps < 0 || bps > 100) throw Error("Round trip cost must be 0–100 bp.");
  const rows = panel.sessions.map(s => {
    const buy = s.signalClose > s.opening;
    const gross = (s.exit - s.entry) / s.entry;
    const baseline = gross - bps / 10000;
    return { ...s, buy, gross, baseline, strategy: buy ? baseline : 0 };
  });
  const trades = rows.filter(r => r.buy);
  const mean = (xs: number[]) => xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : null;
  const stats = (sample: typeof rows) => ({
    count: sample.length, up: sample.filter(s => s.gross > 0).length,
    net: mean(sample.map(s => s.baseline)),
  });
  return {
    rows, matched: stats(rows), signal: stats(trades), skipped: stats(rows.filter(r => !r.buy)),
    strategy: mean(rows.map(s => s.strategy)),
    edge: mean(rows.map(s => s.strategy - s.baseline)),
  };
}

// Deterministic format example spanning a DST change. No downloaded prices.
export function syntheticOpeningCSV() {
  const lines = [columns.join(",")];
  const dates = ["2025-03-07", "2025-03-10", "2025-03-11", "2025-03-12", "2025-03-13", "2025-03-14"];
  dates.forEach((date, i) => {
    const { openMs, count } = clock(date);
    const move = [0.4, -0.6, 0.4, 0, -0.2, 0.5][i];
    const drift = [0.6, -0.8, -0.4, 0.2, 0.7, 0.1][i];
    const price = (m: number) => 100 + move * Math.min(m / 5, 1) + drift * Math.max(0, m - 6) / (count - 6);
    for (let m = 0; m < count; m++) {
      const a = price(m), b = price(m + 1);
      const prices = [a, Math.max(a, b) + 0.01, Math.min(a, b) - 0.01, b].map(p => p.toFixed(4));
      lines.push(["DEMO", new Date(openMs + m * minute).toISOString(), ...prices, 500].join(","));
    }
  });
  return lines.join("\n");
}
