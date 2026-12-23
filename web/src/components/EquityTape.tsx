import { Link, useInRouterContext } from "react-router-dom";
import { useEffect,useMemo,useRef,useState } from "react";
import { checkTape,MAX_TAPE_BYTES,MAX_TAPE_SYMBOLS,performanceOf,tileColor,type Range,type Tape } from "../lib/equityTape";
import { useSharedTape } from "../hooks/useSharedTape";
import "./EquityTape.css";
import VolumePanel from "./VolumePanel";

const percent=(x:number)=>(x>0?"+":"")+(x*100).toFixed(2)+"%";
const usd=(v:number)=>v.toLocaleString("en-US",{style:"currency",currency:"USD"});
const human=(v:number)=>v.toLocaleString("en-US",{notation:"compact",maximumFractionDigits:2});
const ranges:Range[]=[1,5,21,63,252];
export default function EquityTape({initial}:{initial?:unknown}){
  const routed=useInRouterContext();
  const [shared,changeShared]=useSharedTape();
  // Keep seeded, standalone previews isolated from the authenticated app.
  const [local,changeLocal]=useState<Tape|null>(()=>initial?checkTape(initial):null);
  const [tape,setTape]=initial?[local,changeLocal] as const:[shared,changeShared] as const;
  const version=useRef(0);
  useEffect(()=>()=>{version.current++},[]);
  const [error,fail]=useState("");
  const [n,range]=useState<Range>(1);
  const [focus,pick]=useState("");
  const [query,search]=useState("");
  const [volume,filter]=useState(false);
  const [pos,scrub]=useState(252);
  const [capital,size]=useState("1000");
  async function load(file:File){
    const request=++version.current;
    try{
      if(file.size>MAX_TAPE_BYTES)throw Error("File exceeds 32 MB.");
      const input=checkTape(JSON.parse(await file.text()));
      if(request!==version.current)return;
      setTape(input);search("");pick("");filter(false);scrub(252);fail("");
    }catch(err){if(request===version.current)fail("Import failed. "+(err instanceof Error?err.message:"Invalid file.")+(tape?" Previous snapshot is still displayed.":""))}
  }
  const prices=useMemo(()=>tape?.rows.map(r=>performanceOf(r,n)).sort((a,b)=>b.change-a.change)??[],[tape,n]);
  const rows=prices.filter(r=>
    (r.ticker+" "+r.sector).toLowerCase().includes(query.toLowerCase().trim())&&(!volume||r.relative>=1.5)
  );
  const selected=rows.find(r=>r.ticker===focus)??rows[0];
  const groups=[...new Set(rows.map(r=>r.sector))].sort();
  const moves=rows.map(r=>r.change);
  const equal=moves.reduce((a,b)=>a+b,0)/moves.length;
  const bars=selected?.bars??[], history=bars.map(b=>b.adj);
  const bottom=Math.min(...history), top=Math.max(...history);
  const xy=(v:number,i:number)=>[i*400/252,135-125*(v-bottom)/(top-bottom||1)] as const;
  return <section className="tape" aria-label="Historical equity returns">
    <div className="tape-head"><div><h2>Equity returns</h2>
      <p>{tape?"Through "+tape.asOf+" · Yahoo Finance · USD · saved prices":"Load a private snapshot to explore end-of-day returns."}</p></div>
      <label className="tape-upload">Load local JSON<input type="file" accept=".json" onChange={e=>{const f=e.currentTarget.files?.[0];if(f)void load(f);e.currentTarget.value=""}}/></label>
    </div>
    {error && <p role="alert">{error}</p>}
    {!tape?<p>Load a 253-session export from equity_snapshot.py with up to {MAX_TAPE_SYMBOLS} symbols (32 MB). Prices stay in this tab and are available to Test saved ranks.</p>:<>
      {!initial&&<p>Shared with Test saved ranks in this tab. <button onClick={()=>{version.current++;setTape(null);fail("")}}>Clear prices</button></p>}
      {tape.rows.length===36 && !tape.omitted.length && <a className="volume-link" href="#volume-replay" onClick={e=>{e.preventDefault();document.getElementById("volume-replay")?.scrollIntoView();document.getElementById("volume-replay")?.focus({preventScroll:true})}}>Test momentum and volume across all 36 stocks ↓</a>}
      <div className="tape-filters">
        <div role="group" aria-label="Trading sessions">{ranges.map(d=><button key={d} aria-pressed={n===d} onClick={()=>range(d)}>{d}D</button>)}</div>
        <input type="search" value={query} aria-label="Search the basket" placeholder="Ticker or sector" onChange={e=>search(e.target.value)}/>
        <button aria-pressed={volume} onClick={()=>filter(!volume)}>Volume ≥ 1.5×</button>
      </div>
      {selected?<><p className="tape-summary">{rows.length}/{tape.rows.length} symbols　·　{moves.filter(v=>v>0).length} up　·　{moves.filter(v=>v<0).length} down　·　Equal-weight mean <b>{percent(equal)}</b>　·　{n} trading session{n===1?"":"s"}</p>
      <div className="tape-shell"><div className="tape-grid">
        {groups.map(group=>{
          const members=rows.filter(r=>r.sector===group);
          return <div className="tape-group" key={group}><h3>{group}<span>{percent(members.reduce((a,b)=>a+b.change,0)/members.length)}</span></h3>
            <div>{members.map(r=><button key={r.ticker} aria-pressed={selected.ticker===r.ticker} onClick={()=>{pick(r.ticker);scrub(252)}} style={{background:tileColor(r.change,n)}}><b>{r.ticker}</b><span>{percent(r.change)}</span></button>)}</div></div>
        })}
      </div><aside key={selected.ticker} className="tape-detail">
        <small>{selected.sector}　/　{n} session{n===1?"":"s"}</small>
        <h2>{selected.ticker} <span className={selected.change>=0?"market-up":"market-down"}>{percent(selected.change)}</span></h2>
        {routed && <Link className="volume-link" to={"/experiments/rankings?ticker="+encodeURIComponent(selected.ticker)}>Check forecasts for {selected.ticker} →</Link>}
        <div className="tape-pair">Latest close <b>{usd(selected.last.close)}</b></div>
        <div className="tape-pair">Volume <b>{human(selected.last.volume)} shares</b></div>
        <div className="tape-pair">Vs. prior 20-day mean <b>{selected.relative.toFixed(2)}×</b></div>
        <div className="tape-pair">20-day median $ volume <b>${human(selected.median)}</b></div>
        <svg viewBox="0 0 400 145" role="img" aria-label={selected.ticker+" adjusted closes"} onPointerMove={e=>{const rect=e.currentTarget.getBoundingClientRect();scrub(Math.min(252,Math.max(0,Math.round((e.clientX-rect.left)/rect.width*252))))}}>
          <rect x={400*(252-n)/252} y="0" width={400*n/252} height="145" fill="#1f3837"/>
          <polyline points={history.map((v,i)=>xy(v,i).join(",")).join(" ")} stroke="#83ddc3" strokeWidth="2" fill="none"/>
          <line x1={pos*400/252} x2={pos*400/252} y1="0" y2="145" stroke="#d6d8bc" strokeDasharray="3 3"/>
          <circle cx={xy(history[pos],pos)[0]} cy={xy(history[pos],pos)[1]} r="4" fill="#efc67f"/>
        </svg><input type="range" min={0} max={252} value={pos} onChange={e=>scrub(+e.target.value)} aria-label="Price session"/>
        <div className="tape-pair">{bars[pos].date}<b>{usd(bars[pos].adj)} adjusted</b></div>
        <label>Hypothetical USD size<input type="number" min="0" value={capital} onChange={e=>size(e.target.value)}/></label>
        <p>{Number(capital)>0 && Number.isFinite(Number(capital))?(100*Number(capital)/selected.median).toFixed(6)+"% of 20-day median dollar volume.":"Enter a positive amount."} Daily volume cannot establish a fill or spread.</p>
        <details><summary>Source receipt</summary><a href={selected.sourceUrl} target="_blank" rel="noreferrer">{selected.ticker} price source</a><p>{selected.receivedUtc}</p><code>{selected.sha256}</code></details>
      </aside></div></>:<p role="status">No matching symbols. Clear the search or volume filter.</p>}
      <p>Returns use adjusted closes. Sectors come from the imported file. Tiles have equal weight within each group. Darker shades indicate smaller moves. Price data is independent of Sigil scores and may include later adjustments.</p>
      {tape.omitted.length>0&&<p>Excluded {tape.omitted.map(item=>item.ticker+" ("+item.reason+")").join(", ")}.</p>}
      <VolumePanel key={tape.generatedUtc} tape={tape}/>
    </>}
  </section>;
}
