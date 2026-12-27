// Offline import of an explicitly named, survivor-selected archive. Never fetch missing data.
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readPanel } from "../src/lib/relationshipData.ts";

const equities = [
  "SPY", "AAPL", "ABBV", "AMD", "AMZN", "AVGO", "BA", "BAC", "CAT", "COP", "COST",
  "CRM", "CVX", "DE", "GE", "GS", "HD", "INTC", "JNJ", "JPM", "LLY", "MA", "MRK",
  "MSFT", "NKE", "NVDA", "ORCL", "OXY", "PFE", "RTX", "SLB", "TSLA", "UNH", "V",
  "WFC", "WMT", "XOM",
];

function series({ symbol, bytes }) {
  if (typeof symbol !== "string" || !/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol))
    throw Error("Invalid ticker");
  const { chart } = JSON.parse(bytes.toString("utf8")) ?? {};
  const quote = chart?.result?.[0];
  const meta = quote?.meta;
  if (!Array.isArray(chart?.result) || chart.result.length !== 1 || chart.error !== null ||
      meta?.symbol !== symbol || meta?.currency !== "USD" || meta?.dataGranularity !== "1d" ||
      meta?.exchangeTimezoneName !== "America/New_York")
    throw Error(`${symbol}: expected one matching daily US chart in USD`);
  const times = quote.timestamp;
  const prices = quote.indicators?.adjclose?.[0]?.adjclose;
  if (!Array.isArray(times) || !times.length || !Array.isArray(prices) || prices.length !== times.length)
    throw Error(`${symbol}: expected one adjusted close per session`);
  const dates = [];
  for (const [i, seconds] of times.entries()) {
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds >= 4102444800)
      throw Error(`${symbol}: invalid timestamp at row ${i + 1}`);
    // This archive timestamps bars during the US regular session, on the same local and UTC day.
    const timestamp = new Date(seconds * 1000);
    const day = timestamp.toISOString().slice(0, 10);
    if (timestamp.getUTCDay() % 6 === 0 || timestamp.getUTCHours() < 13 ||
        timestamp.getUTCHours() > 21 || (i > 0 && day <= dates[i - 1]))
      throw Error(`${symbol}: unexpected or out-of-order session on ${day}`);
    if (!Number.isFinite(prices[i]) || prices[i] <= 0)
      throw Error(`${symbol}: invalid adjusted close on ${day}`);
    dates.push(day);
  }
  return {
    symbol, dates, prices,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export function packPanel(inputs) {
  if (inputs.length < 2 || inputs.length > 50 || new Set(inputs.map(s => s.symbol)).size !== inputs.length)
    throw Error("Provide 2 to 50 unique symbols");
  const all = inputs.map(series);
  const first = all.map(s => s.dates[0]).sort().at(-1);
  const last = all.map(s => s.dates.at(-1)).sort()[0];
  const dates = all[0].dates.filter(d => d >= first && d <= last);
  if (dates.length < 61 || dates.length > 6000)
    throw Error("Need 61 to 6000 overlapping closes");
  const rows = dates.map(date => ({ date }));
  const sources = all.map(({ symbol, dates: calendar, prices, sha256 }) => {
    const start = calendar.findIndex(d => d >= first);
    const end = calendar.findLastIndex(d => d <= last);
    if (end - start + 1 !== dates.length || dates.some((d, i) => d !== calendar[start + i]))
      throw Error(`${symbol}: calendar mismatch in ${first} to ${last}. No inner dates may be dropped.`);
    rows.forEach((row, i) => { row[symbol] = prices[start + i]; });
    return {
      symbol, sha256, first: calendar[0], last: calendar.at(-1), count: calendar.length,
      omittedBefore: start, omittedAfter: calendar.length - end - 1,
    };
  });
  // Confirm the assembled calendar and derived returns also pass the UI import contract.
  readPanel({ rows });
  return {
    rows,
    provenance: {
      source: "Yahoo Finance daily chart archive", field: "indicators.adjclose[0].adjclose",
      currency: "USD", first, last, sources,
      limits: "Retrospective adjusted prices for a fixed, survivor-selected universe. Calendar agreement across files does not verify exchange completeness.",
    },
  };
}

export function destinationOutsideRepo(output) {
  const root = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
  const folder = realpathSync(dirname(resolve(output)));
  const rel = relative(root, folder);
  if (!output.endsWith(".json") || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)))
    throw Error("Choose a new .json file in an existing directory outside this repository");
  return resolve(output);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , archive, output] = process.argv;
  if (process.argv.length !== 4)
    throw Error("Usage: node pack-relationship-panel.mjs <archive with long/raw and feeds> <new external .json>");
  const destination = destinationOutsideRepo(output);
  const read = (dir, symbol) => ({ symbol, bytes: readFileSync(join(archive, dir, symbol + ".json")) });
  const panel = packPanel([
    ...equities.map(symbol => read("long/raw", symbol)),
    ...["CORN", "DBA"].map(symbol => read("feeds", symbol)),
  ]);
  const json = JSON.stringify(panel) + "\n";
  writeFileSync(destination, json, { flag: "wx" });
  const { sources, first, last } = panel.provenance;
  console.log(JSON.stringify({ symbols: sources.length, closes: panel.rows.length, first, last,
    sha256: createHash("sha256").update(json).digest("hex") }));
}
