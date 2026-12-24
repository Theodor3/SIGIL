import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { states, weekEnds } from "../GasMap/demand";
import { producers, type Producer } from "../GasMap/producers";
import { storageWeeks } from "../GasMap/storage";
import { evidence } from "./evidence";
import { preflight } from "./quotes";
import Payoff from "./Payoff";
import "./catalyst.css";

const day = (iso:string) => new Date(iso).toLocaleDateString("en-US",{
  timeZone:"UTC", month:"short", day:"numeric"
});
const base = "/experiments/catalyst";
const place = (code:string) => states.find(s=>s.code===code)?.state;
const query = (state:string, ticker:string, week:string) =>
  new URLSearchParams({state,ticker,week}).toString();

type Context = { state:string; company:Producer; week:string };

function Timeline({state,company,week}:Context) {
  const [step,setStep] = useState(2);
  const [archive,setArchive] = useState(false);
  const {ticker,released} = company;
  const rows = evidence(state,ticker,week,step,archive);
  const check = preflight(ticker,released);
  if (!rows) return <p role="alert">Incomplete event history. Choose a different week.</p>;
  const active = rows[step];
  const estimate = active.status==="archive" && step===2
    ? storageWeeks.find(s=>s.week===week) : null;

  return <section className="ct-events ct-panel" aria-label="Event timeline">
    <div className="ct-eyebrow">{company.name} · Gas study · 2025</div>
    <h2>{ticker} earnings · {day(released)}</h2>
    <div className="ct-switch" role="group" aria-label="Evidence vintage">
      <button type="button" aria-pressed={!archive} onClick={()=>setArchive(false)}>As of date</button>
      <button type="button" aria-pressed={archive} onClick={()=>setArchive(true)}>Retrospective</button>
    </div>
    <p className="ct-context">{archive
      ? "Later records may include revisions. Use the slider to reveal the historical sequence."
      : "Dates come from the archive. Arrival times are unverified. Choose Retrospective to see the figures."}</p>
    <div className="ct-row"><label htmlFor="ct-cutoff">Replay through</label>
      <strong>{day(active.date)}, 2025</strong></div>
    <input id="ct-cutoff" type="range" min={0} max={3} step={1} value={step}
      aria-valuetext={active.label+" · "+active.date} onChange={e=>setStep(+e.target.value)}/>
    <ol>
      {rows.map((row,i)=><li key={row.label} data-status={row.status}>
        <button type="button" aria-pressed={step===i} onClick={()=>setStep(i)}>
          <time dateTime={row.date}>{day(row.date)}</time>
          <b>{row.label}</b>
          <span>{row.value??(row.status==="future"?"Later":"Unverified")}</span>
        </button>
      </li>)}
    </ol>
    <div className="ct-reading" aria-live="polite">
      <b>{active.label} · {active.status==="archive"?"Archive":"Timing"}</b>
      <p>{active.detail}</p>
      {active.source && <a href={active.source} target="_blank" rel="noreferrer">View source ↗</a>}
      {estimate && <p>Estimate from <a target="_blank" rel="noreferrer" href={estimate.expectationSource}>
        {estimate.expectationLabel} ↗</a>. The source varies by week.</p>}
    </div>
    <div className="ct-blocked">
      <b>{ticker} · No fill</b>
      <p>There are no matched stock and option quotes for this event.</p>
      <details><summary>What’s missing?</summary>
        <ul>{check.missing.map(reason=><li key={reason}>{reason}</li>)}</ul>
        <p>Dates mark historical events. We do not know when the calendar or original reports first reached investors.
          Operations in {place(state)} cannot tell us where the company sold its gas or what caused its earnings.</p>
      </details>
    </div>
  </section>;
}

export default function Catalyst() {
  const [params,setParams] = useSearchParams();
  const root = useRef<HTMLElement>(null);
  useEffect(()=>{root.current?.scrollIntoView({block:"start"});},[]);
  const company = producers.find(p=>p.ticker===(params.get("ticker")??"EQT"));
  const state = params.get("state")??company?.states[0]??"";
  const week = params.get("week")??weekEnds[1];
  if (!company || !company.states.includes(state) || !weekEnds.includes(week) ||
    ["state","ticker","week"].some(key=>params.getAll(key).length>1)) {
    return <article className="ct"><h1>Event unavailable</h1>
      <p>That producer, state and week do not match a single archived event.</p>
      <Link to={base} replace>Return to the Pennsylvania example</Link></article>;
  }
  const {ticker} = company;
  const update = (s:string,t:string,w:string) => setParams(query(s,t,w),{replace:true,preventScrollReset:true});
  const context = query(state,ticker,week);
  return <article ref={root} className="ct">
    <nav className="ct-links" aria-label="Related studies">
      <Link to="/experiments">← Studies</Link>
      <Link to={"/experiments/natural-gas?"+context+"&layer=producers"}>Gas map ↗</Link>
      <Link to="/experiments?desk=options">Options lab ↗</Link>
      <Link to="/experiments/replay/odds">Fed event contracts ↗</Link>
    </nav>
    <header className="ct-header">
      <h1>Catalyst replay</h1>
      <div className="ct-selects">
        <label>Producer
          <select value={ticker} onChange={e=>{
            const next=producers.find(p=>p.ticker===e.target.value)!;
            update(next.states.includes(state)?state:next.states[0],next.ticker,week);
          }}>
            {producers.map(p=><option key={p.ticker} value={p.ticker}>{p.ticker}</option>)}
          </select>
        </label>
        <label>Producing state
          <select value={state} onChange={e=>update(e.target.value,ticker,week)}>
            {company.states.map(s=><option key={s} value={s}>{place(s)}</option>)}
          </select>
        </label>
        <label>Week ending
          <select value={week} onChange={e=>update(state,ticker,e.target.value)}>
            {weekEnds.map(d=><option key={d} value={d}>{day(d)}, 2025</option>)}
          </select>
        </label>
      </div>
    </header>
    <button className="ct-jump" type="button" onClick={()=>{
      const panel=root.current?.querySelector<HTMLElement>(".ct-sim");
      panel?.focus({preventScroll:true});
      panel?.scrollIntoView({block:"start"});
    }}>Jump to the fictional payoff chart ↓</button>
    <div className="ct-grid" key={context}>
      <Timeline state={state} company={company} week={week}/>
      <Payoff/>
    </div>
  </article>;
}
