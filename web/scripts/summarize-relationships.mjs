// Rebuild the published chart from the exact local study panel. Never emit prices.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readPanel } from "../src/lib/relationshipData.ts";
import { pair, scan } from "../src/lib/relationshipMath.ts";
import { stress } from "../src/lib/relationshipNull.ts";

const raw=readFileSync(process.argv[2]);
assert.equal(createHash("sha256").update(raw).digest("hex"),
  "f8be6b46debe795a44d169bab4a84deb66a546e8837b36f07ca928e7151a4705","Study input differs");
const panel=readPanel(JSON.parse(raw));
const split=1610, limit=20;
const all=panel.symbols.flatMap((_,i)=>scan(panel,i,limit,split).filter(m=>m.peer>i));
assert.equal(all.length,741);
assert.ok(all.every(m=>Number.isFinite(m.train.r)&&Number.isFinite(m.test.r)));
const round=x=>Number(x.toFixed(6));
function stats(period){
  const values=all.map(m=>Math.abs(m[period].r)).sort((a,b)=>a-b);
  const counts=[0,0,0,0,0];
  for(const v of values)counts[Math.min(4,Math.floor(v*20))]++;
  return {median:round(values[(values.length-1)/2]),counts};
}
const a=panel.symbols.indexOf("XOM"), b=panel.symbols.indexOf("CVX");
const matches=scan(panel,a,limit,split), selected=matches.find(m=>m.peer===b);
const {cutoff,shifts}=stress(panel,a,split,limit,matches);
assert.ok(cutoff!==null);
const passed=matches.filter(m=>m.test.r*m.train.r>0&&Math.abs(m.test.r)>cutoff).length;
const describe=s=>({r:round(s.r),cov:round(s.cov),n:s.n});
const summary={
  study:"MARKET-LEAD-LAG-001", pairs:all.length, limit,
  train:stats("train"), later:stats("test"),
  retained:all.filter(m=>m.train.r*m.test.r>0).length,
  reversed:all.filter(m=>m.train.r*m.test.r<0).length,
  xom:{lag:selected.lag,train:describe(selected.train),later:describe(selected.test),
    same:describe(pair(panel,a,b,0,split)),passed,peers:matches.length,shifts,cutoff:round(cutoff)}
};
if(process.argv.includes("--check")){
  assert.deepEqual(summary,JSON.parse(readFileSync(new URL("../src/components/Relationships/study.json",import.meta.url))));
  console.log("Verified the aggregate study against all 741 pairs.");
}else console.log(JSON.stringify(summary,null,2));
