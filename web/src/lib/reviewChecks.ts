// Offline research only. No commands, requests, brokerage code or mutable application state.
export type Quote = { id: string; at: number; received: number; bid: number; ask: number }
export type Interval = 1 | 5 | 15 | 60

export function sampleWindow(tape: Quote[], start: number, seconds: number, step: Interval) {
  if (![1,5,15,60].includes(step) || !Number.isSafeInteger(start) ||
      !Number.isInteger(seconds) || seconds < 1 || seconds > 3600 || seconds % step) {
    throw Error("Use a whole number of intervals within one hour.")
  }
  // Timestamps are milliseconds since epoch. Each tape is for one symbol and venue.
  const end = start + seconds * 1000
  if (!Number.isSafeInteger(end) || tape.some(q => !Number.isSafeInteger(q.at) ||
      !Number.isSafeInteger(q.received) || q.received < q.at)) throw Error("Invalid clock")
  const events = tape.filter(q => q.at >= start && q.received < end).sort((a,b) => a.received - b.received)
  const seen = new Map<string, Quote>()
  const rows: Array<{at:number; quote:Quote|null}> = []
  let next = 0
  let latest: Quote | undefined
  for (let until = start + step*1000; until <= end; until += step*1000) {
    while (next < events.length && events[next].received < until) {
      const q = events[next++]
      if (!q.id || !Number.isFinite(q.bid) || !Number.isFinite(q.ask) ||
          q.bid <= 0 || q.ask < q.bid) throw Error("Invalid quote or clock")
      const existing = seen.get(q.id)
      if (existing && (existing.at !== q.at || existing.bid !== q.bid || existing.ask !== q.ask))
        throw Error("Conflicting event ID")
      if (existing) continue
      seen.set(q.id,q)
      if (!latest || q.at >= latest.at) latest = q
    }
    // A quote that never arrived during its time bin cannot backfill it.
    rows.push({at:until, quote:latest && latest.at >= until-step*1000 ? latest : null})
  }
  return rows
}

export function assessRank(rank:number|null, limit=50) {
  if (rank === null || !Number.isSafeInteger(rank) || rank<1) return "needs data"
  return rank <= limit ? "retain for review" : "review replacement"
}

export function unallocated(target:number, retained:number, pending:number) {
  if (![target,retained,pending].every(x => Number.isSafeInteger(x) && x >= 0))
    throw Error("Expected nonnegative amounts in cents")
  return Math.max(0,target-retained-pending)
}

export function candidates(rows:{ticker:string;eligible:boolean;score:number}[],n=20) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error("Invalid selection size")
  const unique = new Set<string>()
  for (const item of rows) {
    if (unique.has(item.ticker)) throw Error("Duplicate security")
    unique.add(item.ticker)
  }
  return rows.filter(x => x.eligible && Number.isFinite(x.score) && x.score > 0)
    .sort((a,b) => b.score-a.score || a.ticker.localeCompare(b.ticker)).slice(0,n)
}

type Report = {issuer:string; end:string; period:"quarter"|"annual"; basis:string; unit:string; seen:number}
export function comparableQuarter(estimate: Report, actual: Report, freeze:number, released:number, decision:number) {
  return [estimate.seen, freeze, released, actual.seen, decision].every(Number.isSafeInteger) &&
    estimate.seen <= freeze && freeze < released && released <= actual.seen && actual.seen <= decision &&
    estimate.period === "quarter" && actual.period === "quarter" &&
    /^\d{4}-\d{2}-\d{2}$/.test(estimate.end) &&
    Number.isFinite(Date.parse(estimate.end)) && new Date(estimate.end).toISOString().slice(0,10) === estimate.end &&
    (["issuer","end","unit","basis"] as const).every(k => !!estimate[k].trim() && estimate[k] === actual[k])
}

function assertCase(ok:boolean, reason:string) { if (!ok) throw Error(reason) }
const q1 = {id:"A",at:160,received:250,bid:99,ask:100}
const late = {id:"B",at:910,received:1300,bid:105,ask:106}
const next = {id:"C",at:2750,received:2940,bid:98,ask:99}
function session(iso:string) {
  const date = new Date(iso)
  if (!Number.isFinite(date.valueOf())) throw Error("Unknown timestamp")
  return new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",dateStyle:"short"}).format(date)
}

