import { useEffect, useMemo, useRef, useState } from "react";
import { readPanel } from "../../lib/relationshipData";
import { matrix } from "../../lib/relationshipMath";
import type { Panel } from "../../lib/relationshipMath";
import { Rolling } from "./Rolling";
import { Matrix } from "./Matrix";
import { Scanner } from "./Scanner";
import { caption, day } from "./display";
import type { Measure } from "./display";
import "./relationships.css";

type Dataset={panel:Panel; name:string; note:string};
export function etfSnapshot(raw:unknown):Dataset {
  return {panel:readPanel(raw),name:"Five ETFs",note:"Yahoo Finance adjusted closes for SPY, EFA, IEF, GLD and BIL from Sigil’s archived ETF study."};
}

function Analysis({data}:{data:Dataset}) {
  const {panel}=data, {dates,symbols}=panel, n=dates.length;
  const start=symbols.includes("XOM")&&symbols.includes("CVX")?[symbols.indexOf("XOM"),symbols.indexOf("CVX")]:[0,1];
  const [[a,b],setPair]=useState(start);
  const [span,setSpan]=useState(n>=90?90:30);
  const [end,setEnd]=useState(n);
  const [measure,setMeasure]=useState<Measure>("r");
  const grid=useMemo(()=>matrix(panel,span,end),[panel,span,end]);
  const stale=useMemo(()=>symbols.filter((_,i)=>{
    let run=0;
    // A flat price can be real. Warn rather than quietly filling or discarding rows.
    return panel.returns[i].some(x=>{run=x===0?run+1:0;return run>=3;});
  }),[panel,symbols]);
  const [ta,tb]=[symbols[a],symbols[b]];
  const options=symbols.map((s,i)=><option value={i} key={s}>{s}</option>);
  return <>
    <div className="rel-toolbar">
      <div className="rel-choices">
        <label>Focus<select aria-label="Focus ticker" value={a} onChange={e=>{const i=Number(e.target.value);setPair([i,i===b?a:b])}}>{options}</select></label>
        <button className="rel-swap" aria-label="Swap tickers" onClick={()=>setPair([b,a])}>⇄</button>
        <label>Compare<select aria-label="Comparison ticker" value={b} onChange={e=>{const j=Number(e.target.value);setPair([j===a?b:a,j])}}>{options}</select></label>
      </div>
      <div className="rel-controls">
        <div role="group" aria-label="Statistic" className="rel-switch">
          {(["r","cov"] as const).map(k=><button key={k} aria-pressed={measure===k} onClick={()=>setMeasure(k)}>{caption(k)}</button>)}
        </div>
        <div role="group" aria-label="Rolling sessions" className="rel-switch">
          {[30,90,252].map(k=><button key={k} aria-label={k+" sessions"} disabled={k>n} aria-pressed={span===k}
            onClick={()=>{setSpan(k);setEnd(Math.max(k,end))}}>{k}D</button>)}
        </div>
      </div>
    </div>
    <div className="rel-meta"><span>{data.name} · {symbols.length} tickers · {n.toLocaleString("en-US")} daily returns each</span>
      <span>{day(dates[0])} – {day(dates[n-1])}</span></div>
    {stale.length>0&&<p className="rel-warning">Check for stale prices. {stale.join(", ")} had at least three consecutive flat returns. Verify the dates before interpreting delays.</p>}
    <div className="rel-panels">
      <Rolling key={[a,b,span].join("-")} {...{panel,a,b,measure,span,end,setEnd}}/>
      <Matrix {...{panel,grid,a,b,end,measure}} select={(i,j)=>setPair([i,j])}/>
    </div>
    <div className="rel-separator"><span>Full archive · {ta} / {tb}</span><i/></div>
    <Scanner panel={panel} a={a} b={b} choose={(i,j)=>setPair([i,j])}/>
    <details className="rel-card rel-methods">
      <summary>Data, calculations and limits</summary>
      <p>{data.note} These are historical, retrospective comparisons. Archive coverage, price revisions and exchange holidays have not been independently verified.</p>
      <p>One session is one row. Daily return = 100 × (adjusted close / previous adjusted close − 1). The matrix uses the same rows for every pair. Sample covariance divides the sum of centered products by n − 1 and uses squared percentage points (pp²). Pearson r standardizes the result. Zero variance makes r undefined. A dash marks missing evidence.</p>
      <p>The slider sets the end of the rolling window and matrix only. Equal-weight volatility uses all matrix cells, including the diagonal, and assumes equal weights each day. It describes this basket, separate from account positions.</p>
      <p>The scanner searches both directions in the first 70% of returns. It freezes the largest absolute nonzero-lag correlation per peer before checking the final 30%. A delay of k pairs the earlier ticker’s return with the other ticker’s daily return k sessions later. Neither leg crosses the split. Equal scores favor shorter delays, then the focus first.</p>
      <p>The chance check circularly shifts the focus returns inside the later sample while preserving every selected lag. It compares the largest absolute peer correlation per shift, excluding shifts within the search range of zero. Fewer than 39 usable offsets or missing evidence in a selected comparison disables the check. This is a diagnostic for one focus and range. It cannot correct for switching settings, a hand-picked universe, changing volatility or repeated views of the later period.</p>
      <p>Import a Sigil equity tape or JSON with a rows array of ascending daily adjusted closes. Each row needs a date and the same 2–50 uppercase ticker columns. Use 61–6,000 aligned rows, no missing prices or gaps over four calendar days. Files stay in this page until you reload.</p>
      <code>{'{"rows":[{"date":"2025-01-02","AAA":100,"BBB":82.5}, … ]}'}</code>
    </details>
  </>;
}

