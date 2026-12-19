"use strict"
function replaySlice(packet, second, step) {
  const frame = packet.frames[second]
  const windowData = packet.windows[step]
  if (!frame || frame.t !== second || !windowData) throw Error("Unknown cutoff")
  const receipts = packet.reports.filter(d=>d.received <= second*1000)
  const bars = windowData.bars.filter(b=>b.t <= second)
  const surprise = frame.sales===null ? null : 100*(frame.sales-packet.estimate)/packet.estimate
  const gaps = bars.filter(b=>!b.n).length
  const late = windowData.late.filter(t=>t<=second*1000).length
  return {frame,bars,receipts,surprise,gaps,late,step}
}

function clock(t) {
  const ms=Math.round(t*1000)
  return "16:"+String(Math.floor(ms/60000)).padStart(2,"0")+":"+String(Math.floor(ms/1000)%60).padStart(2,"0")+
    (ms%1000?"."+String(ms%1000).padStart(3,"0"):"")
}

function csv(packet,state){
  const columns = ["synthetic","symbol","row_type","as_of_ET","bar_seconds","open","high","low","close",
    "messages_in_bar","sales_known_m","report_known","report_first_received_ET","forecast_m","mid","age_ms",
    "late_by_decision","empty_by_decision"]
  const {frame,bars,step,gaps,late}=state
  // Keep decision-only fields on their own line, away from historical bar features.
  const line=(r,b)=>["true",packet.symbol,b?"bar":"decision",clock(r.t),step,b?.o,b?.h,b?.l,b?.c,b?.n,
    r.sales,r.doc,r.report_ms===null?null:clock(r.report_ms/1000),packet.estimate,r.mid,r.age,
    b?null:late,b?null:gaps].join(",")
  return [columns.join(","),...bars.map(b=>line(packet.frames[b.t],b)),line(frame,null)].join("\r\n")+"\r\n"
}

