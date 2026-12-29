import { lazy, Suspense, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import snapshot from "../components/Markets/markets.json";
import "../components/Markets/markets.css";

const Exposure = lazy(() => import("../components/Markets/Exposure"));
const Odds = lazy(() => import("../components/Markets/Odds"));
const FedBars = lazy(() => import("../components/Markets/FedBars"));
const Books = lazy(() => import("../components/Markets/Books"));
const QuantTerminal = lazy(() => import("../components/QuantTerminal"));
const { instruments, asof } = snapshot;
type Asset = typeof instruments[number];
const views = {overview:"Overview", quant:"Quant terminal", fed:"Fed decisions", odds:"Kalshi", exposure:"Exposure", books:"Paper strategies"};
const horizons = [1,5,21,63];
const groups = ["Equities","FX","Commodities","Rates"];
const anchors = ["SPY","EUR/USD","GLD","US 10Y"].map(t=>instruments.find(a=>a.ticker===t)!);
const formatDate = (s:string,year=false) => new Date(s+"T12:00Z").toLocaleDateString("en-US", {
  month:"short", day:"numeric", year:year?"numeric":undefined, timeZone:"UTC"
});
const signed = (x:number,bp=false) => {
  if(!Number.isFinite(x)) return "Unavailable";
  const value=Number(x.toFixed(bp?0:2));
  return (value>0?"+":"")+value.toFixed(bp?0:2)+(bp?" bp":"%");
};
const tone = (x:number)=>x>0?"mx-positive":x<0?"mx-negative":"";
const rankBy = (i:number)=>(a:Asset,b:Asset)=>b.change[i]-a.change[i]||a.ticker.localeCompare(b.ticker);
const move = (x:number,base:number,rate:boolean)=>rate?100*(x-base):100*(x/base-1);
function path(values:number[],low:number,high:number){
  const span=high-low||1;
  return values.map((v,i)=>(i?"L":"M")+(i*600/(values.length-1)).toFixed(2)+" "+(high===low?100:200*(high-v)/span).toFixed(2)).join(" ");
}

function Tape({asset,i,choose}:{asset:Asset;i:number;choose:()=>void}){
  const {ticker,trend,change,unit}=asset;
  const series=trend.slice(-Math.max(2,horizons[i]+1));
  return <button type="button" className={"mx-tape-item "+tone(change[i])} onClick={choose} aria-label={"Open "+ticker}>
    <span>{ticker}<b>{signed(change[i],unit==="bp")}</b></span>
    <svg viewBox="0 -8 600 216" aria-hidden="true" preserveAspectRatio="none">
      <path d={path(series,Math.min(...series),Math.max(...series))} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>
    </svg>
  </button>;
}

function Detail({a,i}:{a:Asset;i:number}){
  const [at,setAt]=useState(63);
  const rate=a.unit==="bp",base=63-horizons[i],v=a.trend;
  const series=v.map(t=>move(t,v[base],rate));
  const start=base;
  const values=series.slice(start);
  const high=Math.max(...values),low=Math.min(...values),pad=(high-low)*.10||(rate?1:.1);
  const y=(value:number)=>100*(high+pad-value)/(high-low+2*pad);
  const x=(index:number)=>(index-start)*100/(63-start);
  const details=path(values,low-pad,high+pad);
  const z=y(0);
  const color=a.change[i]>=0?"var(--mx-up)":"var(--mx-down)";
  const delta=series[at];
  const inspect=(el:HTMLDivElement,clientX:number)=>{
    const rect=el.getBoundingClientRect();
    setAt(start+Math.round(Math.min(1,Math.max(0,(clientX-rect.left)/rect.width))*(63-start)));
  };
  return <section className="mx-card mx-detail" aria-label="Selected instrument" tabIndex={-1}>
    <div className="mx-flex">
      <div><span className="mx-label">{a.name}</span><h2>{a.ticker}</h2></div>
      <div className="mx-value"><b className={tone(delta)}>{signed(delta,rate)}</b><small>{formatDate(a.dates[at],true)}{rate?" · "+v[at].toFixed(2)+"% yield":""}</small></div>
    </div>
    {!rate&&<Link className="mx-quant-link" to={"/markets?view=quant&instrument="+encodeURIComponent("index-"+a.ticker)}>Simulate {a.ticker} in Quant terminal →</Link>}
    <div className="mx-history" onPointerMove={e=>{if(e.pointerType==="mouse")inspect(e.currentTarget,e.clientX)}}
      onClick={e=>inspect(e.currentTarget,e.clientX)} onPointerLeave={e=>{if(e.pointerType==="mouse")setAt(63)}}>
      {[high,(high+low)/2,low].filter((_,j)=>high!==low||j===0).map(n=>
        <div className="mx-rule" style={{top:y(n)+"%"}} key={n}><span>{signed(n,rate)}</span></div>)}
      <div className="mx-origin" style={{top:z+"%"}}/>
      <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="mx-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".23"/><stop offset="100%" stopColor={color} stopOpacity=".01"/></linearGradient></defs>
        <path d={details+" L600 200 L0 200 Z"} fill="url(#mx-fill)"/>
        <path d={details} fill="none" stroke={color} strokeWidth="2.3" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
      </svg>
      <div className="mx-guide" style={{left:x(at)+"%"}}><i style={{top:y(delta)+"%",background:color}}/></div>
    </div>
    <input type="range" aria-label="Observation date" aria-valuetext={a.dates[at]+" "+signed(delta,rate)} min={start} max={63} value={at} onChange={e=>setAt(Number(e.target.value))}/>
    <div className="mx-flex mx-dates"><span>{formatDate(a.dates[start])}</span><span>{formatDate(a.dates[63])}</span></div>
    <div className="mx-grid4">{horizons.map((n,j)=><div key={n} data-current={i===j}>
      <small>{n}D</small><b className={tone(a.change[j])}>{signed(a.change[j],rate)}</b></div>)}</div>
    <p>{a.source} · {rate?"The line tracks changes in yield from the first date. One basis point is 0.01 percentage point.":a.group==="FX"?"A rise means "+a.ticker.slice(0,3)+" strengthened against "+a.ticker.slice(4)+". These are daily reference rates.":a.group==="Commodities"?"The chart tracks an exchange-traded fund. Spot commodity prices may differ.":"Cumulative return from the first close. Adjusted prices may be revised."}</p>
  </section>;
}

function RankBar({n,limit}:{n:number;limit:number}){
  if(!Number.isFinite(n))return <span className="mx-bar">Unavailable</span>;
  const width=n===0?"0":"max(2px, "+Math.abs(n)/limit*50+"%)";
  return <span className="mx-bar" aria-hidden="true"><i style={n<0?{right:"50%",width}:{left:"50%",width}}/></span>;
}
function Overview(){
  const [group,setGroup]=useState("Equities");
  const [period,setPeriod]=useState(2);
  const [query,setQuery]=useState("");
  const [pick,setPick]=useState("AVGO");
  const [full,setFull]=useState(false);
  const rate=group==="Rates", stocks=group==="Equities";
  const all=instruments.filter(a=>a.group===group).sort(rankBy(period));
  const pool=all.filter(a=>a.ticker!=="SPY");
  const rising=pool.filter(a=>a.change[period]>0).length;
  const falling=pool.filter(a=>a.change[period]<0).length;
  const needle=query.trim().toLowerCase();
  const matches=all.filter(a=>(a.ticker+" "+a.name).toLowerCase().includes(needle));
  // A new window can move the inspected stock out of the top and bottom six.
  const outsideMovers=stocks&&all.slice(6,-6).some(a=>a.ticker===pick);
  const expanded=full||outsideMovers;
  const rows=expanded||needle||all.length<=12?matches:[...matches.slice(0,6),...matches.slice(-6)];
  const active=rows.find(a=>a.ticker===pick)??rows[0];
  const side=useRef<HTMLDivElement>(null);
  const ranking=useRef<HTMLElement>(null);
  function inspectAsset(ticker:string){
    setPick(ticker);
    if(window.matchMedia("(max-width:970px)").matches)requestAnimationFrame(()=>{
      const chart=side.current?.querySelector<HTMLElement>(".mx-detail");
      chart?.focus({preventScroll:true});
      chart?.scrollIntoView({block:"center"});
    });
  }
  const max=Math.max(...all.map(a=>Math.abs(a.change[period])))||1;
  function change(groupName:string,asset?:Asset){
    setGroup(groupName);setQuery("");setFull(asset?.ticker==="SPY");
    if(asset)inspectAsset(asset.ticker);else setPick("");
  }
  return <>
    <div className="mx-flex mx-filter">
      <div role="group" aria-label="Asset class" className="mx-options">{groups.map(g=>
        <button type="button" key={g} aria-pressed={group===g} onClick={()=>change(g)}>{g}</button>)}</div>
      <div role="group" aria-label="Observation window" className="mx-options mx-period">{horizons.map((n,j)=>
        <button key={n} type="button" aria-pressed={period===j} onClick={()=>{
          if(active)setPick(active.ticker);
          setPeriod(j);
        }}>{n}D</button>)}</div>
    </div>
    <div className="mx-tape" aria-label="Market references">{anchors.map(a=>
      <Tape key={a.ticker} asset={a} i={period} choose={()=>change(a.group,a)}/>)}</div>
    <div className="mx-body">
      <section className="mx-card mx-ranking" ref={ranking}>
        <div className="mx-flex">
          <h2>{stocks?"Stock movers":group==="FX"?"Currency pairs":rate?"Treasury yields":"Commodity funds"}</h2>
          <input aria-label="Find an instrument" type="search" placeholder="Find an instrument" value={query} onChange={e=>setQuery(e.target.value)}/>
        </div>
        <div className="mx-sub">{horizons[period]} {period===0?"interval":"intervals"} · {rate?"Change in basis points":stocks?"36 stocks and SPY":group==="FX"?"Return by quoted pair":"Fund returns"}</div>
        <div className="mx-axis mx-rank" aria-hidden="true"><span>Symbol</span><span><i>{signed(-max,rate)}</i><i>0</i><i>{signed(max,rate)}</i></span><span>Change</span></div>
        {rows.map((a,index)=>{
          const n=a.change[period];
          return <button key={a.ticker} type="button" aria-label={"Inspect "+a.ticker}
            aria-pressed={active?.ticker===a.ticker} className={"mx-rank "+tone(n)}
            data-split={stocks&&!expanded&&!needle&&index===6} onClick={()=>inspectAsset(a.ticker)}>
            <span>{a.ticker}<small>{a.name}</small></span>
            <RankBar n={n} limit={max}/><b>{signed(n,rate)}</b>
          </button>;
        })}
        {!rows.length&&<p role="status">No matching instruments in {group}. <button type="button" onClick={()=>setQuery("")}>Clear search</button></p>}
        {stocks&&!needle&&<button className="mx-expand" type="button" onClick={()=>{
          if(outsideMovers)setPick("");
          setFull(!expanded);
        }}>{expanded?"Show six leaders and six laggards":"Show all 37 instruments"}</button>}
      </section>
      <div className="mx-side" ref={side}>
        {active&&<Detail key={active.ticker+period} a={active} i={period}/>}
        {active&&<button type="button" className="mx-back" onClick={()=>{
          const row=ranking.current?.querySelector<HTMLButtonElement>(".mx-rank[aria-pressed=true]");
          row?.focus({preventScroll:true});
          row?.scrollIntoView({block:"center"});
        }}>↑ Back to {active.ticker} in the list</button>}
        <section className="mx-card mx-breadth">
          <div className="mx-flex"><h3>{stocks?"Stock breadth":rate?"Rate direction":group==="FX"?"Pair direction":"Fund breadth"}</h3><span className="mx-label">{horizons[period]}D</span></div>
          <div className="mx-stat"><b>{rising}</b> of {pool.length} {rate?"yields rose":stocks?"stocks advanced":group==="FX"?"pairs rose":"funds advanced"}</div>
          <div className="mx-breadth-bar" aria-hidden="true"><span style={{width:rising/pool.length*100+"%"}}/><i style={{width:falling/pool.length*100+"%"}}/></div>
          <div className="mx-flex mx-legend"><span className="mx-positive">{rising} higher</span><span>{pool.length-rising-falling} flat</span><span className="mx-negative">{falling} lower</span></div>
          <p>{stocks?"Breadth covers the full sample and excludes SPY.":rate?"This counts yield changes independently of bond prices.":group==="FX"?"USD appears on both sides of the quoted pairs. Pair direction depends on the base currency.":"The eight funds track different markets, including energy, metals and agriculture."}</p>
        </section>
      </div>
    </div>
    <details className="mx-card mx-method"><summary>How to read the snapshot</summary>
      <p>All 54 series end on {formatDate(asof,true)}. Each window counts observations in its own trading calendar. Reference rates and market closes occur at different times. Today's basket of stocks was selected retrospectively.</p>
      <p>Select a reference above or a bar to inspect its path. Bars share a symmetric scale within the selected asset class. Tiny nonzero moves occupy at least two pixels. Each reference line uses its own scale. The date slider changes the point on the line while rankings and period returns stay fixed at the archive date.</p>
      <p>Sources include IEX and Yahoo adjusted prices, <a href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html">ECB reference rates ↗</a> and <a href="https://home.treasury.gov/resource-center/data-chart-center/interest-rates">US Treasury par yields ↗</a>.</p>
    </details>
  </>;
}

export default function Markets(){
  const [params]=useSearchParams();
  const key=params.get("view")??"overview";
  const view=Object.hasOwnProperty.call(views,key)?key:"overview";
  return <div className="mx-desk">
    {view!=="quant"&&<header className="mx-flex mx-header">
      <div><span className="mx-label">Sigil &nbsp; / &nbsp; Paper research</span><h1>Markets</h1></div>
      <span className="mx-stamp">{view==="overview"?"Archived close · "+formatDate(asof,true):"Historical study · Paper only"}</span>
    </header>}
    <nav className="mx-tabs" aria-label="Market studies">
      {Object.entries(views).map(([id,label])=><Link key={id} aria-current={view===id?"page":undefined}
        to={id==="overview"?"/markets":"/markets?view="+id}>{label}</Link>)}
    </nav>
    <Suspense fallback={<p role="status">Loading the study…</p>}>
      {view==="quant"?<QuantTerminal key={params.get("instrument")} initialId={params.get("instrument")??undefined}/>:view==="exposure"?<Exposure/>:view==="fed"?<FedBars/>:view==="odds"?<Odds/>:view==="books"?<Books/>:<Overview/>}
    </Suspense>
    <footer className="mx-flex"><span>Historical observations · No broker orders</span><Link to="/paper-league">Paper league ↗</Link></footer>
  </div>;
}