export function Workspace({datasets}:{datasets:Dataset[]}) {
  const [active,setActive]=useState(0);
  const [imported,setImported]=useState<Dataset|null>(null);
  const [revision,setRevision]=useState(0);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const options=imported?[...datasets,imported]:datasets;
  async function load(file:File) {
    setBusy(true);setMessage("");
    try {
      if(file.size>32_000_000)throw Error("Choose a file smaller than 32 MB.");
      const panel=readPanel(JSON.parse(await file.text()));
      setImported({panel,name:"Local import",note:"Local user-supplied adjusted closes. Source and original availability are unverified."});
      setRevision(r=>r+1);
      setActive(datasets.length);
    } catch(error){
      setMessage(error instanceof SyntaxError?"Invalid JSON. Choose a daily price file.":error instanceof Error?error.message:"Cannot read file.");
    } finally {setBusy(false)}
  }
  const data=options[active];
  return <div className="rel">
    <div className="rel-topline">
      <div><div className="rel-eyebrow"><i/> SIGIL &nbsp; / &nbsp; RESEARCH</div><h1>Market relationships</h1></div>
      <div className="rel-actions">
        {options.length>1&&<select value={active} aria-label="Archive" onChange={e=>{setActive(Number(e.target.value));setMessage("")}}>
          {options.map((d,i)=><option key={d.name} value={i}>{d.name}</option>)}</select>}
        <input type="file" hidden ref={input} aria-label="Daily price JSON" accept=".json,application/json"
          onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void load(f)}}/>
        <button disabled={busy} onClick={()=>input.current?.click()}>{busy?"Reading…":"Import prices ↑"}</button>
      </div>
    </div>
    {message&&<p role="alert" className="rel-warning">{message} Previous data retained.</p>}
    <Analysis key={active+":"+revision} data={data}/>
    <footer>Historical research only · No order entry or portfolio changes</footer>
  </div>;
}

export default function Relationships(){
  const [etf,setEtf]=useState<Dataset|null>(null);
  const [error,setError]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();
    const timer=setTimeout(()=>{ctrl.abort();setError(true)},15000);
    fetch("/research/diversified-history.json",{signal:ctrl.signal})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(raw=>{if(!ctrl.signal.aborted)setEtf(etfSnapshot(raw))})
      .catch(()=>{if(!ctrl.signal.aborted)setError(true)}).finally(()=>clearTimeout(timer));
    return ()=>{clearTimeout(timer);ctrl.abort()};
  },[attempt]);
  return etf?<Workspace datasets={[etf]}/>:error?<p role="alert">Could not load the ETF archive. <button onClick={()=>{setError(false);retry(attempt+1)}}>Retry</button></p>:<p role="status">Reading saved ETF prices…</p>;
}