export const checks = [
  {id:"D01", name:"Match the fiscal quarter", run() {
    const estimate:Report={issuer:"Fixture",end:"2026-09-30",period:"quarter",basis:"GAAP",unit:"USD/share",seen:10}
    const actual={...estimate,seen:41}
    assertCase(comparableQuarter(estimate,actual,20,40,50) &&
      !comparableQuarter({...estimate,period:"annual"},actual,20,40,50) &&
      !comparableQuarter({...estimate,basis:"adjusted"},actual,20,40,50),"Estimate basis differs")
    return "The quarterly match passed. An annual forecast and a different accounting basis were excluded."
  }},
  {id:"D02", name:"Freeze the original estimate", run() {
    const estimate:Report={issuer:"Fixture",end:"2026-09-30",period:"quarter",basis:"GAAP",unit:"USD",seen:10}
    const actual={...estimate,seen:41}
    assertCase(!comparableQuarter({...estimate,seen:21},actual,20,40,50) &&
      !comparableQuarter(estimate,{...actual,seen:51},20,40,50),"An unavailable value entered the study")
    return "An estimate revised after the cutoff and results received after the decision were both excluded."
  }},
  {id:"D03", name:"Replay a late observation", run() {
    const rows=sampleWindow([next,late,q1],0,3,1)
    assertCase(rows[0].quote?.id==="A" && rows[1].quote===null && rows[2].quote?.id==="C","Future information leaked")
    return "A late price left the original second intact. The empty second stayed blank."
  }},
  {id:"D04", name:"Detect conflicting events", run() {
    const one = sampleWindow([q1,{...q1,received:280}],0,1,1)
    let conflict=false
    try { sampleWindow([q1,{...q1,bid:98}],0,1,1) } catch(e) { conflict=(e as Error).message==="Conflicting event ID" }
    assertCase(conflict && one[0].quote?.id==="A","Conflict was missed")
    return "The duplicate was harmless. A changed price with the same ID stopped the replay."
  }},
  {id:"D05", name:"Measure delay and gaps", run() {
    const events=[q1,late,next]
    const delays=events.map(q=>q.received-q.at).sort((a,b)=>a-b)
    const rows=sampleWindow(events,0,3,1)
    assertCase(rows.filter(r=>!r.quote).length===1 && delays[1]===190,"Unexpected latency or coverage")
    return "Three sample messages. Median delay 190 ms. One of three seconds lacked a timely quote."
  }},
  {id:"D06", name:"Compare New York dates", run() {
    const finish="2026-11-15T19:02:00Z",decision="2026-11-16T17:14:00Z"
    const age=(Date.parse(decision)-Date.parse(finish))/60000
    assertCase(age===1332 && session(finish)!==session(decision),"Decision dates did not match the saved example")
    return "Nov 16 example was 22 h 12 min old. Under 48 hours, but outside the same New York date."
  }},
  {id:"P01", name:"Count retained holdings", run() {
    const room = unallocated(3500000,20*175000,0)
    assertCase(room===0 && unallocated(3500000,19*175000,25000)===150000,"Retained value was ignored")
    return "A fully allocated 35% target leaves $0 for an extra name. Pending buys also consume room."
  }},
  {id:"P02", name:"Separate missing ranks", run() {
    assertCase(assessRank(null)==="needs data" && assessRank(50)==="retain for review" &&
      assessRank(51)==="review replacement","Rank boundary failed")
    return "A missing rank needs data. Rank 50 and 51 lead to different reviews."
  }},
  {id:"P04", name:"Check the selection boundary", run() {
    const all=Array.from({length:21},(_,i)=>({ticker:"T"+(i+1),eligible:i!==0,score:21-i}))
    const selected=candidates(all)
    assertCase(selected.length===20 && selected[19].ticker==="T21","Eligible candidate lost")
    return "Filtering first includes the eligible name ranked 21st. Cutting first leaves only 19."
  }},
  {id:"P05", after:"D04", name:"Review pending fills", run() {
    // Scope is a single hypothetical account. Never touch a broker or ledger.
    const events=[{id:"one",qty:2},{id:"one",qty:2},{id:"two",qty:1}]
    const filled=new Map<string,number>()
    for (const item of events) {
      if (filled.has(item.id) && filled.get(item.id)!==item.qty) throw Error("Inconsistent fill")
      filled.set(item.id,item.qty)
    }
    const open=5-[...filled.values()].reduce((a,b)=>a+b,0)
    assertCase(open===2,"Incorrect pending shares")
    return "Three of five shares accounted for after a duplicate. Two remain unresolved in the example."
  }},
]
