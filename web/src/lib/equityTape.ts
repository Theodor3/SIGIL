export type EquityBar = { date:string; close:number; adj:number; volume:number };
type EquityRow = { ticker:string; sector:string; receivedUtc:string; sourceUrl:string; sha256:string; bars:EquityBar[] };
export type Tape = { asOf:string; generatedUtc:string; rows:EquityRow[]; omitted:{ticker:string;reason:string}[] };
export type Range = 1 | 5 | 21 | 63 | 252;
export const MAX_TAPE_SYMBOLS = 500;
export const MAX_TAPE_BYTES = 32_000_000;
const day = (s: string) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
function instant(s:string) {
  return typeof s==="string" && day(s.slice(0,10)) && /T\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)$/.test(s) && Number.isFinite(Date.parse(s));
}
export function checkTape(value:unknown):Tape {
  const t=value as Tape;
  if(!t || !day(t.asOf) || !instant(t.generatedUtc) || !Array.isArray(t.rows) || !t.rows.length || t.rows.length>MAX_TAPE_SYMBOLS
    || !Array.isArray(t.omitted) || t.omitted.some(r=>!r||typeof r.ticker!=="string"||typeof r.reason!=="string"))
    throw Error("Use a dated snapshot with up to "+MAX_TAPE_SYMBOLS+" symbols.");
  const names=new Set<string>();
  for(const r of t.rows){
    if(!r || typeof r.ticker!=="string" || !/^[A-Z][A-Z0-9.-]{0,11}$/.test(r.ticker) || names.has(r.ticker)
      || typeof r.sector!=="string" || !r.sector.trim() || r.sector.length>60
      || !instant(r.receivedUtc) || r.receivedUtc.slice(0,10)<=t.asOf || Date.parse(r.receivedUtc)>Date.parse(t.generatedUtc)
      || typeof r.sha256!=="string" || !/^[0-9a-f]{64}$/i.test(r.sha256)
      || typeof r.sourceUrl!=="string" || !r.sourceUrl.startsWith("https://query1.finance.yahoo.com/v8/finance/chart/"+r.ticker+"?")
      || !Array.isArray(r.bars) || r.bars.length!==253 || r.bars[252]?.date!==t.asOf)
      throw Error("Symbol, receipt or date coverage failed validation.");
    names.add(r.ticker);
    r.bars.forEach((b,i)=>{
      if(!b||!day(b.date)||b.date!==t.rows[0].bars[i].date||(i && (b.date<=r.bars[i-1].date||Date.parse(b.date)-Date.parse(r.bars[i-1].date)>4*86400000))
        || !Number.isFinite(b.adj)||b.adj<=0||!Number.isFinite(b.close)||b.close<=0||!Number.isSafeInteger(b.volume)||b.volume<=0)
        throw Error("Prices and volumes must be positive and all trading dates must align.");
    });
  }
  for(const omitted of t.omitted){
    if(!omitted.ticker.trim() || !omitted.reason.trim() || names.has(omitted.ticker))
      throw Error("Omitted symbols must be unique and separate from loaded prices.");
    names.add(omitted.ticker);
  }
  return t;
}
export function performanceOf(r:EquityRow,n:Range){
  const bars=r.bars, last=bars[252];
  const dollars=bars.slice(-20).map(b=>b.close*b.volume).sort((a,b)=>a-b);
  const median=(dollars[9]+dollars[10])/2;
  const prior=bars.slice(-21,-1).reduce((total,b)=>total+b.volume,0)/20;
  return { ...r, change:last.adj/bars[252-n].adj-1, median, relative:last.volume/prior, last };
}
export function tileColor(change:number,days:Range) {
  const level=Math.min(4,Math.floor(Math.abs(change)/(.0075*Math.sqrt(days)))+1);
  return ["#a83346","#8c3648","#703449","#4e3543","#32414a","#214b45","#185f51","#08735c","#00836a"][4+Math.sign(change)*level];
}
