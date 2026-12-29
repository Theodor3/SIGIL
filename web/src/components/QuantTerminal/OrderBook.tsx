import { useEffect, useMemo, useRef, useState } from "react";
import { bookMetrics, parseBookCsv, sweep, syntheticBook, type BookEvent, type Side } from "./book";
import { count, pct, signed } from "./scenario";
import PressureStudy from "./PressureStudy";

type Tape = {events: BookEvent[]; label:string};
export type SweepCost = {source:string; event:number; time:string; size:number; bps:number};
type CostControls = {apply:(cost:SweepCost)=>void; expire:()=>void; note:string};
const quote = (p:number) => p.toFixed(Math.max(2,Math.min(8,(String(p).split(".")[1]||"").length)));

function Ladder({event}:{event:BookEvent}){
  const peak = Math.max(...event.bids.concat(event.asks).map(l=>l.size));
  return <div className="qt-ladder" role="table" aria-label="Displayed depth">
    <div className="qt-depth qt-label" role="row">
      {["Size","Bid","Ask","Size"].map((s,i)=><span key={i} role="columnheader">{s}</span>)}
    </div>
    {event.bids.map((bid,i)=>{
      const ask=event.asks[i];
      return <div className="qt-depth" key={i} role="row">
        <span role="cell"><i style={{width:bid.size/peak*100+"%"}}/>{count(bid.size)}</span>
        <span role="cell" className="qt-up">{quote(bid.price)}</span>
        <span role="cell" className="qt-down">{quote(ask.price)}</span>
        <span role="cell"><i style={{width:ask.size/peak*100+"%"}}/>{count(ask.size)}</span>
      </div>;
    })}
  </div>;
}

function Prints({events,index}:{events:BookEvent[];index:number}){
  const trades=events.slice(0,index+1).filter(e=>e.trade).slice(-8).reverse();
  return <div className="qt-prints">
    <div className="qt-label"><span>Time</span><span>Side</span><span>Price</span><span>Size</span></div>
    {trades.map(({time,trade},i)=>trade&&<div key={i} className={trade.side==="buy"?"qt-up":"qt-down"}>
      <span>{time}</span><span>{trade.side}</span><span>{trade.price.toFixed(4)}</span><span>{count(trade.size)}</span>
    </div>)}
    {!trades.length&&<p>No signed trades through this event.</p>}
  </div>;
}

function Pressure({events,index}:{events:BookEvent[];index:number}){
  const n=60;
  const points=events.slice(Math.max(0,index-n+1),index+1);
  return <div className="qt-pressure" role="img" aria-label="Top queue imbalance, last 60 visible events">
    {points.map((e,i)=>{
      const a=e.asks[0].size,b=e.bids[0].size,imb=(b-a)/(a+b);
      return <i key={i} style={{left:(i+n-points.length)*100/n+"%",height:Math.abs(imb)*50+"%",
        ...(imb>=0?{bottom:"50%",background:"var(--up)"}:{top:"50%",background:"var(--down)"})}}/>;
    })}
  </div>;
}

function Impact({event,apply,expire,note,source,index}:CostControls & {event:BookEvent;source:string;index:number}){
  const [side, setSide]=useState<Side>("buy");
  const [amount,setAmount]=useState("1000");
  const size=Number(amount);
  const valid=Number.isInteger(size)&&size>0&&size<=1e9;
  const fill=valid?sweep(event,side,size):null;
  const other=valid?sweep(event,side==="buy"?"sell":"buy",size):null;
  const cost=fill&&other&&!fill.remaining&&!other.remaining?Math.ceil(fill.slippageBps+other.slippageBps-1e-8):null;
  return <div className="qt-impact">
    <div className="qt-row"><h3>Walk the book</h3>
      <div className="qt-switch">{(["buy","sell"] as const).map(s=><button type="button" key={s}
        aria-pressed={s===side} onClick={()=>setSide(s)}>{s==="buy"?"Buy":"Sell"}</button>)}</div></div>
    <label className="qt-row">Hypothetical shares<input type="number" step={1} min={1} max={1e9}
      value={amount} onChange={e=>{expire();setAmount(e.target.value)}}/></label>
    {fill?<><div className="qt-pairs">
      <div><small>Visible shares</small><b>{count(fill.filled)} / {count(size)}</b></div>
      <div><small>Filled VWAP</small><b>{fill.average.toFixed(4)}</b></div>
      <div><small>vs midpoint</small><b>{fill.slippageBps.toFixed(2)} bp</b></div>
    </div>
    {fill.remaining>0?<p className="qt-warning" role="status">{count(fill.remaining)} shares beyond displayed depth. VWAP covers the visible portion only.</p>:
      <p>{fill.levels} {fill.levels===1?"level":"levels"} consumed. No replenishment, fees or latency.</p>}
    {cost!==null&&cost<=10000?<button className="qt-text" type="button" onClick={()=>apply({source,event:index+1,time:event.time,size,bps:cost})}>Use {cost} bp two-way cost in model →</button>:
      <p>Full two-way cost unavailable at this size.</p>}
    </>:<p role="alert">Enter 1 to 1,000,000,000 whole shares.</p>}
    {note&&<p className="qt-warning" role="status">{note}</p>}
  </div>;
}

