import { useSharedTape } from "../hooks/useSharedTape";
import { gradePanel } from "../lib/gradePanel";
import { decemberCalendar } from "../lib/decemberCalendar";
import { useState, useRef, useEffect, useMemo } from "react";
import { readFrozenHorizons } from "../lib/frozenHorizons";
import "./FrozenForecasts.css";

type Verified = Awaited<ReturnType<typeof readFrozenHorizons>>;
const pct=(n:number)=>(100*n).toFixed(2)+"%";
const delta=(n:number)=>(n>0?"+":"")+(n*100).toFixed(2)+" pp";

export default function FrozenForecasts({offline=false,initialTicker=""}:{offline?:boolean;initialTicker?:string}) {
  const [tape]=useSharedTape();
  const [forecast,display]=useState<Verified>();
  const [error,fail]=useState(false);
  const [ticker,pick]=useState("");
  const [index,choose]=useState(0);
  const request=useRef(0);
  async function load(input:() => Promise<Uint8Array>) {
    const current=++request.current;
    display(undefined);
    fail(false);
    try {
      const file=await readFrozenHorizons(await input(), decemberCalendar);
      if(request.current===current) {display(file);pick(file.groups[0].rows.find(r=>r.ticker===initialTicker)?.ticker ?? file.groups[0].rows[0].ticker);choose(0)}
    } catch {if(request.current===current) fail(true)}
  }
  useEffect(()=>{
    const bytes=offline && (globalThis as {__SIGIL_FROZEN__?:string}).__SIGIL_FROZEN__;
    if(bytes) void load(async()=>Uint8Array.from(atob(bytes),s=>s.charCodeAt(0)));
    return ()=>{request.current++};
  },[offline,initialTicker]);
  const selected=forecast?.groups[index];
  const report=useMemo(()=>forecast ? gradePanel(forecast, tape, new Date().toISOString()) : null,[forecast,tape]);
  const period=report?.ready ? report.periods[index] : undefined;
  const outcome=period?.stocks.find(s=>s.ticker===ticker);
  return <section aria-label="Frozen stock forecasts" className="frz">
    <div className="frz-head"><div>
      <span>Forward test · Dec 21, 2026 reference close</span>
      <h2>How does the outlook change with time?</h2>
    </div>
    <label>Load Dec 22 forecast file<input type="file" aria-label="Load frozen forecasts" accept=".json" onChange={e=>{
      const file=e.currentTarget.files?.[0];e.currentTarget.value="";
      if(file)void load(async()=>{if(file.size!==14637)throw Error();return new Uint8Array(await file.arrayBuffer())})
    }}/></label></div>
    {error && <p role="alert">This file does not match the frozen December 22 record. No forecast is shown.</p>}
    {!forecast&&!error&&<p>{initialTicker && <>Checking {initialTicker}. </>}Load the original forward-2026-12-21.json to inspect 108 sealed forecasts. The file stays in this tab.</p>}
    {forecast && selected && <>
      {initialTicker && !selected.rows.some(r=>r.ticker===initialTicker) && <p role="status">No frozen forecasts for {initialTicker}. Showing {ticker} from the reference basket.</p>}
      <p>{forecast.model} · Issued {forecast.decision_at.slice(0,19).replace('T',' ')} UTC · 36 stocks · {report?.ready ? "108 outcomes loaded" : "Outcomes pending"}</p>
      <div className="frz-controls"><label>Stock <select value={ticker} onChange={e=>pick(e.target.value)}>
        {selected.rows.map(r=>r.ticker).sort().map(t=><option key={t}>{t}</option>)}</select></label>
        <span>Choose a period to see all 36 estimates</span></div>
      <div className="frz-days">{forecast.groups.map((g,i)=>{
        const item=g.rows.find(r=>r.ticker===ticker)!;
        return <button type="button" key={g.count} aria-pressed={i===index} onClick={()=>choose(i)}>
          <span>{g.count} session{g.count>1?'s':''}</span>
          <small>{g.expires_at?.slice(0,10)}</small>
          <strong>{pct(item.probability)}</strong><small>Base {pct(item.baseline)} · {delta(item.probability-item.baseline)}</small>
        </button>
      })}</div>
      <p>Each figure estimates the chance of a higher adjusted close. The baseline is the historical frequency of an increase at that horizon. None of the 108 estimates passed the adjusted historical error test.</p>
      <section className="frz-outcome" aria-label="Forward results" aria-live="polite">
        <h3>{ticker} · {selected.count} session{selected.count===1?"":"s"} · {selected.expires_at?.slice(0,10)} at 4 PM ET</h3>
        {report && !report.ready && <p>{report.reason}</p>}
        {period && outcome && <>
          <p>{ticker} moved <b>{pct(outcome.returnFraction)}</b> from the reference close. The outcome was <b>{outcome.up?"up":"flat or down"}</b>.</p>
          <div className="frz-scores">
            <span>Model Brier loss<b>{period.brier.toFixed(5)}</b></span>
            <span>Base rate loss<b>{period.baselineBrier.toFixed(5)}</b></span>
            <span>Top five overlap<b>{pct(period.share)}</b></span>
          </div>
          <p>Scored against prices imported through {tape?.asOf}. Lower Brier loss is better. A random five-stock list averages {pct(5/36)} overlap. One realized period cannot establish an edge.</p>
        </>}
        <details><summary>How the 108 forecasts are scored</summary>
          <p>Use the same price file for both adjusted closes. A flat close counts as a miss for up. For each horizon, average the squared probability errors over all 36 stocks and compare with the original base rates. Check how many forecast top five stocks finished in the actual top five. Ties split remaining places at the cutoff.</p>
          <p>The original scoring rule requires every stock and every horizon. <a href="https://www.nyse.com/trade/hours-calendars" target="_blank" rel="noreferrer">NYSE dates</a> include the early close on December 24. A missing or unexpected session blocks scoring. Load a later price file in Adjusted prices after the last session.</p>
        </details>
      </section>
      <div className="frz-list" aria-label="Probability by ticker">
        {selected.rows.map(r=><button key={r.ticker} type="button" aria-pressed={r.ticker===ticker} onClick={()=>pick(r.ticker)}>
          <span>{r.ticker}</span><b>{pct(r.probability)}</b><small>{delta(r.probability-r.baseline)}</small>
        </button>)}
      </div>
      <p>These forecasts use their original timestamp. They remain separate from imported rankings and trading eligibility. The return starts at the reference close, before the forecasts were issued. It measures direction only.</p>
    </>}
  </section>
}
