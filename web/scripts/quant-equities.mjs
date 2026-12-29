// Offline only. Raw downloads and optional full histories stay outside Git.
// node scripts/quant-equities.mjs IX_DIR STOCK_DIR NEW_PUBLIC.json [NEW_PRIVATE.json]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { equityVolatility } from "../src/components/QuantTerminal/volatility.ts";

const through = "2026-12-24", floor = "2016-01-01";
const benchmarks = ["SPY","USO","UNG"];
const day = seconds => new Date(seconds * 1000).toISOString().slice(0,10);
const check = (ok, message) => { if (!ok) throw Error(message) };
const positive = x => Number.isFinite(x) && x > 0;

// The US daily records use regular-session Unix timestamps. Verify the UTC
// instant falls on the same date in New York before using the date as a key.
function load(path, ticker) {
  const raw = readFileSync(path);
  const {chart} = JSON.parse(raw.toString("utf8"));
  check(chart?.error === null && chart.result?.length === 1, "missing or ambiguous chart");
  const {meta:m, timestamp:t, indicators} = chart.result[0];
  check(m?.symbol === ticker, "symbol mismatch");
  check(m.currency === "USD" && m.exchangeTimezoneName === "America/New_York" &&
    ["NYQ","NMS","NGM","NCM","PCX","ASE","BTS"].includes(m.exchangeName), "expected a US listing in USD");
  check(m.instrumentType === (benchmarks.includes(ticker) ? "ETF" : "EQUITY") && m.dataGranularity === "1d",
    "unexpected security type or interval");
  const adj = indicators?.adjclose?.[0]?.adjclose, volume = indicators?.quote?.[0]?.volume;
  check(Array.isArray(t) && Array.isArray(adj) && Array.isArray(volume) &&
    t.length === adj.length && t.length === volume.length, "missing or misaligned adjusted closes or volume");
  const dates = [], closes = [];
  let prev = "", inactive = 0;
  for (let i=0; i<t.length; i++) {
    check(Number.isSafeInteger(t[i]) && t[i]>0, "invalid timestamp");
    const date = day(t[i]);
    check(date>prev && day(t[i]-5*3600) === date, "duplicate, unordered or ambiguous date");
    prev = date;
    if (date<floor || date>through) continue;
    check(![0,6].includes(new Date(t[i]*1000).getUTCDay()), "weekend observation");
    check(positive(adj[i]), "invalid adjusted close on "+date);
    if (!positive(volume[i])) inactive++;
    dates.push(date);
    closes.push(adj[i]);
  }
  check(!inactive, inactive+" missing or zero-volume observations");
  check(dates.length>=64 && dates.at(-1)===through, "need at least 64 observations ending "+through);
  const name = m.longName || m.shortName;
  check(typeof name==="string" && name.trim(), "missing issuer name");
  return {name, dates, closes, first:m.firstTradeDate, sha256:createHash("sha256").update(raw).digest("hex")};
}

function lastReturns({dates,closes}, expected) {
  check(dates.slice(-64).every((d,i)=>d===expected[i]), "unmatched comparison dates");
  const x = closes.slice(-64);
  return x.slice(1).map((v,i)=>v/x[i]-1);
}

function corr(x,y) {
  const mean = a => a.reduce((s,v)=>s+v,0)/a.length;
  const a=mean(x), b=mean(y);
  let xx=0, yy=0, xy=0;
  for (let i=0; i<x.length; i++) {
    xx+=(x[i]-a)**2;
    yy+=(y[i]-b)**2;
    xy+=(x[i]-a)*(y[i]-b);
  }
  return xx && yy ? Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))) : null;
}

