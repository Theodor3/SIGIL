import {useState} from "react";
import us from "./nuclear.json";
import hydro from "./india.json";
import thermal from "./thermal.json";

const tickers=Array.from(new Set(us.units.map(u=>u.ticker))).sort();
const plants=new Map(us.units.map(u=>[u.id,u]));
const usRows=us.events.map(e=>({
 base:e.base,date:e.date,ticker:e.ticker,windows:e.windows,
 plant:e.units.map(id=>plants.get(id)?.name).join(", "),
 note:e.reports.map(r=>{
  const u=plants.get(r.id)!;
  return u.owner+" · "+u.pct+"% unit interest · "+r.date+" · "+r.days+(r.partial?"+":"")+" reported days";
 }).join(" / "),source:us.source
}));
const indiaRows=Array.from(new Map(hydro.map(e=>[e.base,e])).values()).reverse().map(e=>{
 const group=hydro.filter(o=>o.base===e.base);
 return {...e,ticker:"NHPC",plant:group.map(o=>o.plant).join(", "),note:group.map(o=>o.date+" · "+o.note).join(" / ")};
});
const num=(x:number)=>(x>0?"+":"")+x.toFixed(3);
const sites=[...new Map(us.units.map(u=>[u.plant,u])).values(),...Array.from(new Map(hydro.map(e=>[e.id,{...e,ticker:e.issuer}])).values())];
export default function Outages({initial}:{initial:string}){
 const [ticker,pick]=useState(initial);
 const [idx,choose]=useState(0);
 const [period,change]=useState(0);
 const [recent,restrict]=useState(false);
 const [page,show]=useState(0);
 const india=ticker==="NHPC";
 const select=(t:string)=>{pick(t);choose(0);show(0);};
 const rows=india?indiaRows:usRows.filter(r=>(ticker==="US"||ticker===r.ticker)&&(!recent||r.base>us.released));
 const row=rows[idx]??rows[0],win=row?.windows[period];
 const xs=rows.flatMap(r=>r.windows[period]?[r.windows[period]!.excess]:[]);
 const mean=xs.reduce((a,b)=>a+b,0)/xs.length;
 const bench=india?"Nifty 50":"XLU";
 const left=india?700:-1260,top=india?-380:-510;
 return <section className="atlas replay" id="expanded-outages">
  <span className="mx-label">Outage research · 56 plants / 14 listed companies</span>
  <h2>How did the stocks react?</h2>
  <div className="at-tools">
   <select aria-label="Study issuer" value={ticker} onChange={e=>select(e.target.value)}>
    <option value="US">All US nuclear</option><option value="NHPC">NHPC · India hydro</option>
    {tickers.map(t=><option key={t}>{t}</option>)}
   </select>
   {[1,5,20].map((n,i)=><button key={n} aria-pressed={period===i} onClick={()=>change(i)}>{n}D</button>)}
   {!india&&<label><input type="checkbox" checked={recent} onChange={e=>{restrict(e.target.checked);select(ticker);}}/> After ownership snapshot</label>}
  </div>
  <p>{india?"CEA forced outages of at least 24 hours · 36 unit records · FY 2024–26 · unadjusted prices":"EIA full unit unavailability · includes refueling · 2022–26 · adjusted prices"} · {rows.length} distinct issuer and baseline pairs.</p>
  <div className="hz-stats">
    <div><strong>{xs.length}</strong>Complete windows</div>
    <div><strong>{xs.filter(x=>x<0).length}</strong>Lagged {bench}</div>
    <div><strong>{xs.length?num(mean):"—"}</strong>Mean gap · pp</div>
  </div>
  <div className="at-grid at-study">
   <div className="at-map">
    <svg viewBox={[left,top,india?280:620,india?165:280].join(" ")} style={{aspectRatio:india?"280/165":"620/280",touchAction:"auto",cursor:"default"}} aria-label="Study sites by listed operator">
     <path d={thermal.land} fill="#24445a" stroke="#507994" strokeWidth=".4" fillRule="evenodd"/>
     {sites.filter(s=>india===(s.ticker==="NHPC")).map(s=>{
       const selected=row?.plant.includes(s.plant)&&s.ticker===row.ticker;
       const pos=s.plant==="James A Fitzpatrick"?[-76.4084,43.5214]:s.pos;
       return <circle key={s.plant} cx={pos[0]*10} cy={-pos[1]*10} r={(selected?6:3)*(india?.55:1)} stroke="#07131a" strokeWidth=".5" fill={selected?"#ffcc72":ticker==="US"||s.ticker===ticker?"#61dfc4":"#688094"} style={{cursor:"pointer"}} onClick={()=>{
         const next=india?indiaRows:usRows.filter(o=>o.ticker===s.ticker&&(!recent||o.base>us.released));
         const i=Math.max(0,next.findIndex(o=>o.plant.includes(s.plant)));
         select(s.ticker);choose(i);show(Math.floor(i/8));
       }}><title>{s.plant} · {s.ticker}</title></circle>;
     })}
    </svg>
    <p>Pick a site to focus its issuer. Gold marks the selected event.</p>
   </div>
   <aside><b>Mean gap vs {bench} · pp</b>
    {[1,5,20].map((n,i)=>{
     const v=rows.flatMap(r=>r.windows[i]?[r.windows[i]!.excess]:[]);
     const m=v.reduce((a,b)=>a+b,0)/v.length;
     return <div className="at-diverge" key={n}><span>{n}D</span><span><i style={{width:Math.min(50,Math.abs(m||0)*16)+"%",left:m<0?"auto":"50%",right:m<0?"50%":"auto",background:m<0?"#ff927b":"#62e1cc"}}/></span><b>{v.length?num(m):"—"}</b></div>;
    })}<p>Centered at zero · capped at ±3.125 pp</p></aside>
  </div>
  <p>Each D counts a paired market session after the last close on or before the event date. No first-public timestamps. Overlapping windows, dividends and co-ownership complicate interpretation.</p>
  {row&&<article><b>{row.ticker} · {row.plant}</b><p>{row.note}</p>
    <p>{row.base} → {win?.through??"window incomplete"} · {win?num(win.excess)+" pp vs "+bench:"No result"}</p>
    <a href={row.source} target="_blank" rel="noreferrer">Outage evidence ↗</a> · <a href={india?"https://nhpcindia.com/welcome/project/2":us.ownership} target="_blank" rel="noreferrer">Operator records ↗</a>
  </article>}
  <div className="at-rline at-head"><span>Event</span><span>Stock</span><span>{bench}</span><span>Gap · pp</span></div>
  {rows.slice(page*8,page*8+8).map((r,i)=>{
   const w=r.windows[period];
   return <button className="at-rline" key={r.ticker+r.base} aria-pressed={r===row} onClick={()=>choose(page*8+i)}>
    <span>{r.date}<small>{r.ticker}</small></span><span>{w?num(w.stock)+"%":"—"}</span><span>{w?num(w.index)+"%":"—"}</span><span>{w?num(w.excess):"—"}</span>
   </button>;
  })}
  <div className="at-tools"><button disabled={!page} onClick={()=>{show(page-1);choose((page-1)*8);}}>Previous</button>
  <button disabled={(page+1)*8>=rows.length} onClick={()=>{show(page+1);choose((page+1)*8);}}>Next</button></div>
  <details><summary>Method and limitations</summary>
   <p>US records link 73 reactor units to listed parents using the Aug 20, 2025 EIA operating-owner snapshot applied retrospectively. Only consecutive observations moving from below 100% to 100% unavailable count. Duration is capped at 60 days. + means a lower bound. US prices from Yahoo Finance, India from Upstox. The India study groups 34 dates into 33 baselines. The Chamera case list below overlaps this study and is excluded from these totals.</p>
   <p>Unknown announcement timing, missing price windows, event overlap and ownership changes prevent interpreting these returns as executable trades. No transaction costs, no positions, no causal claim. Historical sample ends Dec 28, 2026.</p>
  </details>
 </section>;
}
