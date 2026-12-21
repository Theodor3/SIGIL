import test from "node:test"
import assert from "node:assert/strict"
import {assessRank, candidates, checks, comparableQuarter, sampleWindow, unallocated} from "../src/lib/reviewChecks.ts"

test("all checks run with prerequisites satisfied", () => {
  const done = new Set()
  for (const item of checks) {
    assert.ok(!done.has(item.id))
    assert.ok(!item.after || done.has(item.after))
    assert.ok(item.run().length > 0)
    done.add(item.id)
  }
  assert.equal(done.size, 10)
})

const q={id:"one",at:10,received:20,bid:51,ask:52}
test("exclusive upper boundary, late quotes and new events",()=>{
  const tape=[{...q,id:"two",at:999,received:1000},{...q,id:"three",at:2000,received:2000},q]
  assert.deepEqual(sampleWindow(tape,0,4,1).map(r=>r.quote?.id), ["one",undefined,"three",undefined])
  assert.equal(tape[0].id,"two")
  assert.equal(sampleWindow([{...q,received:1000}],0,5,5)[0].quote.id,"one")
  assert.equal(sampleWindow([{...q,received:5000}],0,5,5)[0].quote,null)
})
test("reject clock errors, bad prices, conflicts and invalid windows",()=>{
  for(const change of [{bid:53},{ask:NaN},{bid:0},{id:""},{at:NaN},{received:Infinity},{received:9},{ask:54}])
    assert.throws(()=>sampleWindow([q,{...q,...change}],0,1,1))
  for(const [seconds,step] of [[3601,1],[14,5],[3600,2],[0,60]]) assert.throws(()=>sampleWindow([],0,seconds,step))
  for(const step of [1,5,15,60]) assert.equal(sampleWindow([],0,3600,step).length,3600/step)
})
test("newest event wins despite reordered receipt",()=>{
  const tape=[q,{...q,id:"late",at:9,received:950}]
  assert.equal(sampleWindow(tape,0,1,1)[0].quote.id,"one")
})
test("invalid quarter, mismatched units, identities and missing clocks are excluded",()=>{
  const a={issuer:"ABC",end:"2026-09-30",period:"quarter",basis:"GAAP",unit:"USD/share",seen:10}
  const b={...a,seen:50}
  for(const patch of [{issuer:"DEF"},{period:"annual"},{unit:"USD"},{basis:"adjusted"},{end:"2026-06-30"},{seen:NaN}])
    assert.equal(comparableQuarter({...a,...patch},b,10,30,50),false)
  for(const patch of [{basis:""},{end:"2026-02-30"},{issuer:""}])
    assert.equal(comparableQuarter({...a,...patch},{...b,...patch},10,30,50),false)
  assert.equal(comparableQuarter(a,b,10,30,50),true)
  assert.equal(comparableQuarter(a,b,30,30,50),false)
})
test("retain capital and withhold decisions on unknowns",()=>{
  assert.equal(unallocated(30,35,10),0)
  assert.equal(unallocated(30,5,10),15)
  assert.throws(()=>unallocated(30,-5,10))
  for(const n of [0,NaN,3.1,null]) assert.equal(assessRank(n),"needs data")
})
test("selection is deterministic, eligible and unique",()=>{
  const a={ticker:"A",eligible:true,score:1}
  assert.deepEqual(candidates([{...a,ticker:"B"},a,{...a,ticker:"D",score:NaN}],1),[a])
  assert.throws(()=>candidates([a,a]))
  assert.throws(()=>candidates([a],-1))
})
