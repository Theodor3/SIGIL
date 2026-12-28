import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Directional, type DirectionalFeed } from "../components/PaperLeague/Directional";
import { OilStudy } from "../components/PaperLeague/OilStudy";
import archiveUrl from "../components/PaperLeague/replay.json?url";
import longer from "../components/PaperLeague/long.json";
import "../components/PaperLeague/styles.css";

const PricedIn = lazy(() => import("../components/PaperLeague/PricedIn"));
const RegimeStudy = lazy(() => import("../components/PaperLeague/RegimeStudy"));

const books = {
  study:["Study · 21 days","#76eed2","Size all 36 stocks using expected move size and correlation. Reset every 21 sessions."],
  adaptive:["Study · 5 days","#b2a0ff","Use the same estimates and starting weights, but resize every fifth session."],
  equal:["Equal 36","#ffbf69","Give every stock the same weight every 21 sessions. This isolates the effect of sizing."],
  spy:["SPY","#dbdef0","Buy the broad-market ETF once and hold it through the last mark."],
  sector:["Sector leaders","#7cc2fc","Pick the strongest past performer in each of six sectors, equally weighted."],
  risk:["Inverse volatility","#f397bc","Own the six momentum stocks. Give less weight to names with higher 63-session volatility."],
  momentum:["Momentum","#f38772","Hold the top six past performers equally. Rank returns from 126 to 21 sessions before each decision."],
};
type Book = keyof typeof books;
type Summary = {strategy:Book; equity:number; returnPct:number; vsSpyPp:number; maxDrawdownPct:number; cost:number; trades:number; realized:number; unrealized:number};
type Signal = {asof:string; forecast:{ewmaShare:number;skillPct:number|null}; risk:{peerShockCount:number; oilCorrelation:number;oilResidualCorrelation:number|null};
  decisions:{ticker:string;sector:string;weight:number;movePct:number;baselinePct:number;reason:string;peerShock:boolean}[]};
type Simulation = {dates:string[];curves:Record<Book,number[]>; standings:Summary[];reviews:Signal[];
  pending:Partial<Record<Book,Record<string,number>>>;
  trades:{strategy:Book;decisionDate:string;date:string;ticker:string;reason:string;notional:number;cost:number;realized:number;targetWeight:number}[]};
