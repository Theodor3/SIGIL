// Smoke-test the locally generated synthetic HTML. Uses an in-memory DOM, no browser.
import fs from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"

const doc = fs.readFileSync(process.argv[2], "utf8")
assert.ok(doc.includes("connect-src") ? doc.includes("connect-src 'none'") : doc.includes("default-src 'none'"))
assert.doesNotMatch(doc,/__LAB_PACKET__|<script[^>]+src=|https?:\/\//i)
const node=()=>({textContent:"",style:{},attrs:{},children:[],
  setAttribute(k,v){this.attrs[k]=v},append(...items){this.children.push(...items)}})
const els=Object.fromEntries(Array.from(doc.matchAll(/\bid="([^"]+)"/g),m=>[m[1],node()]))
const tabs=Array.from(doc.matchAll(/data-view="(\w+)"/g),m=>({...node(),dataset:{view:m[1]}}))
assert.equal(tabs.length,5)
els.packet.textContent=doc.match(/<script type="application\/json" id="packet">([\s\S]*?)<\/script>/)[1]
for(const id of ["large","small","size"])els[id].value=doc.match(new RegExp('<input[^>]+id="'+id+'"[^>]+value="(-?[0-9]+)"'))[1]
const document={getElementById:id=>els[id],querySelectorAll:()=>tabs,createElement:node}
vm.runInNewContext(doc.match(/<script>([\s\S]*?)<\/script>/)[1],{document},{timeout:3000})
assert.equal(els.mean.textContent,"−0.48%")
assert.equal(els.rounds.children.length,10)
for (const tab of tabs) {
  tab.onclick()
  for(const other of tabs)assert.equal(els[other.dataset.view].hidden,tab!==other)
}
for (const [id,value] of [["match","+1.80%"],["flat","+0.84%"],["stress","−0.48%"]]){
  els[id].onclick()
  assert.equal(els.mean.textContent,value)
}
let scenarios=0
for(let i=-500;i<=500;i+=25)for(let j=-500;j<=500;j+=25) {
  els.large.value=i;els.small.value=j; els.small.oninput()
  const desired=(8400+i*6+j*30)/10000
  assert.equal(parseFloat(els.mean.textContent.replace("−","-")),desired)
  if(desired===0) assert.equal(els.mean.className,"big")
  const pct=parseFloat(els.pointer.style.left)
  assert.ok(pct>=0 && pct<=100)
  scenarios++
}
const votes=["Waiting","One origin","One origin","Confirmed","One origin","One origin","Confirmed","Disputed"]
assert.equal(els.voteSteps.children.length,votes.length)
for(const [i,button] of els.voteSteps.children.entries()) {
  button.onclick()
  assert.equal(els.voteState.textContent,votes[i])
  assert.equal(els.sales.textContent,i===3?"$124m":i===6?"$145m":"—")
}
assert.equal(els.timeSteps.children.length,3)
for(const [i,b] of els.timeSteps.children.entries()){
  b.onclick()
  assert.equal(els.timeState.textContent,["Planned","Withheld","Confirmed early"][i])
}
assert.equal(els.byRow.textContent,"+0.20%")
for(let n=1;n<=12;n++){
  els.size.value=n;els.size.oninput()
  assert.equal(els.byShock.textContent,"−0.50%")
  const expected=(.5*n-2)/(n+2)
  assert.ok(Math.abs(parseFloat(els.byRow.textContent.replace("−","-"))-expected)<.00501)
}
els.restore.onclick()
assert.equal(els.byRow.textContent,"+0.20%")
console.log("All five tabs, "+scenarios+" scenarios, three presets, eight source steps, twelve cluster weights and three notice steps passed.")
