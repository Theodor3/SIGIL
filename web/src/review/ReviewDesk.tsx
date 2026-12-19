import { useEffect, useState } from "react"
import PrivatePortfolios, { type ReviewSnapshot } from "../components/PrivatePortfolios"
import { checks } from "../lib/reviewChecks"
import "./review.css"

const strategies = {
  cash:"Stay in cash", one_share:"One share", call:"$100 call", call_spread:"$100 / 105 call spread", straddle:"$100 straddle"
}
type Position = keyof typeof strategies
type Amounts = Record<Position,number>
export type Packet = { saved?:ReviewSnapshot; quant:{
  entry_debit_usd:Amounts; scenarios:{spot:number;iv:number;gross_pnl_usd:Amounts}[]
}}
const usd = (n:number) => n.toLocaleString("en-US",{style:"currency",currency:"USD"})
const number = (n:number) => n.toLocaleString("en-US")
const tabs = ["Work queue","Data plan","Options lab"]
type Status = "Ready" | "Running" | "Paused" | "Review" | "Blocked"

function Work() {
  const [ids, select] = useState(checks.map(c=>c.id))
  const [results, setResults] = useState<Record<string,string>>({})
  const [status, setStatus] = useState<Status>("Ready")
  const [error,setError]=useState("")
  const queue=checks.filter(c=>ids.includes(c.id))
  const pending=queue.find(c=>!results[c.id])
  const total=Object.keys(results).length
  const running=status==="Running", locked=status!=="Ready"
  function toggle(id:string, enabled:boolean) {
    const next=new Set(ids)
    if(enabled) {
      next.add(id)
      const before=checks.find(c=>c.id===id)?.after
      if(before)next.add(before)
    } else {
      next.delete(id)
      checks.filter(c=>c.after===id).forEach(c=>next.delete(c.id))
    }
    select([...next])
  }
  useEffect(()=>{
    if(!running)return
    if(!pending){ setStatus("Review"); return }
    const timer=window.setTimeout(()=>{
      try {
        if(pending.after && !results[pending.after])throw Error("Missing "+pending.after)
        const result=pending.run()
        setResults({...results,[pending.id]:result})
      } catch(e){
        setError(pending.id+" stopped. "+String(e))
        setStatus("Blocked")
      }
    },480)
    return ()=>window.clearTimeout(timer)
  },[running,pending,results])
  return <section className="module">
    <div className="row"><div><h2>Run the evidence checks</h2>
      <p>Ten small tests on examples in this file. Go runs the selection once. Pause stops before the next check.</p></div>
      <div className="actions">
        <button className="primary" disabled={!queue.length || status==="Review" || status==="Blocked"} onClick={()=>setStatus(running?"Paused":"Running")}>{running?"Pause":status==="Paused"?"Continue":"Go"}</button>
        <button disabled={running} onClick={()=>{setResults({}); setError(""); setStatus("Ready")}}>Reset</button>
      </div>
    </div>
    <div className="meter"><div style={{width:(100*total/(ids.length||1))+"%"}} /></div>
    <div className="row"><b role="status">{error || (status==="Review"?"Ready for review":status)} · {total} / {ids.length}</b>
    <button className="plain" disabled={locked} onClick={()=>select(ids.length===checks.length?[]:checks.map(c=>c.id))}>{ids.length===checks.length?"Clear selection":"Select all"}</button></div>
    {checks.map(c=><label className="task" key={c.id}>
      <input type="checkbox" checked={ids.includes(c.id)} disabled={locked} onChange={e=>toggle(c.id,e.target.checked)}/>
      <code>{c.id}</code><span>{c.name}</span>
      <small className={results[c.id]?"good":""}>{results[c.id] || (!ids.includes(c.id)?"Skipped":pending===c && running?"Checking…": c.after?"Requires "+c.after:"Queued")}</small>
    </label>)}
    <p>These checks run in the browser. They cannot control the PC, change an account, or launch another agent. Reset clears this batch.</p>
  </section>
}