type Archive = Simulation & {roundDigest:string;locked:Signal;weights:Record<Book,Record<string,number>>;lockedUtc:string};
type Feed = {state:string; asof:string|null;expected:string|null;checkedUtc:string|null;roundDigest:string;paperOnly:boolean;result:Simulation|null;pipelineEnabled?:boolean;rebalanceEnabled?:boolean;directional?:DirectionalFeed};
const keys = Object.keys(books) as Book[];
const money = (x:number) => x.toLocaleString("en-US",{style:"currency",currency:"USD"});
const pct = (x:number) => (x>0?"+":"")+x.toFixed(2)+"%";
const tone = (x:number) => x<0?"loss":x>0?"gain":"";
const day = (d:string,year=false) => new Date(d+"T12:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:year?"numeric":undefined,timeZone:"UTC"});
const tag = (b:Book) => <><i style={{background:books[b][1]}}/>{books[b][0]}</>;

function Curve({sim, active}:{sim:Simulation;active:Book}) {
  const [at, setAt] = useState<number|null>(null);
  const last=sim.dates.length-1, index=Math.min(at??last,last);
  const ids = [...new Set<Book>([active,"equal","spy"])];
  const range=ids.flatMap(k=>sim.curves[k]);
  const lo=Math.floor((Math.min(...range)-5)/100)*100;
  const hi=Math.ceil((Math.max(...range)+5)/100)*100;
  const x=(i:number)=>100*i/last, y=(v:number)=>100*(hi-v)/(hi-lo);
  return <div className="pl-curve">
    <div className="pl-row"><b>{day(sim.dates[index],true)}</b><span>{index===0?"Starting cash":money(sim.curves[active][index])}</span></div>
    <div className="pl-plot" onPointerMove={e=>{
      const rect=e.currentTarget.getBoundingClientRect();
      setAt(Math.max(0,Math.min(last,Math.round(last*(e.clientX-rect.left)/rect.width))));
    }} onPointerLeave={()=>setAt(null)}>
      {[0,25,50,75,100].map(n=><div key={n} className="pl-rule" style={{top:n+"%"}}><span>{((hi-(hi-lo)*n/100)/100-100).toFixed(1)}%</span></div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Portfolio returns after costs" role="img">
        {[...ids].reverse().map(k=><polyline key={k} points={sim.curves[k].map((v,i)=>x(i)+","+y(v)).join(" ")}
          fill="none" stroke={books[k][1]} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeWidth={k===active?2.7:1.6} strokeDasharray={k==="spy"?"5 4":undefined}/>)}
      </svg>
      <div className="pl-cross" style={{left:x(index)+"%"}}/>
      {ids.map(k=><span className="pl-point" key={k} style={{background:books[k][1],left:x(index)+"%",top:y(sim.curves[k][index])+"%"}}/>)}
    </div>
    <input aria-label="Inspect session" aria-valuetext={day(sim.dates[index],true)} type="range" min="0" max={last} value={index} onChange={e=>setAt(Number(e.target.value))}/>
    <div className="pl-row pl-dim"><span>{day(sim.dates[0])}</span><span>{day(sim.dates[last])}</span></div>
    <div className="pl-legend">{ids.map(k=><span key={k}>{tag(k)} <b>{pct(sim.curves[k][index]/100-100)}</b></span>)}</div>
  </div>;
}

function Results({sim}:{sim:Simulation}) {
  const [active,select]=useState<Book>("study");
  const [filter,setFilter]=useState("");
  const [limit,show]=useState(10);
  const row=sim.standings.find(s=>s.strategy===active)!;
  const isStudy=active==="study"||active==="adaptive";
  const fills=new Map(sim.trades.filter(t=>t.strategy===active).map(t=>[t.decisionDate,t.date]));
  const reviews=sim.reviews.filter(s=>fills.has(s.asof)||(s.asof===sim.dates[sim.dates.length-1]&&sim.pending?.[active]));
  const trades=sim.trades.filter(t=>t.strategy===active&&t.ticker.includes(filter.toUpperCase().trim())).reverse();
  return <>
    <div className="pl-grid">
      <section><h2>Net return</h2><Curve sim={sim} active={active}/></section>
      <section><h2>Standings</h2><p>Select a portfolio to see its curve and trades.</p>
        <div className="pl-rank pl-caption"><span>Portfolio</span><span>Net</span><span>Drawdown</span><span>Costs</span></div>
        {sim.standings.map(r=><button key={r.strategy} className="pl-rank" aria-pressed={r.strategy===active} onClick={()=>{select(r.strategy);setFilter("");show(10)}}>
          <span>{tag(r.strategy)}</span><b className={tone(r.returnPct)}>{pct(r.returnPct)}</b><span>{r.maxDrawdownPct.toFixed(2)}%</span><span>{money(r.cost)}</span>
        </button>)}
      </section>
    </div>
    <section className="pl-ticket"><div className="pl-row"><h2>{tag(active)}</h2><strong>{money(row.equity)}</strong></div>
      <p>{books[active][2]}</p>
      <div className="pl-legend"><span>Realized <b>{money(row.realized)}</b></span><span>Unrealized <b>{money(row.unrealized)}</b></span><span>vs SPY <b>{row.vsSpyPp.toFixed(2)} pp</b></span></div>
      <details><summary>Review {row.trades} simulated trades</summary>
        <label>Filter by ticker <input type="search" value={filter} maxLength={6} onChange={e=>{setFilter(e.target.value);show(10)}}/></label>
        <div className="pl-scroll"><table><thead><tr>{["Decision","Next open","Ticker","Action","Target","Traded","Cost","Realized"].map(s=><th key={s}>{s}</th>)}</tr></thead>
        <tbody>{trades.slice(0,limit).map(t=><tr key={t.ticker+t.date}><td>{day(t.decisionDate)}</td><td>{day(t.date)}</td><td>{t.ticker}</td><td>{t.reason}</td><td>{(t.targetWeight*100).toFixed(2)}%</td><td>{money(t.notional)}</td><td>{money(t.cost)}</td><td>{money(t.realized)}</td></tr>)}</tbody></table></div>
        {trades.length===0?<p>No trades match.</p>:trades.length>limit&&<button className="pl-btn" onClick={()=>show(limit+25)}>Show more</button>}
      </details>
    </section>
    {isStudy&&reviews.length>0&&<Evidence key={active} items={reviews} book={active} fills={fills}/>}
  </>;
}

function Evidence({items,book,fills}:{items:Signal[];book?:Book;fills?:Map<string,string>}) {
  const [choice,choose]=useState("");
  const [all,expand]=useState(false);
  const s=items.find(z=>z.asof===choice)??items[items.length-1];
  const opened=fills?.get(s.asof);
  const sorted=[...s.decisions].sort((a,b)=>b.weight-a.weight);
  const rows=all?sorted:[...sorted.slice(0,3),...sorted.slice(-3)];
  const skill=s.forecast.skillPct;
  return <section>
    <div className="pl-row"><h2>Why these weights?</h2><label>Signal close <select value={s.asof} onChange={e=>choose(e.target.value)}>
      {[...items].reverse().map(z=><option value={z.asof} key={z.asof}>{day(z.asof,true)}</option>)}</select></label></div>
    <p>{book?books[book][0]:"Both study portfolios"} · {day(s.asof,true)} close · {opened?"Simulated at the "+day(opened,true)+" open":book?"Target for the next open · pending":"Locked starting targets"}</p>
    <div className="pl-notes">
      <p><Link to="/experiments/MOVE-SIZE-001">52 · Move size ↗</Link>
        The faster forecast had {skill==null?"no comparable error":Math.abs(skill).toFixed(2)+"% "+(skill>=0?"less":"more")+" squared error"} over 63 sessions. It gets {(100*s.forecast.ewmaShare).toFixed(1)}% of the blend. This predicts the size of a move, not its direction.</p>
      <p><Link to="/experiments/MARKET-LEAD-LAG-001">51 · Covariance ↗</Link>
        The model scales positions down when stocks tend to move together. It halves off-diagonal correlations to limit estimation noise and caps any name at 5.56%.</p>
    </div>
    <p>Study portfolio targets at this close. The move estimate covers one session. Equal weight is 2.78%.</p>
    <div className="pl-tickers">{rows.map(r=><div key={r.ticker}>
      <b>{r.ticker}</b><span>{r.movePct.toFixed(2)}% move</span>
      <div className="pl-bar"><div style={{width:r.weight*1800+"%"}}/></div>
      <b>{(100*r.weight).toFixed(2)}%</b><small>{r.sector} · {r.reason}</small>
    </div>)}</div>
    <button className="pl-btn" onClick={()=>expand(!all)}>{all?"Show six":"Show all 36"}</button>
    <details><summary>Which findings stayed out of the orders?</summary>
      <p><Link to="/experiments/OIL-RESIDUALS-001">53 · Oil stocks</Link> &nbsp; XOM and CVX correlation was {s.risk.oilCorrelation.toFixed(2)}, or {s.risk.oilResidualCorrelation?.toFixed(2)??"unavailable"} after controls. No lead trade.</p>
      <p><Link to="/experiments/PEER-TAIL-001">54 · Peer shocks</Link> &nbsp; {s.risk.peerShockCount} of 36 names flagged. The earlier timing test failed, so a flag cannot force an exit.</p>
      <p><Link to="/experiments/CUSTOMER-LINKS-001">55 · Customers</Link> lacked sales coverage. <Link to="/experiments/OPTION-SPREADS-001">56 · Options</Link> lacked synchronized execution evidence. Both stay out.</p>
    </details>
  </section>;
}

function LongRun(){
  const [metric,change]=useState(0);
  return <section><div className="pl-row"><h2>The 901-session check</h2>
    <select aria-label="Long-run metric" value={metric} onChange={e=>change(Number(e.target.value))}><option value={0}>Net return</option><option value={1}>Max drawdown</option><option value={2}>Trading costs</option></select></div>
    <p>Equal weighting earned more in all four periods. Both study portfolios had smaller peak-to-trough losses in every period. Faster updates more than doubled costs over the full run.</p>
    <div className="pl-scroll"><table><thead><tr><th>Period</th><th>Equal 36</th><th>Study · 21 days</th><th>Study · 5 days</th><th>SPY</th></tr></thead>
    <tbody>{longer.map(row=><tr key={row.start+row.end}><td>{row.sessions===901?"Full period":day(row.start,true)+" – "+day(row.end,true)}</td>
      {(["equal","study","adaptive","spy"] as const).map(k=><td key={k}>{metric===2?money(row.books[k][metric]):metric===1?row.books[k][1].toFixed(2)+"%":pct(row.books[k][0])}</td>)}</tr>)}</tbody></table></div>
    <small>Archived Yahoo adjusted prices, May 2023 to December 2026. Each short period starts fresh. The full period runs continuously. The universe was selected with hindsight and overlaps the recent replay.</small>
  </section>;
}

function Dashboard({data,feed}:{data:Archive;feed:Feed|null|undefined}){
  const [mode,setMode]=useState<"replay"|"round"|"history"|null>(null);
  const valid=feed?.paperOnly===true&&feed.roundDigest===data.roundDigest?feed:null;
  const [lastGood,remember]=useState<Feed|null>(null);
  const stale=!!lastGood?.result&&(!valid?.result||(valid.asof??"")<(lastGood.asof??""));
  const scored=stale?lastGood:valid;
  const status=valid?.state;
  const current=scored?.result;
  useEffect(()=>{
    if(valid?.result&&!stale)remember(valid);
    // Choose once. A polling failure must never replace a running test with history.
    if(feed!==undefined)setMode(previous=>previous??(current?"round":"replay"));
  },[feed,current,valid,stale]);
  const view=mode??(current?"round":"replay");
  const warning=stale?"Refresh failed or behind. Showing the last verified scores.":feed===undefined?"Checking forward scores…":
    !valid?"Feed unavailable. The saved replay remains available.":status==="missing_config"?"Market data is unconfigured. No scoring yet.":
    status==="partial"||status==="unavailable"?"Incomplete prices. Scores stop at the last complete session.":"";
  const sim=view==="round"?current:data;
  return <div className="paper-lab">
    <header><div className="pl-row"><span className="pl-kicker">SIGIL &nbsp; / &nbsp; PAPER ONLY</span><span className="pl-stamp">7 portfolios · $10,000 each</span></div>
      <h1>Paper league</h1>
      <p>Can sizing stocks by forecast risk beat buying them equally? Two study portfolios test the same rule with different trading frequencies.</p>
    </header>
    <div className="pl-status" role="status"><b>Dec 28 – Jan 28</b><span>{warning||(status==="complete"?"Round complete":current?"Scoring in progress":"Waiting for the first completed session")}</span>
      <small>{scored?.asof?"Last open scored "+day(scored.asof,true):warning?"Score unavailable":"No scored opens"} · IEX after 4:20 pm ET</small></div>
    <div className="pl-modes">{(["round","replay","history"] as const).map((v,i)=><button key={v} aria-pressed={view===v} onClick={()=>setMode(v)}>{["Forward test","2026 replay","Longer test"][i]}</button>)}</div>
    {view==="history"?<LongRun/>:<>
      <div className="pl-row pl-context"><b>{view==="round"?"Dec 28, 2026 – Jan 28, 2027":"Jul 10 – Dec 24, 2026"}</b><span>{view==="round"?"Opening marks · 21 intervals":"Retrospective · final close"}</span></div>
      {sim?<Results key={view} sim={sim}/>:<>
      <section><h2>Starting allocations</h2><p>Locked {new Date(data.lockedUtc).toLocaleString("en-US",{timeZone:"America/New_York"})} ET. {warning?"Initial targets only. Current scores could not be verified.":"All seven begin in cash. No forward return is available yet."}</p>
        {keys.map(k=><details key={k}><summary>{tag(k)}</summary><p>{books[k][2]}</p><p>{(k==="study"||k==="adaptive"?data.locked.decisions.map(r=>[r.ticker,r.weight] as const):Object.entries(data.weights[k])).map(([t,w])=>t+" "+(w*100).toFixed(2)+"%").join("  ·  ")}</p></details>)}
      </section>
      <Evidence items={[data.locked]}/>
      </>}
    </>}
    <footer>Independent simulations using fractional units and 0.10% per purchase or sale. Signals use completed closes and trade at the next opening mark. The 5-day and 21-day schedules count trading sessions. No forced liquidation, leverage, short positions or broker orders. {view!=="history"&&"IEX adjusted daily bars from Alpaca. Prices can be revised. All 36 stocks were chosen retrospectively."}
      <details><summary>Scoring and account status</summary>
        <p>Sigil checks for completed sessions automatically. If any price is missing, every portfolio stops at the last common opening mark. The server recalculates this round from one set of adjusted prices.</p>
        <p>Last data check · {valid?.checkedUtc?new Date(valid.checkedUtc).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET":"None yet"}<br/>Expected through · {valid?.expected?day(valid.expected,true):"Awaiting a completed session"}</p>
        {valid?.rebalanceEnabled!==undefined&&<p>Separate paper account settings · Pipeline {valid.pipelineEnabled?"on":"off"} · Automatic rebalancing {valid.rebalanceEnabled?"on":"off"}. The league never submits an order.</p>}
      </details>
    </footer>
  </div>;
}

export default function PaperLeague() {
  const [params]=useSearchParams();
  const signals=params.get("group")==="signals";
  const oil=params.get("group")==="oil";
  const pricing=params.get("group")==="pricing";
  const regimes=params.get("group")==="regimes";
  const [data,setData]=useState<Archive|null>(null),[feed,setFeed]=useState<Feed|null|undefined>(undefined);
  const [error,fail]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    const read=async(url:string)=>{
      const r=await fetch(url,{signal:ctrl.signal,cache:"no-store"});
      if(!r.ok) throw Error("No data");
      return r.json();
    };
    void read(archiveUrl).then(setData).catch(()=>{if(!ctrl.signal.aborted)fail(true)});
    const refresh=()=>void read("/api/paper-league").then(setFeed).catch(()=>{if(!ctrl.signal.aborted)setFeed(null)});
    refresh();
    const timer=setInterval(refresh,300000);
    return ()=>{ctrl.abort();clearInterval(timer)};
  },[]);
  return <>
    <nav className="dl-switch" aria-label="Paper competitions">
      <Link aria-current={!signals&&!oil&&!pricing&&!regimes?"page":undefined} to="/paper-league">Risk &amp; momentum</Link>
      <Link aria-current={signals?"page":undefined} to="/paper-league?group=signals">Signal contest</Link>
      <Link aria-current={oil?"page":undefined} to="/paper-league?group=oil">Oil &amp; earnings</Link>
      <Link aria-current={pricing?"page":undefined} to="/paper-league?group=pricing">Priced in?</Link>
      <Link aria-current={regimes?"page":undefined} to="/paper-league?group=regimes">Market regimes</Link>
      <Link to="/markets?view=books">Cross-asset replay</Link>
    </nav>
    {regimes?<Suspense fallback={<p role="status">Loading market regimes.</p>}><RegimeStudy/></Suspense>:
      pricing?<Suspense fallback={<p role="status">Loading the earnings study.</p>}><PricedIn/></Suspense>:
      oil?<OilStudy/>:signals?<Directional feed={feed?.paperOnly===true?feed.directional:undefined}/>:
      error?<p role="alert">Unable to load the paper replay. Reload to retry.</p>:
      data?<Dashboard data={data} feed={feed}/>:<p role="status">Loading portfolios…</p>}
  </>;
}
