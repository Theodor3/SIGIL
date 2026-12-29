import { useMemo, useRef, useState } from "react";
import { columns, entryStudy, entryTemplate, parseEntryCsv, syntheticEntry, type EntryProps, type Picks } from "./entry";
import { signed } from "./scenario";
import "./entry.css";

const bp=(n:number)=>signed(n,2)+" bp";
const tone=(n:number)=>n>0?"qt-up":n<0?"qt-down":"";

function download(windows:Picks) {
  const file=new Blob([entryTemplate(windows)],{type:"text/csv"});
  const link=document.createElement("a");
  link.download="sigil-entry-quotes.csv";
  link.href=URL.createObjectURL(file);
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

function Comparison({result}:{result:ReturnType<typeof entryStudy>}) {
  const {summary,days,skipped,requested,unmatched}=result;
  return <>
    <p>{days.length} of {days.length+skipped.length} dates complete · {summary?.used??0} of {requested} picks used
      {unmatched>0&&" · "+unmatched+" unrelated ticker/date records ignored"}</p>
    {summary ? <>
      <div className="qe-metrics">
        <div><small>Saved vs immediate</small><b className={tone(summary.vsNow)}>{bp(summary.vsNow)}</b></div>
        <div><small>Saved vs 10s delay</small><b className={tone(summary.vsFixed)}>{bp(summary.vsFixed)}</b></div>
        <div><small>Reached 30s limit</small><b>{summary.forced} / {summary.used}</b></div>
      </div>
      <p>Positive means a cheaper ask. Each row shows savings against immediate, then against a 10-second delay. Expand for the three quoted asks in USD.</p>
      <div className="qe-dates">
        {days.map(d=><details key={d.entry}>
          <summary><span>{d.entry}</span><b className={tone(d.vsNow)}>{bp(d.vsNow)}</b>
            <b className={tone(d.vsFixed)}>{bp(d.vsFixed)}</b></summary>
          {d.picks.map(p=><p key={p.ticker}><strong>{p.ticker}</strong> · immediate {p.now} · 10s {p.fixed} · pressure {p.timed} at {p.second}s{p.second===30?" (limit)":""}</p>)}
        </details>)}
      </div>
    </> : <p className="qt-warning">No complete dates. Check the selected ranks and missing seconds.</p>}
    {skipped.length>0&&<details>
      <summary>Missing or incomplete dates ({skipped.length})</summary>
      {skipped.map(d=><p key={d.entry}>{d.entry} · {d.missing.join(", ")}</p>)}
    </details>}
  </>;
}

function Experiment({replay,demo}:EntryProps) {
  const [quotes,setQuotes]=useState<ReturnType<typeof parseEntryCsv>|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const serial=useRef(0);
  const {windows}=replay;
  const result=useMemo(()=>{
    const tape=demo?syntheticEntry(windows):quotes;
    return tape?entryStudy(windows,tape):null;
  },[windows,demo,quotes]);
  async function load(file:File) {
    const id=++serial.current;
    setBusy(true);setError("");setQuotes(null);
    try {
      if (file.size>2_000_000) throw Error("Choose a CSV up to 2 MB.");
      const contents=await file.text();
      if (serial.current===id) setQuotes(parseEntryCsv(contents));
    } catch (e) {
      if (serial.current===id) setError(e instanceof Error?e.message:"Cannot read entry quotes.");
    } finally {
      if (serial.current===id) setBusy(false);
    }
  }
  return <>
    {demo&&<p className="qt-warning">Synthetic quotes · Invented prices and sizes for the demo ranks.</p>}
    <p>At 10:00 ET on each entry date, test buying one share of each pick. Wait while (bid size − ask size) / (bid size + ask size) is below −30%. Stop waiting at 30 seconds.</p>
    {!demo&&<>
      <button type="button" onClick={()=>download(windows)}>Download quote template</button>
      <p>Fill all 31 seconds for every pick, from 0 at 10:00:00 ET to 30. Use the best USD quotes and share sizes known at each second. Record the ask 250 milliseconds later in the final column.</p>
      <code>{columns}</code>
      <input aria-label="Entry quotes CSV" type="file" accept=".csv,text/csv" onChange={e=>{
        const file=e.target.files?.[0];e.target.value="";if(file)void load(file);
      }}/>
      {busy&&<small>Reading entry quotes…</small>}
      {error&&<p role="alert">{error}</p>}
    </>}
    {result&&<Comparison result={result}/>}
    <p>All three rules use the ask 250 ms after their decision. Divide the price saved by the initial midpoint and average across picks, then complete dates. Missing names or seconds exclude a whole date. Quote timing, quality, fees, latency and fills are unverified. These estimates stay separate from daily returns.</p>
  </>;
}

export default function EntryTiming(props:EntryProps) {
  const {windows}=props.replay;
  if (!windows.length) return null;
  // A changed selection remounts the importer, discarding pending reads and
  // previously loaded quotes. Daily cost sliders cannot change the sample.
  const key=JSON.stringify([props.demo,...windows.map(w=>[w.id,w.entry,...w.pairs.map(p=>p.ticker)])]);
  return <details className="qt-entry">
    <summary>Does waiting for queue pressure reduce entry costs?</summary>
    <Experiment key={key} {...props}/>
  </details>;
}
