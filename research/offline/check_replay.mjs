// Run with node check_replay.mjs PATH_TO_BUILT_HTML on our own generated fixture.
// A simulated DOM checks data, controls & SVG. Canvas layout needs visual review.
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import vm from "node:vm"

const html=readFileSync(process.argv[2],"utf8")
assert.ok(html.includes("connect-src 'none'"))
assert.doesNotMatch(html, /<script[^>]*\bsrc\s*=/i)
const raw=html.match(/<script type="application\/json" id="packet">([\s\S]*?)<\/script>/)[1]
const packet=JSON.parse(raw)
const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>m[1])
assert.equal(scripts.length,2)
const environment={navigator:{language:"en-US",userAgent:"node",platform:""}}
environment.window=environment
vm.runInNewContext(scripts[0],environment,{timeout:3000})
const lib=environment.LightweightCharts
assert.equal(lib.version(),"5.4.0")
const Time=lib.defaultHorzScaleBehavior()
const timeScale=new Time()
const epoch=Date.parse("2026-12-15T21:00:00Z")/1000
assert.equal(timeScale.key(timeScale.convertHorzItemToInternal(epoch+97)),epoch+97)

function harness(useChart){
  let timer=null,downloaded=null,candles=[],clicked=null
  const element=()=>({
    children:[],dataset:{},attrs:{},clientWidth:620,clientHeight:265,
    append(...nodes){this.children.push(...nodes)},
    replaceChildren(){this.children=[]},
    setAttribute(k,v){this.attrs[k]=v},click(){clicked=this.download},remove(){}
  })
  const e=Object.fromEntries(Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>[m[1],element()]))
  const buttons=name=>Array.from(html.matchAll(new RegExp('data-'+name+'="([0-9]+)"','g')),
    m=>({...element(),dataset:{[name]:m[1]}}))
  const steps=buttons("step"), jumps=buttons("t")
  e.packet.textContent=raw
  e.speed.value="4"
  const doc={body:element(),createElement:element,createElementNS:element,
    getElementById:k=>e[k],querySelectorAll:s=>s==="[data-step]"?steps:jumps,
    addEventListener:(k,cb)=>doc[k]=cb}
  const ctx={document:doc,Blob,addEventListener(){},setInterval(f,delay){timer={f,delay};return 1},
    clearInterval(){timer=null},setTimeout(f){f()},URL:{createObjectURL(b){downloaded=b;return "blob:mock"},revokeObjectURL(){}}}
  ctx.window=ctx
  if(useChart)ctx.LightweightCharts={
    ColorType:lib.ColorType,CrosshairMode:lib.CrosshairMode,CandlestickSeries:lib.CandlestickSeries,
    createChart:(el,opt)=>{
      assert.equal(el,e.plot)
      assert.equal(opt.localization.timeFormatter(epoch+98),"16:01:38")
      return {addSeries(kind){
        assert.equal(kind,lib.CandlestickSeries)
        return {setData(data){candles=data}}
      },timeScale(){return {setVisibleLogicalRange({from,to}){assert.ok(from<to)}}}}
    }}
  vm.runInNewContext(scripts[1],ctx,{timeout:3000})
  assert.equal(e.engine.textContent,useChart?"LIGHTWEIGHT CHARTS":"SVG FALLBACK")
  assert.equal(e.sales.textContent,"$123m")
  assert.match(e.direction.textContent,/5\.38% below/)
  e.compare.onclick()
  assert.match(e.warning.textContent,/\$145m.*1s early/)
  e.download.onclick()
  assert.equal(clicked,"FIX-synthetic-160137-1s.csv")
  e.compare.onclick()
  assert.equal(e.warning.hidden,true)
  e.plus.onclick()
  assert.equal(e.sales.textContent,"$145m")
  assert.match(e.direction.textContent,/11\.54% above/)
  e.minus.onclick()
  assert.equal(e.ledger.children.length,1)
  e.play.onclick()
  assert.equal(timer.delay,250)
  timer.f()
  assert.equal(e.clock.textContent,"16:01:38")
  e.speed.value="1"
  e.speed.onchange()
  assert.equal(timer.delay,1000)
  doc.hidden=true
  doc.visibilitychange()
  assert.equal(timer,null)
  jumps.find(x=>x.dataset.t==="85").onclick()
  assert.equal(e.price.textContent,"—")
  assert.match(e.age.textContent,/stale/)
  assert.equal(e.gapCount.textContent,5)
  if(!useChart)assert.ok(e.backup.children[0].children.length>100)
  return {ctx,e,steps,downloaded,chart:()=>candles}
}

const {ctx,e,steps,downloaded,chart}=harness(true)
harness(false)
assert.doesNotMatch(await downloaded.text(),/D02|,145,/)
assert.equal(steps.length,4)
const at=t=>t<68?null:t<98?123:145
let count=0
for(const btn of steps){
  btn.onclick()
  const step=Number(btn.dataset.step)
  for(let t=0;t<=180;t++){
    e.cursor.oninput({target:{value:String(t)}})
    assert.equal(e.sales.textContent,at(t)===null?"Unknown":"$"+at(t)+"m")
    const expected=t<68?"Waiting":t<73?"One source":t<98?"Unresolved":
      t<100?"One source":t<106?"Confirmed":"Unresolved"
    assert.equal(e.checkState.textContent,expected)
    assert.equal(e.checkValues.textContent.includes("$145m"),t>=98)
    assert.equal(e.checkValues.textContent.includes("$144m"),t>=106)
    assert.equal(e.checkReason.textContent.includes("currency"),t>=105)
    assert.equal(e.ledger.children.length, t<98?1:2)
    assert.equal(e.engine.textContent,"LIGHTWEIGHT CHARTS")
    assert.equal(chart().length,Math.floor(t/step))
    for(const [i,c] of chart().entries()){
      assert.equal(c.time,epoch+(i+1)*step)
      assert.equal(c.close,packet.windows[step].bars[i].c??undefined)
    }
    const s=ctx.replaySlice(packet,t,step)
    assert.equal(s.receipts.length,t<68?0:t<98?1:2)
    if(t>=68)assert.ok(Math.abs(s.surprise-(t<98?-70/13:150/13))<1e-12)
    else assert.equal(s.surprise,null)
    const [header,...lines]=ctx.csv(packet,s).trimEnd().split("\r\n")
    const keys=header.split(",")
    assert.equal(lines.length,Math.floor(t/step)+1)
    for(const [i,line] of lines.entries()){
      const cells=line.split(",")
      const decision=i===lines.length-1
      assert.equal(cells.length,keys.length)
      assert.equal(cells[2],decision?"decision":"bar")
      const sec=decision?t:(i+1)*step
      assert.equal(cells[3],ctx.clock(sec))
      assert.equal(cells[10],String(at(sec)??""))
      assert.equal(cells[11],sec<68?"":sec<98?"D01":"D02")
      assert.equal(cells[12],sec<68?"":sec<98?"16:01:08":"16:01:38")
      assert.equal(cells[14],String(packet.frames[sec].mid??""))
      if(!decision)assert.equal(cells.slice(-2).join(""),"")
    }
    count++
  }
}
console.log(count+" cutoff/interval pairs passed, including CSV, playback, chart data and SVG fallback.")
