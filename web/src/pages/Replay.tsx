import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import fed from "../data/fedEvents.json";
import tape from "../data/crossReplay.json";
import corn from "../data/cornReplay.json";
import rides from "../data/transitRows.json";
import nyc from "../data/transitSummary.json";
import uk from "../data/sterlingSummary.json";
import gbp from "../data/sterlingRows.json";
import { readOdds, type PrivateOdds } from "../lib/replayOdds";
import stock from "../data/volumeHistory.json";
import "./Replay.css";

const tracks = { corn: "Corn planting", cross: "Dollar and CORN", fed: "Fed decisions", odds: "Rate thresholds", sterling: "Sterling", transit: "NYC subway", volume:"Equities" };
const colors = ["#bade8f", "#7fcbeb", "#edb975", "#bda5fc"];
const pct = (v:number|null) => v === null ? "—" : (v > 0 ? "+" : "") + v.toFixed(2) + "%";
const number = (v:number) => v.toLocaleString("en-US",{maximumFractionDigits:2});
const mean = (values:number[]) => values.reduce((a,b)=>a+b,0)/values.length;

function Stats({items}:{items:[string,string][]}) {
  return <dl className="rp-stats">{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function Switch({label,value,options,change}:{label:string,value:string,options:string[],change:(s:string)=>void}){
  return <div role="group" aria-label={label} className="rp-switch">{options.map(k=><button key={k} type="button" aria-pressed={value===k} onClick={()=>change(k)}>{k}</button>)}</div>;
}
function Table({heads,children}:{heads:string[],children:ReactNode}) {
  return <div className="rp-scroll" tabIndex={0} role="region" aria-label={heads.join(", ")}><table><thead><tr>{heads.map(k=><th key={k} scope="col">{k}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

type Trace={name:string,values:number[]};
function Plot({series,dates,unit,domain,description}:{series:Trace[],dates:string[],unit:string,domain?:[number,number],description:string}){
  const [pos,set]=useState<number|null>(null);
  const i=Math.min(pos??dates.length-1,dates.length-1);
  const values=series.flatMap(s=>s.values);
  const low=domain?.[0]??Math.floor(Math.min(0,...values)/5)*5;
  const high=domain?.[1]??Math.max(5,Math.ceil(Math.max(0,...values)/5)*5);
  const x=(k:number)=>64+792*k/Math.max(dates.length-1,1);
  const y=(v:number)=>230-205*(v-low)/(high-low);
  return <figure className="rp-plot">
    <figcaption>{description}</figcaption>
    <div className="rp-legend"><b>{dates[i]}</b>{series.map((s,j)=><span key={s.name} style={{color:colors[j]}}>{s.name} <strong>{number(s.values[i])}{unit}</strong></span>)}</div>
    <svg viewBox="0 0 890 267" role="img" aria-label={description} onPointerMove={event=>{
      const box=event.currentTarget.getBoundingClientRect();
      set(Math.max(0,Math.min(dates.length-1,Math.round(((event.clientX-box.left)*890/box.width-64)/792*(dates.length-1)))));
    }}>
      {[0,1,2,3,4].map(j=>{const v=low+(high-low)*j/4;return <g key={j}><path d={`M64 ${y(v)} H856`} stroke="#34463e"/><text x={53} y={y(v)+5} textAnchor="end">{number(v)}{unit}</text></g>})}
      {low<0 && <path d={`M64 ${y(0)} H856`} stroke="#91a99a" strokeDasharray="3 4"/>}
      {series.map((s,j)=><g key={s.name}>
        <polyline fill="none" stroke={colors[j]} strokeWidth={j===0?3.1:2.3} strokeDasharray={["","8 4","2 4","11 4 2 4"][j]} strokeLinejoin="round" points={s.values.map((v,k)=>x(k)+","+y(v)).join(" ")}/>
        {dates.length<25&&s.values.map((v,k)=><circle key={k} cx={x(k)} cy={y(v)} r="3" fill={colors[j]}/>)}
      </g>)}
      <path stroke="#e1ecde" strokeDasharray="2 4" d={`M${x(i)} 22 V234`}/>
      {series.map((s,j)=><circle key={s.name} cx={x(i)} cy={y(s.values[i])} r="5" fill={colors[j]} stroke="#111c18" strokeWidth="2"/>)}
      {[...new Set([0,Math.floor(dates.length/2),dates.length-1])].map(k=><text key={k} x={x(k)} y="257" textAnchor={k===0?"start":k===dates.length-1?"end":"middle"}>{dates[k]}</text>)}
    </svg>
    <input type="range" min={0} max={dates.length-1} value={i} onChange={e=>set(Number(e.target.value))} aria-label="Inspect date" aria-valuetext={dates[i]+" "+series.map(s=>s.name+" "+number(s.values[i])+unit).join(", ")}/>
  </figure>;
}

type Summary = Record<string,{n:number,trades:number,hit:number,meanBp:number|null,totalPct:number|null,drawdownPct:number|null}>;
function Results({stats}:{stats:Summary}){
  return <Table heads={["Rule","Entries","Net wins","Mean / window","Compounded","Drawdown"]}>{Object.entries(stats).map(([name,s])=>
    <tr key={name}><th scope="row">{name}</th><td>{s.trades} / {s.n}</td><td>{s.hit}</td><td>{s.meanBp===null?"—":s.meanBp.toFixed(1)+" bp"}</td><td>{pct(s.totalPct)}</td><td>{pct(s.drawdownPct)}</td></tr>)}</Table>;
}
function Cost({fee,set}:{fee:string,set:(s:string)=>void}){
  return <div className="rp-control">Round trip <Switch label="Round trip cost" value={fee+" bp"} options={["10 bp","25 bp"]} change={s=>set(s.split(" ")[0])}/></div>;
}

function Crop(){
  const [year,select]=useState(String(corn.rows[corn.rows.length-1].week.slice(0,4)));
  const [fee,set]=useState("10");
  const rows=corn.rows.filter(r=>r.week.startsWith(year));
  const years=[...new Set(corn.rows.map(r=>r.week.slice(0,4)))];
  const errors=rows.map(r=>Math.abs(r.predicted-r.actual));
  const base=rows.map(r=>Math.abs(r.benchmark-r.actual));
  const seasons=years.map(y=>{
    const season=corn.rows.filter(r=>r.week.startsWith(y));
    const error=(key:"predicted"|"benchmark")=>mean(season.map(r=>Math.abs(r[key]-r.actual)));
    return {year:y,n:season.length,model:error("predicted"),calendar:error("benchmark")};
  });
  return <>
    <div className="rp-control"><h1>How much corn was planted by next Sunday?</h1><label>Season <select value={year} onChange={e=>select(e.target.value)}>{years.map(y=><option key={y}>{y}</option>)}</select></label></div>
    <p>Compare consecutive USDA reports issued April 1 through June 14. The next report supplies the outcome for the 18-state aggregate. Errors are percentage points of acreage. Some planting continues after this window.</p>
    <Stats items={[[year+" forecasts",String(rows.length)],["Mean absolute error",mean(errors).toFixed(2)+" pp"],["Baseline error",mean(base).toFixed(2)+" pp"]]}/>
    <Plot key={year} description="Share of corn acreage planted · target week ending" dates={rows.map(r=>r.targetWeek)} domain={[0,100]} unit="%" series={[{name:"Actual",values:rows.map(r=>r.actual)},{name:"Forecast",values:rows.map(r=>r.predicted)},{name:"Baseline",values:rows.map(r=>r.benchmark)}]}/>
    <p className="rp-note">Across {corn.summary.n} forecasts, mean error was {corn.summary.mae.toFixed(2)} pp versus {corn.summary.benchmarkMae.toFixed(2)} pp for the calendar baseline. The model beat it in {seasons.filter(r=>r.model<r.calendar).length} of {seasons.length} seasons and lost every year from 2023 through 2026.</p>
    <details><summary>Check the result season by season</summary>
      <Table heads={["Season","Forecasts","Model error","Calendar error","Lower error"]}>{seasons.map(s=><tr key={s.year}><th scope="row">{s.year}</th><td>{s.n}</td><td>{s.model.toFixed(2)} pp</td><td>{s.calendar.toFixed(2)} pp</td><td>{s.model<s.calendar?"Model":s.model>s.calendar?"Calendar":"Tie"}</td></tr>)}</Table>
    </details>
    <details><summary>Forecast method and original reports</summary><p>{corn.method} {corn.benchmark} {corn.caveat}</p>
      <Table heads={["Report","Week ending","Forecast","Baseline","Actual","Next report"]}>{rows.map(r=><tr key={r.week}><td><a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.asOf}</a></td><td>{r.targetWeek}</td><td>{number(r.predicted)}%</td><td>{number(r.benchmark)}%</td><td>{r.actual}%</td><td><a href={r.targetUrl} target="_blank" rel="noreferrer">{r.targetAsOf}</a></td></tr>)}</Table>
    </details>
    <div className="rp-control"><h2>Did a slow week lift the CORN fund?</h2><Cost fee={fee} set={set}/></div>
    <p>Buy when reported progress falls short of the prior forecast. Enter at the next US close after the outcome release and exit three sessions later. Compare with buying every report and buying agriculture or US equities on the same slow weeks.</p>
    <Results stats={tape.cropResults[fee as "10"|"25"]}/>
    <p>{tape.cropEvents.length} comparable weeks across all seasons. {tape.skips.length} skipped. Cash earns zero. The date rule uses printed release days and assumes next-session availability. The fund holds futures and can diverge from cash corn.</p>
    <details><summary>Price windows and exclusions</summary>
      <Table heads={["Release","Actual − forecast","Entry","Exit","CORN gross","DBA gross","SPY gross"]}>{tape.cropEvents.map(e=><tr key={e.release}><td>{e.release}</td><td>{number(e.surprise)} pp</td><td>{e.entry}</td><td>{e.exit}</td><td>{pct(e.CORN/100)}</td><td>{pct(e.DBA/100)}</td><td>{pct(e.SPY/100)}</td></tr>)}</Table>
      <p>{(tape.skips as string[][]).map(row=>row.join(" · ")).join(", ")||"All windows matched."}</p>
    </details>
    <Link className="rp-link" to="/experiments/CROP-SPATIAL-ALIGNMENT-001">Explore the original 18-state planting chart →</Link>
  </>;
}

function Cross(){
  const [period,choose]=useState("2023 onward"); const [fee,set]=useState("10");
  const stats=tape.periods[period as keyof typeof tape.periods][fee as "10"|"25"];
  const windows=tape.windows.filter(w=>period==="2023 onward"?w.decision>="2023":w.exit<"2023");
  const series=Object.keys(stats).map((name,j)=>{
    let nav=1;
    return {name,values:[0,...windows.map(w=>{if([true,w.trend,w.fx,w.both][j])nav*=1+(w.CORN-Number(fee))/10000;return 100*(nav-1)})]};
  });
  return <>
    <h1>Does a weaker dollar improve corn momentum?</h1>
    <p>Test a rising euro and rising CORN fund separately, then require both. Each signal compares 20 prior observations. The FX observation predates the US decision. Buy at the next close and hold for five sessions.</p>
    <div className="rp-control"><Switch label="Period" value={period} options={Object.keys(tape.periods)} change={choose}/><Cost fee={fee} set={set}/></div>
    <Plot key={period} series={series} unit="%" dates={[windows[0].entry,...windows.map(w=>w.exit)]} description="Compounded net return · each period starts at zero"/>
    <Results stats={stats}/>
    <p className="rp-note">The combined rule lost money in the later period at both costs. It also took fewer trades. Keep the rules separate for comparison.</p>
    <p>Each five-session window pays its own round trip, including consecutive trades. Idle cash earns zero. Drawdown uses window ends. The adjusted prices were downloaded later. This retrospective split excludes {tape.boundaryExclusions.length} windows spanning the start of 2023.</p>
    <details><summary>Inspect {windows.length} windows</summary><Table heads={["FX date","Decision","Enter","Exit","Trend","Euro up","CORN gross"]}>{windows.map(w=><tr key={w.entry}><td>{w.fxDate}</td><td>{w.decision}</td><td>{w.entry}</td><td>{w.exit}</td><td>{w.trend?"Yes":"No"}</td><td>{w.fx?"Yes":"No"}</td><td>{pct(w.CORN/100)}</td></tr>)}</Table></details>
    <h2>Who held the risk in 2025?</h2>
    <Plot description="CBOT corn · managed money net contracts as % of open interest" dates={tape.positions.map(p=>p.date)} unit="%" series={[{name:"Net share",values:tape.positions.map(p=>p.share)}]}/>
    <p>These CFTC dates describe positions. Release times require a separate calendar. No positioning data enters the trade test.</p>
  </>;
}

function Fed(){
  const [filter,set]=useState("All");const rows=fed.events.filter(r=>filter==="All"||r.action===filter.toLowerCase());
  const active=rows.filter(r=>r.signed_basket_pct!==null);
  return <>
    <h1>Did markets follow the Fed?</h1>
    <p>{fed.method} Measure from the first observation after the meeting through the fifth observation after entry.</p>
    <Switch label="Decision type" options={["All","Raise","Cut","Hold"]} value={filter} change={set}/>
    <Stats items={[["Meetings",String(rows.length)],["Positive moves",active.length?active.filter(r=>r.signed_basket_pct!>0).length+" / "+active.length:"No trade"],["Mean signed move",active.length?pct(mean(active.map(r=>r.signed_basket_pct!))):"—"]]}/>
    {active.length>0&&<Plot key={filter} description="Five-observation basket move · equally spaced decisions" unit="%" dates={active.map(r=>r.date)} series={[{name:"After decision",values:active.map(r=>r.signed_basket_pct!)},{name:"Earlier comparison",values:active.map(r=>r.placebo_pct!)}]}/>}
    <p className="rp-note">The rule failed across all rate changes. The earlier comparison uses the later decision’s sign and could never have been traded. Market expectations and execution costs are missing.</p>
    <Table heads={["Fed release","Move","Target","EUR/USD","GBP/USD","USD/JPY","SPY","Basket"]}>{rows.map(r=><tr key={r.date}><td><a href={r.source} target="_blank" rel="noreferrer">{r.date}</a></td><td>{r.action}</td><td>{r.lower_pct}–{r.upper_pct}%</td><td>{pct(r.eurusd_pct)}</td><td>{pct(r.gbpusd_pct)}</td><td>{pct(r.usdjpy_pct)}</td><td>{pct(r.spy_pct)}</td><td>{pct(r.signed_basket_pct)}</td></tr>)}</Table>
    <p>All 32 statements were checked against implementation notes. Local Gemma extracted {fed.model.matched} of {fed.model.total} selected decisions correctly. The study uses deterministic parsing. FX and SPY use different observation clocks.</p>
  </>;
}

function Depth({depth}:{depth?:PrivateOdds["depth"]}){
  const [size,setSize]=useState("100");
  const [sample,setSample]=useState("First");
  const index=sample==="First"?0:1;
  const book=depth?.snapshots[index];
  const summary=tape.odds.captures[index];
  const outcome=summary.sizes.find(x=>x.requested===Number(size))!;
  const price=(n:number|null)=>n===null?"—":n.toFixed(3).replace(/\.?0+$/,"")+"¢";
  return <>
    <h2>How many contracts were actually offered?</h2>
    <p>Two near-term meetings, five thresholds each. Each hypothetical order buys up to ten displayed levels. These captures are separate from the meeting list above.</p>
    <div className="rp-control">
      <div className="rp-control">Capture <Switch label="Book capture" options={["First","Second"]} value={sample} change={setSample}/></div>
      <div className="rp-control">Yes contracts <Switch label="Hypothetical size" options={["10","100"]} value={size} change={setSize}/></div>
    </div>
    <Stats items={[["Orders tested",String(summary.total)],["Fully fillable",String(outcome.full)],["At best ask",String(outcome.atBest)]]}/>
    {book && <Table heads={["Threshold contract","Bid","Best ask","At best ask","Fillable","Avg. paid","Impact","Received UTC"]}>{book.rows.map(q=>{
      const f=q.fills.find(x=>x.requested===Number(size))!;
      return <tr key={q.ticker}><th scope="row">{q.ticker}</th><td>{price(q.bidCents)}</td><td>{price(q.askCents)}</td><td>{number(q.offers[0]?.size??0)}</td><td>{number(f.filled)} / {size}</td><td>{price(f.averageCents)}</td><td>{price(f.impactCents)}</td><td>{q.receivedUtc.slice(11,23)}</td></tr>;
    })}</Table>}
    <p>Capture began {summary.startedUtc.slice(0,19).replace("T"," ")} UTC. The calculation excludes fees, latency and cancellations. Liquidity between observations is unknown. <a href="https://docs.kalshi.com/api-reference/market/get-market-orderbook" target="_blank" rel="noreferrer">Order book specification</a></p>
  </>;
}

function Odds(){
  const [local,setLocal]=useState<PrivateOdds>();
  const [loading,setLoading]=useState(false);
  const [error,fail]=useState(false);
  async function read(files: File[]) {
    setLoading(true);
    fail(false);
    try {setLocal(await readOdds(files,tape.odds));}
    catch {fail(true);}
    finally {setLoading(false);}
  }
  const meetings=tape.odds.meetings.map(m=>m.event);
  const [event,set]=useState(meetings[0]);const [liquid,toggle]=useState(false);
  const stats=tape.odds.meetings.find(m=>m.event===event)!;
  const all=local?.quotes.filter(q=>q.event===event)??[];const active=all.filter(q=>q.twoSided);
  const view=liquid?active:all;
  return <>
    <h1>Where are both sides quoting?</h1>
    <p>Kalshi’s Fed contracts settle on whether the upper bound exceeds a threshold. Each row is a separate yes contract. The thresholds overlap, so adding prices gives a meaningless total.</p>
    <div className="rp-control"><label>Meeting <select value={event} onChange={e=>set(e.target.value)}>{meetings.map(k=><option key={k}>{k}</option>)}</select></label>{local && <label><input type="checkbox" checked={liquid} onChange={e=>toggle(e.target.checked)}/> Two-sided only</label>}</div>
    <Stats items={[["Thresholds on page",String(stats.total)],["Two-sided",String(stats.twoSided)],["24h contracts",number(stats.dayVolume)]]}/>
    {!local && <p>Open both original December 22 files to inspect individual contracts and depth. Files stay in this tab.</p>}
    {local ? <button onClick={()=>setLocal(undefined)}>Clear local quotes</button> :
      <label>Load crossMarket.json and fedDepth.json <input type="file" accept=".json" multiple disabled={loading} onChange={e=>{
        const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value="";if(files.length)void read(files);
      }}/></label>}
    {error && <p role="alert">Select both matching files from the original study. Only the summary is shown.</p>}
    {local && <>
    <p className="rp-note">Saved {tape.sources["kalshi.json"].received.slice(0,16).replace("T"," ")} UTC · {local.quotes.length} contracts on one API page. Coverage may be partial. No live feed, independent fair odds or fill guarantee.</p>
    {view.length?<Table heads={["Above","Yes bid → ask","Spread","Bid size","Ask size","24h vol.","Open interest"]}>{view.map(q=><tr key={q.ticker}><th scope="row">{q.strike.toFixed(2)}%</th><td>{q.twoSided?<>{q.bid}¢ → {q.ask}¢<span className="rp-spread"><i style={{left:q.bid+"%",width:(q.ask-q.bid)+"%"}}/></span></>:"One-sided / empty"}</td><td>{q.twoSided?number(q.ask-q.bid)+"¢":"—"}</td><td>{number(q.bidSize)}</td><td>{number(q.askSize)}</td><td>{number(q.dayVolume)}</td><td>{number(q.oi)}</td></tr>)}</Table>:<p>No two-sided quotes for this expiry on the captured page.</p>}
    <details><summary>Resolution rules by contract</summary>{all.map(q=><p key={q.ticker}><b>{q.ticker}</b> · {q.rules}</p>)}</details>
    <p>Top-of-book sizes can disappear. Historical volume measures activity, not the amount available to buy now. A paper order would need a fresh timestamped book, fees and a limit price.</p>
    </>}
    <Depth depth={local?.depth}/>
  </>;
}

function Transit(){
  const [group,set]=useState("All days");
  const rows=rides.filter(r=>group==="All days"||r.group===(group==="Wet days"?"wet":"other"));
  const mae=(k:"calendar_only"|"with_precip")=>number(Math.round(mean(rows.map(r=>Math.abs(r.rides-r[k])))));
  return <>
    <h1>Does rainfall explain subway demand?</h1>
    <p>Join MTA citywide subway trips with Central Park precipitation on 1,096 dates. Start with the median of the last eight matching weekdays. Learn separate adjustments for days with at least 10 mm of precipitation and all other days in 2023–24. Check 2025 separately.</p>
    <Switch label="Weather filter" options={["All days","Wet days","Other days"]} value={group} change={set}/>
    <Stats items={[["2025 days",String(rows.length)],["Calendar error",mae("calendar_only")],["Weather error",mae("with_precip")]]}/>
    <Plot key={group} description="Daily subway rides · millions · selected days evenly spaced" dates={rows.map(r=>r.date)} unit="m" series={[{name:"Actual",values:rows.map(r=>r.rides/1e6)},{name:"Calendar",values:rows.map(r=>r.calendar_only/1e6)},{name:"Weather",values:rows.map(r=>r.with_precip/1e6)}]}/>
    <p className="rp-note">The weather adjustment increased mean absolute error by 0.94% overall and 15.70% on wet days. Actual precipitation is only known after the fact. Citywide trips cannot establish visits to a specific business.</p>
    <details><summary>Daily observations and estimates</summary><Table heads={["Day","Total rides","Precipitation","Calendar","Adjusted"]}>{rows.map(r=><tr key={r.date}><td>{r.date}</td><td>{number(r.rides)}</td><td>{r.mm} mm</td><td>{number(Math.round(r.calendar_only))}</td><td>{number(Math.round(r.with_precip))}</td></tr>)}</Table></details>
  </>;
}

function Sterling(){
  const [period,choose]=useState("2020-26");
  const [omit,change]=useState(false);
  const rows=gbp.filter(r=>(r.event>="2020")===(period==="2020-26")&&!(omit&&r.event.startsWith("2020-03")));
  const strategies=[["Rate surprise","surprise_bp"],["Prior momentum","momentum_bp"],["Always long GBP","long_bp"]] as const;
  return <>
    <h1>Did UK rate surprises predict sterling?</h1>
    <p>Use the one-month overnight index swap change around each Bank of England announcement. For moves of at least one basis point, follow the direction in GBP/USD. Measure from the next US noon reference rate to five observations later.</p>
    <div className="rp-control"><Switch label="Period" options={Object.keys(uk.periods)} value={period} change={choose}/>
      {period==="2020-26"&&<label><input type="checkbox" checked={omit} onChange={e=>change(e.target.checked)}/> Exclude March 2020</label>}</div>
    <Plot key={period+omit} description="Gross move per event · basis points" dates={rows.map(r=>r.event)} unit="" series={strategies.map(([name,k])=>({name,values:rows.map(r=>r[k])}))}/>
    <Table heads={["Rule","Events","Gross wins","Mean bp","Net at 5 bp","Net at 15 bp"]}>{strategies.map(([name,k])=>{
      const net=(fee:number)=>mean(rows.map(r=>r[k]-(k==="momentum_bp"&&!r.momentum_active?0:fee))).toFixed(2);
      return <tr key={k}><th scope="row">{name}</th><td>{rows.length}</td><td>{rows.filter(r=>r[k]>0).length}</td><td>{net(0)}</td><td>{net(5)}</td><td>{net(15)}</td></tr>;
    })}</Table>
    <p className="rp-note">Only {uk.retained} of {uk.source_events} events qualified. March 2020 changes which rule leads in the later period. Exclusion is a sensitivity check. Both the revised surprise data and indicative exchange rates limit what this can establish.</p>
    <details><summary>Event dates and inclusion rules</summary><p>{uk.hypothesis}</p><Table heads={["Decision","OIS change","Entry","Exit","Signed move"]}>{rows.map(r=><tr key={r.event}><td>{r.event}</td><td>{r.ois_bp} bp</td><td>{r.entry}</td><td>{r.exit}</td><td>{r.surprise_bp.toFixed(2)} bp</td></tr>)}</Table></details>
  </>;
}

function VolumeHistory(){
  const [view,pick]=useState("Timing");
  const [span,select]=useState("All 100");
  const period=view==="Timing"?stock.all:span==="First 50"?stock.first:span==="Last 50"?stock.second:stock.all;
  const schedule=[...stock.timing].reverse();
  const rows=stock.windows.filter(w=>w.entry>=period.start&&w.exit<=period.end);
  const names=["Combined","Momentum","Volume","Basket"] as const;
  const series=names.map(name=>{
    let wealth=100;
    return {name,values:[100,...rows.map(w=>(wealth*=1+w.net[name]))]};
  });
  const deltas=stock.timing.map(s=>s.deltaMomentum*100).sort((a,b)=>a-b);
  return <>
    <h1>Does volume help a momentum screen?</h1>
    <p>On the original schedule, adding high relative volume improved the return. Moving every rebalance back by one to twenty sessions usually erased the advantage over momentum. The timing test was added after seeing the original result.</p>
    <Stats items={[["Schedules ahead",deltas.filter(v=>v>0).length+" of 21"],["Median annual gap",deltas[10].toFixed(2)+" pp"],["Best gap","+"+deltas[20].toFixed(2)+" pp"],["Worst gap",deltas[0].toFixed(2)+" pp"]]}/>
    <div className="rp-control"><Switch label="View" options={["Timing","Growth"]} value={view} change={pick}/>
      {view==="Growth"&&<Switch label="Window range" options={["All 100","First 50","Last 50"]} value={span} change={select}/>}</div>
    {view==="Timing"?<Plot key="timing" description="Annualized lead of the combined rule, percentage points. Each date is the final exit of a different 100-period schedule." unit=" pp"
      dates={schedule.map(t=>t.end)} series={[{name:"vs. momentum",values:schedule.map(t=>100*t.deltaMomentum)},{name:"vs. basket",values:schedule.map(t=>100*t.deltaBasket)}]}/>:
      <Plot key={span} description="Growth of 100 after costs, sampled every 21 trading sessions" unit="" dates={[period.start,...rows.map(r=>r.exit)]} series={series}/>}
    <h2>Original schedule · {period.start} to {period.end}</h2>
    <Table heads={["Rule","Compounded","Annualized","Worst drawdown"]}>{names.map(name=>{
      const r=period.returns[name];
      return <tr key={name}><th scope="row">{name}</th><td>{pct(100*r.total)}</td><td>{pct(100*r.annualized)}</td><td>{pct(100*r.maxDrawdown)}</td></tr>;
    })}</Table>
    <p>The combined rule beat momentum in {period.vsMomentum} of {period.periods} periods and beat all 36 equally weighted in {period.vsBasket}. Drawdown uses period closes and can understate intraperiod losses. Annualized figures assume twelve periods per year.</p>
    <p className="rp-note">Keep this as a research question. The same 36 current names are used throughout, which introduces survivorship bias. The 21 schedules overlap heavily. They measure sensitivity to timing. They cannot supply 21 independent confirmations.</p>
    <details><summary>How the stocks were chosen</summary><p>The 36 tickers came from an earlier demo. Actual daily adjusted prices and volume were downloaded separately. SPY defines the common trading calendar. At each decision close, rank stocks by 21-session adjusted return and by that day's volume divided by the prior 20-session mean. Highest values rank first. Choose six names by each rank or the lowest sum of both ranks, breaking ties alphabetically. Equal-weight at the next close, hold 21 sessions and subtract 10 bp each round trip. The basket holds all 36 under identical rules.</p>
    <p>This reconstruction uses revised data. It is independent of the production scoring model. A stronger test needs contemporaneous membership including delistings, filing and price receipt times, and newly observed decisions.</p></details>
  </>;
}

export default function Replay(){
  const {track}=useParams();
  return <section className="rp">
    <div className="rp-meta"><Link to="/experiments">← All studies</Link><span>Research only · saved observations</span></div>
    <nav aria-label="Study replays">{Object.entries(tracks).map(([id,name])=><Link key={id} aria-current={id===track?"page":undefined} to={"/experiments/replay/"+id}>{name}</Link>)}</nav>
    {track==="corn"?<Crop/>:track==="cross"?<Cross/>:track==="fed"?<Fed/>:track==="odds"?<Odds/>:track==="transit"?<Transit/>:track==="sterling"?<Sterling/>:track==="volume"?<VolumeHistory/>:<h1>Study unavailable</h1>}
    <details><summary>Sources, receipt times and data limits</summary>
      <p>Private historical analysis. Dates on charts refer to observations. Download times below establish when this copy was received. They do not establish when older records first became available.</p>
      {track==="volume"?Object.entries(stock.receipts).map(([name,r])=><p key={name}><a href={r.sourceUrl}>{name}</a> · {r.receivedUtc}<br/><code>{r.sha256}</code></p>):
       track==="transit"?Object.entries(nyc.receipts).map(([name,r])=><p key={name}><a href={r.url}>{name}</a> · {r.received_utc}</p>):
       track==="sterling"?<><p>{uk.citation}</p>{Object.entries(uk.receipts).map(([name,r])=><p key={name}><a href={r.url}>{name}</a> · {r.received}</p>)}</>:
       track==="fed"?Object.entries(fed.sources).map(([name,url])=><p key={name}><a href={url}>{name}</a></p>):Object.entries(tape.sources).filter(([name])=>track==="odds"?name==="kalshi.json":name!=="kalshi.json").map(([name,s])=><p key={name}><a href={s.url} target="_blank" rel="noreferrer">{name}</a> · {s.received}<br/><code>{s.hash}</code></p>)}
      {track==="fed"&&<p>SPY received {fed.snapshots.spy_received_utc} · ECB received {fed.snapshots.ecb_received_utc}. Source statements are linked in the table.</p>}
      {track==="corn"&&<p>USDA editions are linked in the forecast table. Replay built {corn.generatedUtc}.</p>}
    </details>
  </section>;
}