export default function OrderBook({spot,apply,expire,note}:CostControls & {spot:number}){
  const demo=useMemo(()=>syntheticBook(spot),[spot]);
  const [local,setLocal]=useState<Tape|null>(null);
  const events=local?.events??demo;
  const [index,setIndex]=useState(112);
  const [playing,setPlaying]=useState(false);
  const [prints,setPrints]=useState(false);
  const [error,setError]=useState("");
  const upload=useRef(0);
  const event=events[index];
  const m=bookMetrics(events,index);
  useEffect(()=>{
    if(!playing)return;
    if(index>=events.length-1){setPlaying(false);return}
    const timer=setTimeout(()=>setIndex(index+1),170);
    return ()=>clearTimeout(timer);
  },[index,playing,events]);
  function seek(i:number){expire();setPlaying(false);setIndex(i)}
  function change(data:Tape|null){
    upload.current++;
    setLocal(data);seek(data?0:112);setError("");setPrints(false);
  }
  async function load(file:File){
    setPlaying(false);
    const id=++upload.current;
    try{
      if(file.size>2_000_000)throw Error("Use a file up to 2 MB.");
      const rows=parseBookCsv(await file.text());
      if(id===upload.current)change({events:rows,label:file.name});
    }catch(e){if(id===upload.current)setError(e instanceof Error?e.message:"Cannot read CSV.")}
  }
  return <><section className="qt-panel qt-book" aria-label="Microstructure">
    <div className="qt-row"><h2>Microstructure</h2>
      <span className="qt-badge">{local?"CSV · Top only":"Synthetic · L2"}</span></div>
    {local?<p className="qt-file">{local.label} · Independent USD tape</p>:<p>Simulated USD share book starting at {"$"+spot.toFixed(2)}.</p>}
    <div className="qt-row qt-transport">
      <button type="button" aria-label="Previous event" disabled={!index} onClick={()=>seek(index-1)}>‹</button>
      <button type="button" disabled={events.length===1} onClick={()=>{
        if(!playing)expire();
        if(index===events.length-1)setIndex(0);
        setPlaying(!playing);
      }}>{playing?"Pause":index===events.length-1?"Replay":"Play"}</button>
      <button type="button" aria-label="Next event" disabled={index===events.length-1} onClick={()=>seek(index+1)}>›</button>
      <span className="qt-mono">{index+1} / {events.length}</span>
    </div>
    <input aria-label="Book event" type="range" min={0} max={events.length-1} value={index}
      onChange={e=>seek(+e.target.value)}/>
    <div className="qt-row qt-event"><span>{event.time}</span><b>{event.trade?.side??event.kind}</b></div>
    <div className="qt-row">
      <div className="qt-switch"><button type="button" aria-pressed={!prints} onClick={()=>setPrints(false)}>Depth</button>
        <button type="button" aria-pressed={prints} onClick={()=>setPrints(true)}>Prints</button></div>
      <span>Spread <strong>{m.spreadBps.toFixed(2)} bp</strong></span>
    </div>
    {prints?<Prints events={events} index={index}/>:<Ladder event={event}/>}
    <div className="qt-row"><h3>Queue imbalance</h3>
      <b className={m.imbalance<0?"qt-down":"qt-up"}>{signed(100*m.imbalance)}%</b></div>
    <Pressure events={events} index={index}/>
    <div className="qt-pairs">
      <div><small>Microprice</small><b>{m.microprice.toFixed(4)}</b></div>
      <div><small>OFI · 20</small><b>{signed(m.ofi,0)}</b></div>
      <div><small>VPIN proxy</small><b>{pct(m.vpin)}</b></div>
      <div><small>Markout · 5</small><b>{m.markoutBps===null?"—":signed(m.markoutBps)+" bp"}</b></div>
      <div><small>Prints scored</small><b>{m.markoutCount}</b></div>
      <div><small>Recovery</small><b>{m.recoveryEvents===null?"—":m.recoveryEvents+" events"}</b></div>
    </div>
    <Impact event={event} source={local?.label??"Synthetic"} index={index} note={note}
      expire={expire} apply={cost=>{setPlaying(false);apply(cost)}}/>
    <details><summary>Load quotes · CSV</summary>
      <p>One USD stock, up to 5,000 rows in time order. Use <code>time,bid,bidSize,ask,askSize</code>. Optional <code>side,price,size</code> gives a buy or sell aggressor print before the quote. Use HH:MM:SS.sss, UTC ending in Z or numeric times. Files stay local.</p>
      <input type="file" accept=".csv,text/csv" aria-label="Import quotes" onChange={e=>{
        const file=e.target.files?.[0];e.target.value="";if(file)void load(file);
      }}/>
      {error&&<p role="alert">{error} Previous tape retained.</p>}
      {local&&<button type="button" onClick={()=>change(null)}>Restore synthetic book</button>}
    </details>
    <details><summary>How to read this book</summary>
      <p>Green bars show heavier bids at the best quotes. Microprice weights each price by the opposite queue. OFI measures net bid additions less net ask additions over up to 20 quote changes, accounting for repricing.</p>
      <p>VPIN proxy averages absolute buy/sell imbalance in five completed 500-share buckets. Markout measures the signed return from each aggressor price to mid five events later, using up to 20 matured prints. Recovery counts events until the previous spread returns after its last widening. Dashes mark missing or pending evidence.</p>
      <p>Two-way cost sums both displayed sweeps against the same midpoint, rounded up to whole basis points. This is a static cost assumption. Queue position, actual fills and hidden orders are unknown.</p>
    </details>
  </section>
  <PressureStudy events={events} index={index} imported={!!local} seek={seek}/>
  </>;
}
