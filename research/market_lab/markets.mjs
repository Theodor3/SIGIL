/** Offline, pinned snapshot. Usage and input definitions in data.md. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

export const ASOF = "2026-12-24";
export const HORIZONS = [1, 5, 21, 63];
const names = {
  AAPL: "Apple", ABBV: "AbbVie", AMD: "AMD", AMZN: "Amazon", AVGO: "Broadcom",
  BA: "Boeing", BAC: "Bank of America", CAT: "Caterpillar", COP: "ConocoPhillips",
  COST: "Costco", CRM: "Salesforce", CVX: "Chevron", DE: "Deere", GE: "GE Aerospace",
  GS: "Goldman Sachs", HD: "Home Depot", INTC: "Intel", JNJ: "Johnson & Johnson",
  JPM: "JPMorgan Chase", LLY: "Eli Lilly", MA: "Mastercard", MRK: "Merck",
  MSFT: "Microsoft", NKE: "Nike", NVDA: "Nvidia", ORCL: "Oracle", OXY: "Occidental",
  PFE: "Pfizer", RTX: "RTX", SLB: "SLB", TSLA: "Tesla", UNH: "UnitedHealth",
  V: "Visa", WFC: "Wells Fargo", WMT: "Walmart", XOM: "Exxon Mobil",
  SPY: "S&P 500 ETF",
};
const funds = {
  USO: "Crude oil", UNG: "Natural gas", GLD: "Gold", SLV: "Silver",
  CPER: "Copper", CORN: "Corn", WEAT: "Wheat", DBA: "Agriculture",
};
const crosses = {
  "EUR/USD": "Euro", "GBP/USD": "British pound", "USD/JPY": "Japanese yen",
  "USD/CAD": "Canadian dollar", "USD/CHF": "Swiss franc", "AUD/USD": "Australian dollar",
};
const maturities = [2, 10, 30];
const energy = ["COP", "CVX", "OXY", "SLB", "XOM"];
const hashes = {
  "paper_panel.json": "e058ccba6f8aa1ead8309e220463d48d3ecdb980bc086ff500fd1db4151dc90f",
  "energy-iex.json": "95a2a918253dab129feb8ae64bdf45ea19a96b4758a0704648c3e2f4eb0836d4",
  "ix-long.json": "66633f4ac399febb16327d4421cf22b8c604e15484a197b6359ebe4177565227",
  "eurofxref-hist.csv": "c3d85b602f1cea7238dce70095ab5446903dae1373e4eae31959d931fd12b627",
  "treasury.xml": "30bfdcd34953656835b0cf72fbd16035722f52b12dda36d2c40851dd8d3c0815",
  "CORN.json": "17a15dde1205ecf85b7cff1921f365e35d64fb317ef703321a9cf2aaf8eb7da5",
  "CPER.json": "6a4c324fada9ee17c1b202b540e5ee544e1b9dd149c369448bcb06a68af35156",
  "DBA.json": "1b5ad7829e1c7bab1946b3f601a65e3452897c56d6b64ffe0d211e9236a32cd4",
  "GLD.json": "5a4780bec6144fb6f956a696ba4ec36da57b4638cce326de796591999ebc7ce1",
  "SLV.json": "76347a6eedf28105758361955ee02f9582415b90ac21457e358b2db585cac7ec",
  "WEAT.json": "6f91feac2dea101a57844ea3e09098e7f0178b7b15bb038fc397b3a7b210020e",
};

function read(dir, file) {
  const bytes = readFileSync(join(dir, file));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hashes[file], "Source mismatch " + file);
  return file.endsWith(".json") ? JSON.parse(bytes) : bytes.toString("utf8");
}

const pct = (a,b) => (b/a - 1) * 100;
const round = n => {
  assert(Number.isFinite(n), "Invalid output");
  return Number(n.toFixed(6)) || 0; // Remove signed zero when opposing stock moves cancel.
};
function positive(n) {
  assert(Number.isFinite(n) && n > 0, "Expected a positive price or exchange rate");
  return n;
}
function calendar(days) {
  let prev;
  for (const d of days) {
    const t = new Date(d + "T00:00:00Z");
    assert(t.toISOString().slice(0,10) === d && t.getUTCDay() % 6 !== 0, "Unexpected observation date");
    assert(!prev || (t > prev && t - prev <= 5 * 86400000), "Unexpected date gap or duplicate");
    prev = t;
  }
}

export function instrument(ticker, name, group, source, series, usDates) {
  const dates = Object.keys(series).filter(d => d <= ASOF).sort().slice(-64);
  assert.equal(dates.length, 64, "Insufficient history");
  assert.equal(dates.at(-1), ASOF, "Stale mark");
  calendar(dates);
  if (usDates) assert.deepEqual(dates, usDates, "Missing or shifted US sessions");
  const rate = group === "Rates";
  const values = dates.map(d => {
    const value = series[d];
    if (!rate) return positive(value);
    assert(Number.isFinite(value), "Missing Treasury rate");
    return value;
  });
  const trend = values.map(v => round(rate ? v : 100 * v / values[0]));
  const change = HORIZONS.map(n => {
    const from = values.at(-1 - n), to = values.at(-1);
    return round(rate ? 100 * (to - from) : pct(from, to));
  });
  return {ticker, name, group, source, through: ASOF, unit: rate ? "bp" : "%", change, dates, trend};
}

export function fxRates(csv) {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const columns = header.split(",");
  const prices = Object.fromEntries(Object.keys(crosses).map(name => [name, {}]));
  assert.equal(columns[0], "Date");
  for (const row of rows) {
    const vals = row.split(",");
    const day = vals[0];
    if (day < "2022-01-01" || day > ASOF) continue;
    assert(!Object.hasOwn(prices["EUR/USD"], day), "Duplicate ECB date");
    const rate = code => positive(Number(vals[columns.indexOf(code)]));
    const usd = rate("USD");
    prices["EUR/USD"][day] = usd;
    prices["GBP/USD"][day] = usd / rate("GBP");
    prices["AUD/USD"][day] = usd / rate("AUD");
    for (const c of ["JPY","CAD","CHF"]) prices["USD/" + c][day] = rate(c) / usd;
  }
  calendar(Object.keys(prices["EUR/USD"]).sort());
  return prices;
}

// Fixed Treasury Atom schema. The archive digest is checked before parsing any entries.
export function treasury(xml) {
  const rates = {2:{}, 10:{}, 30:{}};
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const date = entry.match(/<d:NEW_DATE [^>]*>(\d{4}-\d\d-\d\d)T/);
    assert(date && !Object.hasOwn(rates[2],date[1]), "Missing or repeated Treasury date");
    for (const n of maturities) {
      const tag = "d:BC_" + n + "YEAR";
      const mark = entry.match(new RegExp("<" + tag + " [^>]*>(-?[0-9]+(?:\\.[0-9]+)?)</" + tag + ">"));
      assert(mark, "Missing Treasury yield " + tag);
      rates[n][date[1]] = Number(mark[1]);
    }
  }
  return rates;
}

export function adjusted(input, ticker) {
  const series = input.chart.result[0];
  assert(series.meta.currency === "USD" && series.meta.symbol === ticker &&
    series.meta.dataGranularity === "1d", "Unexpected Yahoo series");
  const closes = series.indicators.adjclose[0].adjclose;
  assert.equal(closes.length, series.timestamp.length, "Incomplete Yahoo prices");
  const result = {};
  series.timestamp.forEach((t,i) => {
    const date = new Date(t * 1000).toISOString().slice(0,10);
    assert(!Object.hasOwn(result,date), "Duplicate Yahoo date");
    result[date] = closes[i];
  });
  return result;
}

function windowAfter(days, meeting, from, to) {
  const i = days.findIndex(d => d > meeting);
  assert(i >= 0 && days[i] === from && days[i+5] === to, "Incorrect event window");
  calendar(days.slice(i, i+6));
}

export function fedRows(events, bars, fx) {
  const days = Object.keys(bars.SPY).sort();
  const fixes = Object.keys(fx["EUR/USD"]).sort();
  let lastEnd = "";
  return events.map(e => {
    const {date, action, spy_start:start, spy_end:end, fx_start:fxStart, fx_end:fxEnd} = e;
    assert(date > lastEnd && ["hold", "cut", "raise"].includes(action), "Unexpected Fed event");
    windowAfter(days, date, start, end);
    windowAfter(fixes, date, fxStart, fxEnd);
    lastEnd = end > fxEnd ? end : fxEnd;
    const us = t => pct(positive(bars[t][start][1]), positive(bars[t][end][1]));
    const cc = t => pct(positive(fx[t][fxStart]), positive(fx[t][fxEnd]));
    const moves = {
      SPY: round(us("SPY")),
      Energy: round(energy.reduce((sum,t) => sum + us(t), 0) / energy.length),
      EURUSD: round(cc("EUR/USD")), GBPUSD: round(cc("GBP/USD")), USDJPY: round(cc("USD/JPY")),
      USO: round(us("USO")), UNG: round(us("UNG")),
    };
    // The original SPY series was downloaded earlier. Allow only small adjustment revisions.
    assert(Math.abs(moves.SPY - e.spy_pct) < .0001, "SPY replay mismatch");
    for (const k of ["EURUSD","GBPUSD","USDJPY"])
      assert.equal(moves[k], e[k.toLowerCase() + "_pct"], "FX replay mismatch");
    return {date, action, matched:start === fxStart && end === fxEnd, start, end, fxStart, fxEnd, moves};
  });
}

export function build(dir) {
  const panel = read(dir, "paper_panel.json");
  assert(panel.feed === "iex" && panel.adjustment === "all");
  assert.deepEqual(panel.names, Object.keys(names));
  const days = panel.dates.slice(-64);
  const fundsIex = read(dir, "energy-iex.json");
  const fx = fxRates(read(dir, "eurofxref-hist.csv"));
  const yields = treasury(read(dir, "treasury.xml"));
  const iex = "IEX adjusted close";
  const close = rows => Object.fromEntries(days.map(d => [d, rows[d]?.[1]]));
  const instruments = [
    ...Object.entries(names).map(([t,n]) =>
      instrument(t, n, "Equities", iex, close(panel.bars[t]), days)),
    ...Object.entries(crosses).map(([t,n]) =>
      instrument(t, n, "FX", "ECB reference rate", fx[t])),
    ...Object.entries(funds).map(([t,n]) =>
      Object.hasOwn(fundsIex,t)
        ? instrument(t, n, "Commodities", iex, close(fundsIex[t]), days)
        : instrument(t, n, "Commodities", "Yahoo adjusted close", adjusted(read(dir, t + ".json"), t), days)),
    ...maturities.map(n => instrument("US " + n + "Y", n + "-year Treasury", "Rates",
      "US Treasury par yield", yields[n])),
  ];
  const fed = JSON.parse(readFileSync(new URL("../../web/src/data/fedEvents.json", import.meta.url)));
  const events = fedRows(fed.events, read(dir, "ix-long.json"), fx);
  assert.equal(events.length, 32);
  return {asof:ASOF, instruments, events};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  assert.equal(process.argv.length, 4, "Usage: node markets.mjs INPUT_DIR NEW_OUTPUT");
  const data = build(process.argv[2]);
  writeFileSync(process.argv[3], JSON.stringify(data) + "\n", {flag:"wx"});
  console.log(data.asof, data.instruments.length, "instruments and", data.events.length, "meetings");
}
