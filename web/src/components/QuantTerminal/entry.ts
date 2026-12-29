import type { rankReplay } from "./rankReplay.ts";

export type Picks = ReadonlyArray<{ entry:string; pairs:ReadonlyArray<{ticker:string}> }>;
export type EntryProps = {replay: ReturnType<typeof rankReplay>; demo:boolean};
type Queue = {bidSize:number; askSize:number};
type Quote = Queue & {bid:number; ask:number; ask250ms:number};
type Quotes = Map<string,Map<number,Quote>>;
export const columns = "date,ticker,second,bid,bidSize,ask,askSize,ask250ms";
const key = (date:string, ticker:string) => date + "," + ticker;
const price = (s:string) => /^\d+(\.\d{1,8})?$/.test(s) && +s>0 && +s<=1_000_000;
const size = (s:string) => /^\d+$/.test(s) && +s>0 && +s<=1_000_000_000;
const avg = (xs:number[]) => xs.reduce((a,b)=>a+b,0)/xs.length;

export function parseEntryCsv(csv:string): Quotes {
  const rows = csv.trim().split(/\r?\n/);
  if (rows[0]!==columns || rows.length<2 || rows.length>20_001 || csv.length>2_000_000)
    throw Error("Use the exact header and 1 to 20,000 quote rows, up to 2 MB.");
  const result: Quotes = new Map();
  for (let i=1; i<rows.length; i++) {
    const fields = rows[i].split(",");
    const [date,ticker,s,bid,bidSize,ask,askSize,later] = fields;
    const label = "Line "+(i+1)+" needs ";
    if (fields.length!==8 || !/^\d{4}-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date ||
        !/^[A-Z][A-Z0-9.-]{0,11}$/.test(ticker) || !/^(0|[1-9]|[12]\d|30)$/.test(s))
      throw Error(label+"a calendar date, uppercase ticker and whole second 0–30.");
    if (!price(bid) || !price(ask) || +ask<=+bid || !price(later) || !size(bidSize) || !size(askSize))
      throw Error(label+"positive prices, bid below ask, whole positive sizes and a later ask.");
    const id = key(date,ticker);
    const group = result.get(id) ?? new Map<number,Quote>();
    if (group.has(+s)) throw Error("Duplicate ticker, date and second on line "+(i+1)+".");
    group.set(+s,{bid:+bid,bidSize:+bidSize,ask:+ask,askSize:+askSize,ask250ms:+later});
    result.set(id,group);
  }
  return result;
}

// Each element is indexed by integer second. Only current queue sizes are
// visible to this policy. Multiply through to handle the -30% tie exactly.
export function entrySecond(queues:readonly Queue[]) {
  if (queues.length!==31) throw Error("Need all 31 observations.");
  for (let s=0; s<30; s++) {
    const {bidSize,askSize}=queues[s];
    if (13*bidSize >= 7*askSize) return s;
  }
  return 30;
}

function measure(ticker:string, quotes:Map<number,Quote>) {
  const rows = Array.from({length:31},(_,s)=>quotes.get(s)!);
  const second = entrySecond(rows);
  const mid = (rows[0].ask+rows[0].bid)/2;
  const now = rows[0].ask250ms, fixed = rows[10].ask250ms, timed = rows[second].ask250ms;
  return {ticker,second,mid,now,fixed,timed,vsNow:10000*(now-timed)/mid,vsFixed:10000*(fixed-timed)/mid};
}

export function entryStudy(windows:Picks, quotes:Quotes) {
  const days = [], skipped = [];
  let matched=0, requested=0;
  for (const {entry,pairs} of windows) {
    const missing = [], picks = [];
    for (const {ticker} of pairs) {
      requested++;
      const group = quotes.get(key(entry,ticker));
      if (group) matched++;
      if (group?.size!==31) missing.push(ticker+" ("+(group?.size??0)+"/31)");
      else picks.push(measure(ticker,group));
    }
    if (missing.length || !picks.length) {
      skipped.push({entry,missing});
      continue;
    }
    days.push({entry,picks,vsNow:avg(picks.map(p=>p.vsNow)),vsFixed:avg(picks.map(p=>p.vsFixed))});
  }
  const used = days.flatMap(day=>day.picks);
  const summary = days.length ? {
    vsNow:avg(days.map(d=>d.vsNow)), vsFixed:avg(days.map(d=>d.vsFixed)),
    forced:used.filter(p=>p.second===30).length, used:used.length,
  } : null;
  return {days,skipped,summary,requested,unmatched:quotes.size-matched};
}

function csvRows(windows:Picks, synthetic:boolean) {
  const rows=[columns];
  for (const {entry,pairs} of windows) for (const {ticker} of pairs) {
    const id=key(entry,ticker);
    // Synthetic series are stable for an exact date and ticker irrespective of
    // which other ranks survived. Blank templates never include fake prices.
    const phase=Array.from(id).reduce((a,c)=>(31*a+c.charCodeAt(0))%997,0);
    for (let s=0; s<=30; s++) {
      const prefix=id+","+s+",";
      if (!synthetic) rows.push(prefix+",,,,");
      else {
        const bid=(t:number)=>100+.04*Math.sin(phase+.13*t)+.02*Math.cos(.53*t-phase);
        const depth=Math.round(180+165*Math.sin(phase*.57+s*.16));
        rows.push(prefix+[bid(s).toFixed(2),depth,(bid(s)+.02).toFixed(2),200,(bid(s+.25)+.02).toFixed(2)].join(","));
      }
    }
  }
  return rows.join("\n");
}

export const entryTemplate = (windows:Picks) => csvRows(windows,false);
export const syntheticEntry = (windows:Picks) => parseEntryCsv(csvRows(windows,true));
