// Exercise React state transitions without a browser, server, settings or network.
import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"

const here=fileURLToPath(new URL("../",import.meta.url))
const bundle=await build({absWorkingDir:here,entryPoints:["src/review/ReviewDesk.tsx"],jsx:"automatic",
  bundle:true,write:false,platform:"node",packages:"external",format:"cjs",outfile:"test.cjs"})
const mod={exports:{}}
new Function("module","require",bundle.outputFiles.find(x=>x.path.endsWith(".cjs")).text)(mod,createRequire(import.meta.url))
const Desk=mod.exports.default
const doc={nodeType:9,addEventListener(){},removeEventListener(){},activeElement:null,body:null}
doc.defaultView={document:doc,HTMLIFrameElement:class{}}
class Element {
  constructor(name) {
    this.ownerDocument=doc
    this.tagName=this.nodeName=name.toUpperCase()
    this.nodeType=1
    this.namespaceURI="http://www.w3.org/1999/xhtml"
    this.style={}
    this.children=[]
    this.attrs={}
  }
  addEventListener(){}
  removeEventListener(){}
  setAttribute(k,v){this.attrs[k]=v}
  removeAttribute(k){delete this.attrs[k]}
  appendChild(child){this.children.push(child);child.parentNode=this}
  removeChild(child){this.children.splice(this.children.indexOf(child),1)}
  set textContent(v){this.valueText=v;this.children=[]}
  get textContent(){return (this.valueText||"")+this.children.map(c=>c.textContent).join("")}
  get props(){return this[Object.keys(this).find(k=>k.startsWith("__reactProps"))]}
}
doc.createElement=n=>new Element(n)
doc.createTextNode=v=>({nodeType:3,nodeValue:v,get textContent(){return this.nodeValue}})
const values=call=>({cash:0,one_share:2,call,call_spread:32,straddle:-544})
const quant={entry_debit_usd:values(587),scenarios:[{spot:102,iv:.25,gross_pnl_usd:values(-172.77)},{spot:102,iv:.5,gross_pnl_usd:values(101)}]}
function descendants(e){return [e,...(e.children||[]).flatMap(descendants)]}
test("Go, pause, continue, reset, prerequisites, cadence and IV controls",async t=>{
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  t.mock.timers.enable({apis:["setTimeout"]})
  globalThis.window={...doc.defaultView,setTimeout,clearTimeout}
  const el=new Element("div")
  const root=createRoot(el)
  const find=(tag,label)=>descendants(el).find(x=>x.tagName===tag&&x.textContent===label)
  const click=async label=>await act(async()=>{const button=find("BUTTON",label);assert.ok(button,label);assert.ok(!button.props.disabled);button.props.onClick()})
  const tick=async()=>await act(async()=>{t.mock.timers.tick(500)})
  try {
    await act(async()=>root.render(createElement(Desk,{quant})))
    assert.match(el.textContent,/No connection here/)
    await click("Go")
    await tick()
    await click("Pause")
    await tick()
    assert.match(el.textContent,/Paused · 1 \/ 10/)
    await click("Continue")
    for(let i=0;i<9;i++)await tick()
    assert.match(el.textContent,/Ready for review · 10 \/ 10/)
    await click("Reset")
    await click("Clear selection")
    const inputs=()=>descendants(el).filter(n=>n.tagName==="INPUT" && n.props.type==="checkbox")
    await act(async()=>inputs()[9].props.onChange({target:{checked:true}}))
    assert.deepEqual(inputs().map((n,i)=>n.props.checked?i:null).filter(i=>i!==null),[3,9])
    await click("Data plan")
    assert.match(el.textContent,/10,800/)
    await click("5s")
    assert.match(el.textContent,/2,160/)
    await click("Options lab")
    assert.match(el.textContent,/-\$172.77/)
    await click("50%")
    assert.match(el.textContent,/\$101.00/)
  } finally {
    await act(async()=>root.unmount())
    delete globalThis.window
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
  }
})