export function buildEquities(ixDir, stockDir) {
  const funds = benchmarks.map(ticker=>load(join(ixDir,ticker+".json"),ticker));
  const spy = funds[0], lastDates=spy.dates.slice(-64);
  check(spy.dates[0]==="2016-01-04" && spy.dates.every((d,i)=>!i || Date.parse(d)-Date.parse(spy.dates[i-1])<=4*86400000),
    "unexpected SPY calendar");
  const [,oil,gas] = funds.map(f=>lastReturns(f,lastDates));
  const files = new Map();
  for (const dir of [ixDir,stockDir]) {
    for (const f of readdirSync(dir,{withFileTypes:true})) {
      if (!f.isFile() || !/^[A-Z][A-Z0-9.-]{0,11}\.json$/.test(f.name)) continue;
      const ticker = basename(f.name,".json");
      if (!benchmarks.includes(ticker)) files.set(ticker,files.has(ticker)?null:join(dir,f.name));
    }
  }
  const skipped=[], stocks=[], history=Object.create(null);
  for (const ticker of [...files.keys()].sort()) {
    let data;
    try {
      check(files.get(ticker), "duplicate input symbol");
      data=load(files.get(ticker),ticker);
      const {dates,first} = data;
      const offset=spy.dates.length-dates.length;
      check(offset>=0 && dates.every((d,i)=>d===spy.dates[offset+i]), "incomplete match to SPY calendar");
      check(!offset || (Number.isSafeInteger(first) && day(first)===dates[0]), "unexplained short history");
    } catch (e) {
      // Raw parser and filesystem errors can include private file contents or paths.
      skipped.push(ticker+" · "+(e instanceof SyntaxError || e.code ? "unreadable chart" : e.message));
      continue;
    }
    const {name,dates,closes,sha256}=data;
    const n=dates.length, recent=closes.slice(-64);
    const trend=recent.map(p=>+(100*p/recent[0]).toFixed(5));
    const returns=lastReturns(data,lastDates);
    const stats=equityVolatility(dates,closes,spy.closes.slice(-n));
    const moves=closes.filter((v,i)=>i && Math.abs(v/closes[i-1]-1)>.8);
    if (moves.length) console.warn(ticker, moves.length, "daily moves over 80% retained for review");
    stocks.push({ticker,name,n,start:dates[0],sha256,dates:lastDates,trend,stats,
      oilCorr:corr(returns,oil),gasCorr:corr(returns,gas)});
    history[ticker]={dates,closes};
  }
  check(stocks.length>0,"No qualifying equity histories.");
  const source="Yahoo Finance · USD daily adjusted closes · aligned with SPY · current vintage";
  return {panel:{source,through,stocks,skipped},history};
}

function destination(file,privateCopy) {
  check(file.endsWith(".json"),"Expected a new JSON file.");
  const dir=realpathSync(dirname(resolve(file)));
  if (privateCopy) {
    for (let p=dir; ; p=dirname(p)) {
      check(!existsSync(join(p,".git")), "Full price histories must stay outside Git.");
      if (p===dirname(p)) break;
    }
  }
  const target=join(dir,basename(file));
  check(!existsSync(target),"Output already exists. Choose a new file.");
  return target;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [ix,stocks,out,privateCopy]=process.argv.slice(2);
  check(out && process.argv.length<=6,"Expected two archive directories, a new public JSON and optional private JSON.");
  const pub=destination(out,false), priv=privateCopy && destination(privateCopy,true);
  check(!priv || priv.toLowerCase()!==pub.toLowerCase(),"Use separate output files.");
  const {panel,history}=buildEquities(ix,stocks);
  const json=JSON.stringify(panel,(_,v)=>{
    check(typeof v!=="number" || Number.isFinite(v),"Non-finite statistic.");
    return v;
  });
  writeFileSync(pub,json+"\n",{flag:"wx"});
  if (priv) writeFileSync(priv,JSON.stringify(history)+"\n",{flag:"wx",mode:0o600});
  console.log(panel.stocks.length, "equities through", through, "·",panel.skipped.length,"excluded");
  for (const reason of panel.skipped) console.log(reason);
}