function Feeds() {
  const [step,setStep]=useState(1)
  const [minutes,setMinutes]=useState(60)
  const rows=3*minutes*60/step
  return <section className="module">
    <div className="row"><div><h2>One hour around earnings</h2><p>Proposed for December 17, 2026 · 3:55–4:55 pm New York time · Unscheduled</p></div>
    <code>NO LIVE FEEDS</code></div>
    <div className="triplet">
      <section><code>NKE  /  4:15 PM</code><h3>Expected release</h3><p>Record when the issuer publishes the results and when Sigil first sees them.</p></section>
      <section><code>MU  /  4:30 PM</code><h3>Conference call</h3><p>Find the actual release separately. Mark any missed part of the reaction window.</p></section>
      <section><code>SPY  /  SAME WINDOW</code><h3>Market comparison</h3><p>Use a matching stock feed and clock. Missing coverage stays blank.</p></section>
    </div>
    <div className="row"><h3>Alpaca sampling interval</h3><div className="actions">{[1,5,15,60].map(t=><button key={t} aria-pressed={t===step} onClick={()=>setStep(t)}>{t}s</button>)}</div></div>
    <label>Window length · {minutes} minutes <input type="range" min="5" max="60" step="5" value={minutes} onChange={e=>setMinutes(+e.target.value)}/></label>
    <div className="triplet">
      <section><code>MAXIMUM SLOTS</code><strong>{number(rows)}</strong><p>Three symbols. No promise of a fresh quote in each slot.</p></section>
      <section><code>SNAPSHOT SIZE</code><strong>{number(Math.round(rows*128/1000))} kB</strong><p>Estimate at 128 bytes per row. Excludes raw messages, indexes and copies.</p></section>
      <section><code>FMP CHECKS</code><strong>{minutes*2} requests</strong><p>Two stocks once per minute if allowed. A separate quote check from Alpaca.</p></section>
    </div>
    <h3>Keep each clock visible</h3>
    <p>FMP Starter supports annual estimates. Keep those in the private company view. Compare like prices only, with the same session, type and timestamp. Never average the feeds.</p>
    <p>Alpaca can stream events. Sample them at the selected interval. Preserve which exchange was covered. Indicative option prices cannot establish a fill.</p>
    <p>For a quarterly surprise, first obtain an independently sourced quarterly forecast recorded before release. Reject missing inputs. The first trial measures data quality only.</p>
  </section>
}

function Options({quant}:Pick<Packet,"quant">) {
  const [spot,price]=useState(102)
  const [iv,vol]=useState(.25)
  const pnl=quant.scenarios.find(r=>r.spot===spot && r.iv===iv)?.gross_pnl_usd
  if(!pnl)return <p>Scenario unavailable</p>
  const keys=Object.keys(strategies) as Position[]
  const peak=Math.max(1,...keys.map(k=>Math.abs(pnl[k])))
  return <section className="module">
    <h2>What if the stock moves up and the call loses?</h2>
    <p>QuantLib 1.44 · Fictional stock starts at $100 with 50% implied volatility. Choose a price and expected volatility for the next day.</p>
    <div className="row"><h3>Next-day share price</h3><div className="actions">{[90,95,100,102,105,110].map(x=><button key={x} aria-pressed={x===spot} onClick={()=>price(x)}>${x}</button>)}</div></div>
    <div className="row"><h3>Next-day implied volatility</h3><div className="actions">{[.25,.50,.75].map(x=><button key={x} aria-pressed={x===iv} onClick={()=>vol(x)}>{x*100}%</button>)}</div></div>
    <div className="pnl"><span>Position</span><span>Initial cost</span><span className="scale">Loss ← $0 → Gain</span><span>Gross P&amp;L</span></div>
    {keys.map(k=><div className="pnl" key={k}><b>{strategies[k]}</b><span>{usd(quant.entry_debit_usd[k])}</span>
      <span className="scale graph"><i style={{width:(Math.abs(pnl[k])/peak*48)+"%",left:(50+Math.min(0,pnl[k])/peak*48)+"%",background:pnl[k]<0?"#ffac83":"#7be4c1"}}/></span>
      <b className={pnl[k]<0?"loss":"good"}>{usd(pnl[k])}</b></div>)}
    <p aria-live="polite">At {usd(spot)} and {iv*100}% volatility, the call changes by {usd(pnl.call)} and one share changes by {usd(pnl.one_share)}. Position sizes differ. These dollar amounts cannot rank the strategies.</p>
    <p>Thirty days at entry, 4% annual continuous rate, no dividends. European contracts, 100 shares per contract. No bid–ask costs, fees, early exercise or assignment. A model mark may differ from a tradable price.</p>
  </section>
}

export default function ReviewDesk({saved,quant}:Packet) {
  const [active,activate]=useState(0)
  return <main>
    <header className="brand"><div><b>◩ &nbsp; SIGIL</b><code>PRIVATE RESEARCH &nbsp; / &nbsp; 01</code></div><button onClick={()=>window.print()}>Print view</button></header>
    <h1>Research desk</h1><p className="subtitle">Offline review · No account connections, orders or background jobs. Refreshing this page clears your session.</p>
    <PrivatePortfolios saved={saved}/>
    <nav aria-label="Review sections">{tabs.map((t,i)=><button key={t} aria-pressed={active===i} onClick={()=>activate(i)}>{t}</button>)}</nav>
    <div hidden={active!==0}><Work/></div>
    <div hidden={active!==1}><Feeds/></div>
    <div hidden={active!==2}><Options quant={quant}/></div>
  </main>
}