function mountReplay(packet){
  const byId=id=>document.getElementById(id)
  const put=(id,text)=>{byId(id).textContent=text}
  let second=97, step=1, timer=null, compare=false, chart=null, candles=null
  const base=Date.parse("2026-12-15T21:00:00Z")/1000
  const fmtTime=t=>clock(t-base)
  const labels=(sales)=>"$"+sales+"m"
  const field=(amount)=>amount===null?"—":"$"+amount.toFixed(2)
  const enc=(tag,txt)=>{const x=document.createElement(tag);x.textContent=txt;return x}
  const control=(selector,value,attr)=>document.querySelectorAll(selector).forEach(b=>b.setAttribute("aria-pressed",String(Number(b.dataset[attr])===value)))
  const ups="#8ae7c1", downs="#ffab7e"
  function initChart(){
    const L=window.LightweightCharts
    if(!L)return
    chart=L.createChart(byId("plot"),{
      autoSize:true, layout:{background:{type:L.ColorType.Solid,color:"#101e29"},textColor:"#b2c8d4",fontSize:11,attributionLogo:true},
      localization:{timeFormatter:fmtTime},
      grid:{vertLines:{color:"#1a2b38"},horzLines:{color:"#253946"}},
      rightPriceScale:{borderVisible:false,scaleMargins:{top:.09,bottom:.12}},
      timeScale:{timeVisible:true,secondsVisible:true,borderVisible:false,tickMarkFormatter:fmtTime,minBarSpacing:1},
      handleScale:false,handleScroll:false,crosshair:{mode:L.CrosshairMode.Normal}
    })
    candles=chart.addSeries(L.CandlestickSeries,{upColor:ups,downColor:downs,borderVisible:false,
      wickUpColor:ups,wickDownColor:downs,priceLineVisible:false,lastValueVisible:false})
  }
  function switchChart(){
    if(chart){try{chart.remove()}catch{}}
    candles=null;chart=null
    byId("plot").hidden=true;byId("backup").hidden=false
  }
  function svgChart(bars) {
    const host=byId("backup"), ns="http://www.w3.org/2000/svg"
    host.replaceChildren()
    const valid=bars.filter(b=>b.n)
    if(!valid.length)return
    const add=(tag,attrs,root,txt)=>{
      const el=document.createElementNS(ns,tag)
      for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v))
      if(txt!==undefined)el.textContent=txt
      root.append(el);return el
    }
    const w=Math.max(host.clientWidth||500,260),h=host.clientHeight||245
    const svg=add("svg",{viewBox:"0 0 "+w+" "+h},host)
    const min=Math.min(...valid.map(b=>b.l))-.02,max=Math.max(...valid.map(b=>b.h))+.02
    const y=v=>12+(max-v)/(max-min)*(h-40)
    const stride=(w-65)/Math.max(bars.length,12)
    for(let i=0;i<=4;i++){
      const v=min+(max-min)*i/4
      add("line",{x1:4,x2:w-60,y1:y(v),y2:y(v),stroke:"#29404f"},svg)
      add("text",{x:w-55,y:y(v)+4,fill:"#b2c8d4","font-size":11},svg,v.toFixed(2))
    }
    bars.forEach((b,i)=>{
      const x=5+stride*(i+.5)
      if(i%Math.max(1,Math.ceil(65/stride))===0)
        add("text",{x:Math.max(0,x-19),y:h-5,fill:"#b2c8d4","font-size":10},svg,clock(b.t))
      if(!b.n)return
      const color=b.c>=b.o?ups:downs,width=Math.max(1,stride*.72)
      add("line",{x1:x,x2:x,y1:y(b.h),y2:y(b.l),stroke:color},svg)
      add("rect",{x:x-width/2,y:y(Math.max(b.c,b.o)),width,height:Math.max(1,Math.abs(y(b.c)-y(b.o))),fill:color},svg)
    })
  }
  function render(){
    const state=replaySlice(packet,second,step)
    const {frame,bars,surprise,receipts,gaps,late}=state
    byId("cursor").value=String(second)
    byId("cursor").setAttribute("aria-valuetext",clock(second)+" Eastern")
    put("clock",clock(second))
    put("price",field(frame.mid))
    put("age",frame.age===null?"Waiting for a quote":frame.mid===null?"Quote stale · last event "+(frame.age/1000).toFixed(2)+"s ago":"Bid–ask midpoint · "+frame.age+" ms old")
    put("version",!receipts.length?"WAITING":receipts.length===1?"ORIGINAL":"CORRECTED")
    put("sales",frame.sales===null?"Unknown":labels(frame.sales))
    const check=packet.agreement[second]
    const [status,reason,style]={
      unavailable:["Waiting","No matching report has arrived.","subtle"],
      single:["One source","Only one feed has the newest revision. Wait for another source.","subtle"],
      disagreement:["Unresolved",check.conflict?
        "Feed B changed the value under the same record ID. Its earlier confirmation is now in doubt.":
        "The same revision has two values. Keep both and flag the mismatch.","down"],
      confirmed:["Confirmed","Two feeds agree on the newest revision. Earlier decisions stay unchanged.","up"]
    }[check.state]
    put("checkState",status)
    byId("checkState").className=style
    put("checkReason",reason+(check.excluded?" One currency mismatch excluded.":""))
    put("checkValues",check.revision?"v"+check.revision+"   "+check.votes.map(([s,v])=>s+" "+labels(v)).join("  /  "):"")
    const direction=byId("direction")
    direction.className=surprise===null?"subtle":surprise<0?"down":"up"
    direction.textContent=surprise===null?"No result received":Math.abs(surprise).toFixed(2)+"% "+(surprise<0?"below forecast":surprise>0?"above forecast":"difference")
    const recent=receipts.at(-1)
    put("explain",!recent?"Publication alone cannot prove receipt.":"Published "+clock(recent.published/1000)+" · seen "+(recent.received-recent.published)/1000+"s later")
    const ledger=byId("ledger")
    ledger.replaceChildren()
    if(!receipts.length)ledger.append(enc("li","No usable disclosure yet."))
    for (const d of receipts){
      const line=enc("li","")
      line.append(enc("time",clock(d.received/1000)),enc("span",d===receipts[0]?"First report":"Correction"),enc("b",labels(d.sales)))
      ledger.append(line)
    }
    const latest=packet.reports.at(-1)
    byId("warning").hidden=!compare
    byId("compare").setAttribute("aria-pressed",String(compare))
    put("compare",compare?"Hide look-ahead example":"Show the look-ahead error")
    put("warning",!compare?"":!latest?"No report in this sample.":second*1000<latest.received?
      "Hindsight only. Using "+labels(latest.sales)+" here would reveal the final figure "+(latest.received/1000-second)+"s early. The replay and CSV still use only known values.":
      "The correction is now available. Earlier decisions must still use the records available at the time.")
    put("messageCount",frame.messages);put("duplicateCount",frame.duplicates);put("badCount",frame.invalid)
    put("lateCount",late);put("gapCount",gaps);put("play",timer!==null?"Pause":second===packet.seconds?"Replay":"Play")
    byId("minus").disabled=second===0;byId("plus").disabled=second===packet.seconds
    control("[data-step]",step,"step");control("[data-t]",second,"t")
    byId("empty").hidden=bars.length>gaps
    put("empty",bars.length?"No valid candle yet":"Waiting for the first "+step+"s close")
    put("chartNote",bars.length?bars.length+" closed bars · "+gaps+" empty · through "+clock(bars.at(-1).t):"Midpoint candles · closed intervals only")
    if(candles){
      try{
        candles.setData(bars.map(b=>b.n?{time:base+b.t,open:b.o,high:b.h,low:b.l,close:b.c}:{time:base+b.t}))
        if(bars.length)chart.timeScale().setVisibleLogicalRange({from:Math.min(-.7,bars.length-12),to:bars.length-.3})
      }catch{switchChart()}
    }
    if(!candles)svgChart(bars)
    put("engine",candles?"LIGHTWEIGHT CHARTS":"SVG FALLBACK")
  }
  const stop=()=>{if(timer!==null)window.clearInterval(timer);timer=null}
  const seek=t=>{stop();second=Math.min(packet.seconds,Math.max(0,t));render()}
  function start(){
    if(second===packet.seconds)second=0
    timer=window.setInterval(()=>{second++;if(second>=packet.seconds)stop();render()},1000/Number(byId("speed").value))
    render()
  }
  byId("play").onclick=()=>{if(timer!==null){stop();render()}else start()}
  byId("speed").onchange=()=>{if(timer!==null){stop();start()}}
  byId("cursor").oninput=e=>seek(Number(e.target.value))
  byId("minus").onclick=()=>seek(second-1);byId("plus").onclick=()=>seek(second+1)
  byId("compare").onclick=()=>{compare=!compare;render()}
  document.querySelectorAll("[data-step]").forEach(b=>b.onclick=()=>{step=Number(b.dataset.step);render()})
  document.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>seek(Number(b.dataset.t)))
  document.addEventListener("visibilitychange",()=>{if(document.hidden){stop();render()}})
  window.addEventListener("resize",()=>{if(!candles)render()})
  byId("download").onclick=()=>{
    const content=csv(packet,replaySlice(packet,second,step))
    const url=URL.createObjectURL(new Blob([content],{type:"text/csv;charset=utf-8"}))
    const a=enc("a","");a.href=url;a.download="FIX-synthetic-"+clock(second).replaceAll(":","")+"-"+step+"s.csv"
    document.body.append(a);a.click();a.remove()
    window.setTimeout(()=>URL.revokeObjectURL(url),4000)
  }
  put("duck",packet.duckdb)
  try{initChart()}catch{switchChart()}
  if(!candles)switchChart()
  render()
}

mountReplay(JSON.parse(document.getElementById("packet").textContent))
