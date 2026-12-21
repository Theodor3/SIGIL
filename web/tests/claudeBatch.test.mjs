// Synthetic acceptance cases for the Dec 15 research batch.
// All dollar values use integer cents. No account or app integrations.
import assert from "node:assert/strict"
import test from "node:test"
import { assessRank, sampleWindow, unallocated } from "../src/lib/reviewChecks.ts"

const tape = [
  ["A",100,110,9900,10000],
  ["B",900,1100,10100,10200],
  ["C",1800,1800,10200,10300],
  ["C",1800,1900,10200,10300],
  ["D",2000,2000,10300,10400],
  ["E",2800,3200,10500,10600],
].map(([id,at,received,bid,ask])=>({id,at,received,bid,ask}))

test("closed seconds differ from last-known snapshots at a boundary and after late arrival",()=>{
  const closed = sampleWindow(tape,0,4,1)
  assert.deepEqual(closed.map(x=>x.quote?.id ?? null), ["A","C","D",null])
  assert.equal(closed[1].quote.received,1800) // retransmission cannot change first receipt
  // Independent, inclusive snapshot oracle. Each point may use a prior event.
  const times = [1000,2000,3000,4000,5000]
  const snapshots = times.map(t=>tape
    .filter(q=>q.received<=t && q.at>=t-2000)
    .sort((a,b)=>b.at-a.at)[0])
  assert.deepEqual(snapshots.map(q=>q?.id ?? null),["A","D","D","E",null])
  assert.deepEqual(snapshots.map((q,i)=>q ? times[i]-q.at : null),[900,0,1000,1200,null])
  assert.deepEqual(sampleWindow(tape.slice(0,-1),0,4,1),closed)
  assert.throws(()=>sampleWindow([...tape,{...tape[3],bid:10201}],0,4,1), /Conflicting/)
})

// One account, one buy order. Retained value already includes confirmed fills.
// Neither the unfilled sale nor duplicated execution messages add budget.
function roomForExample(fills, rank) {
  const known = new Map()
  for(const {id,qty} of fills) {
    if(!id || !Number.isSafeInteger(qty) || qty<=0) throw Error("Invalid fill")
    if(known.has(id) && known.get(id)!==qty) throw Error("Conflicting fill")
    known.set(id,qty)
  }
  const remaining = 10-[...known.values()].reduce((sum,n)=>sum+n,0)
  if(remaining<0) throw Error("Overfill")
  const headroom = unallocated(1000000,700000,remaining*10100+30000+10000)
  return {headroom,rankReview:assessRank(rank)}
}

test("a duplicated fill, retained value, pending buys and reserve are counted once",()=>{
  const fill={id:"X1",qty:2}
  assert.equal(roomForExample([fill,fill],25).headroom,179200)
  assert.deepEqual(roomForExample([fill,fill],null), {headroom:179200,rankReview:"needs data"})
  assert.throws(()=>roomForExample([fill,{id:"X1",qty:3}],25), /Conflicting/)
  assert.throws(()=>roomForExample([fill,{id:"X2",qty:9}],25), /Overfill/)
})

// Standalone test arithmetic. Each position gets the same initial cash.
// A missing or unusable exit is left open, never marked at zero.
function cashSlot(ask,bid,multiplier,perSide,exitStatus="firm") {
  const start=100000
  const units=Math.floor(start/(ask*multiplier+perSide))
  const residual=start-units*(ask*multiplier+perSide)
  if(units===0)return {status:"no entry",units,residual}
  if(exitStatus!=="firm" || !Number.isSafeInteger(bid) || bid<=0)
    return {status:"unresolved",units,residual,end:null,pnl:null}
  const end=residual+units*(bid*multiplier-perSide)
  return {status:"closed",units,residual,end,pnl:end-start}
}

test("equal cash and whole units include both sides of option fees",()=>{
  assert.deepEqual(cashSlot(10000,10200,1,0),
    {status:"closed",units:10,residual:0,end:102000,pnl:2000})
  assert.deepEqual(cashSlot(590,410,100,65),
    {status:"closed",units:1,residual:40935,end:81870,pnl:-18130})
  assert.equal(cashSlot(1000,1100,100,65).status,"no entry")
})

test("missing, stale or indicative exits stay unresolved",()=>{
  for(const [price,status] of [[null,"firm"],[410,"stale"],[410,"indicative"]])
    assert.deepEqual(cashSlot(590,price,100,65,status),
      {status:"unresolved",units:1,residual:40935,end:null,pnl:null})
})
