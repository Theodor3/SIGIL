import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { OilMarks, OilStats, type EnergyEvidence } from "./OilStudy";
import oil from "./oil.json";
import archive from "./directional.json";
import "./directional.css";

const original = ["earnings","supply","commodity"] as const;
const models = [...original,"confirmed","rolling"] as const;
type Model = typeof models[number];
type Book = Model | "spy" | "control";
const identity = {
  confirmed: ["Pre-filing oil", "#86bcff", "Was oil moving in the same direction as the surprise?",
    "Keep each energy earnings tilt only if USO minus SPY over 21 sessions agreed with its sign before the 10-Q. All five passed at launch. With filings frozen, this portfolio will match plain earnings for the entire round."],
  rolling: ["Rolling oil", "#ff9eaa", "Does oil still support the earnings tilt?",
    "Every five sessions recheck the latest 21-session USO return minus SPY. Keep aligned energy tilts and remove conflicts. This separate rule was added after all five passed the pre-filing check."],
  earnings: ["Earnings surprise", "#72ebcf", "Does an unexpected change in diluted earnings persist?",
    "Compare the quarterly change in GAAP earnings per share versus last year with eight prior seasonal changes. Allow a full session after filing, then fade the score over 63 sessions. No analyst consensus or inferred fourth quarter."],
  supply: ["Supplier spillover", "#c1a6ff", "Does an unusual supplier move carry over to a buyer?",
    "Use 19 dated relationships. Remove market, peer and buyer moves from the supplier return. A shock of at least two standard deviations in five sessions tilts the buyer. A price shock alone cannot confirm a physical disruption."],
  commodity: ["Energy exposure", "#ffc178", "How much of the oil or gas shock is already reflected in the stock?",
    "Estimate oil and gas sensitivity before the shock, after accounting for SPY. Require stable exposure, a one-standard-deviation move and a remaining price gap. USO and UNG are fund proxies for oil and natural gas, not spot prices."],
  control: ["Equal 36 · 5 days","#acb8c9"], spy: ["SPY","#8995a7"]
};
const tips = {
  earnings:"Earnings led by 2.40 points after costs but lost in the latest period. In a follow-up check, removing just the five energy stocks’ earnings signals reduced the full lead to 0.03 points.",
  supply:"The supplier signal lost to equal weight even before costs. Higher turnover widened the loss.",
  commodity:"The tilt was often zero. Most of the time, the model found no remaining price gap or no qualifying shock."
};
type Rows = Record<Book, {equity:number;returnPct:number;maxDrawdownPct:number;cost:number;turnoverPct:number}>;
type Comparison = {dates:string[];rows:Rows;curves:Record<Book,number[]>};
type Review = {close:string;opened:string|null;models:Record<Model,{scores:Record<string,number>;note:string;energy?:EnergyEvidence}>};
type Result = Comparison & {confirmation?:string;rollingLock?:string;reviews:Review[];trades:{strategy:Book;decisionDate:string;date:string;ticker:string;reason:string;notional:number;cost:number;targetWeight:number}[]};
export type DirectionalFeed = {digest:string; state:string;asof:string|null;expected:string|null;result:Result|null};
const history = {...archive.history,
  rows:{...archive.history.rows,confirmed:oil.rows.confirmed,rolling:oil.rows.rolling},
  curves:{...archive.history.curves,...oil.curves}};
const first={...archive.first,models:{...archive.first.models,...oil.first}};
const day = (s:string) => new Date(s+"T12:00:00Z").toLocaleDateString("en-US",{timeZone:"UTC",month:"short",day:"numeric",year:"numeric"});
const signed = (x:number) => (x>=.005?"+":"")+(Math.abs(x)<.005?0:x).toFixed(2);
const money = (x:number) => x.toLocaleString("en-US",{style:"currency",currency:"USD"});
const gap = <K extends Book>(rows:Record<K|"control",{returnPct:number}>, k:K) => rows[k].returnPct - rows.control.returnPct;
const label = (k:Book) => <><i style={{background:identity[k][1]}}/>{identity[k][0]}</>;
const color = (v:number) => v>0?"gain":v<0?"loss":"";

function GapChart({data,active}:{data:Comparison;active:Model}) {
  const [at,inspect]=useState<number|null>(null);
  const n=data.dates.length-1, index=Math.min(n,at??n);
  const delta=(k:Model,i:number)=>(data.curves[k][i]-data.curves.control[i])/100;
  const oilFocus=active==="confirmed"||active==="rolling";
  const chart:Model[]=oilFocus?["earnings","confirmed","rolling"]:[...original];
  const range=chart.flatMap(k=>data.dates.map((_,i)=>delta(k,i)));
  const step=Math.max(.01,Math.ceil(50*Math.max(...range.map(Math.abs)))/100);
  const x=(i:number)=>100*i/Math.max(n,1), y=(v:number)=>50-24*v/step;
  return <section className="pl-curve">
    <h2>Lead over equal weight</h2>
    <div className="pl-row"><b>{index===0&&data!==history?"Starting cash":day(data.dates[index])}</b>
      <span style={{color:identity[active][1]}}>{signed(delta(active,index))} pp</span></div>
    <div className="pl-plot" onPointerLeave={()=>inspect(null)} onPointerMove={event=>{
      const rect=event.currentTarget.getBoundingClientRect();
      inspect(Math.min(n,Math.max(0,Math.round(n*(event.clientX-rect.left)/rect.width))));
    }}>
      {[-2,-1,0,1,2].map(v=><div key={v} className={"pl-rule"+(v===0?" dl-zero":"")} style={{top:y(step*v)+"%"}}><span>{v?signed(step*v):"0"}</span></div>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Cumulative net return difference in percentage points">
        {[...chart.filter(k=>k!==active),active].map(k=><polyline key={k} points={data.dates.map((_,i)=>x(i)+","+y(delta(k,i))).join(" ")}
          fill="none" stroke={identity[k][1]} strokeWidth={k===active?2.7:1.6} strokeOpacity={k===active?1:.78}
          strokeDasharray={k==="commodity"?"5 3":undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>)}
      </svg>
      <div className="pl-cross" style={{left:x(index)+"%"}}/>
      {chart.map(k=><span key={k} className="pl-point" style={{left:x(index)+"%",top:y(delta(k,index))+"%",background:identity[k][1]}}/>)}
    </div>
    <input aria-label="Inspect return difference" aria-valuetext={day(data.dates[index])+" "+signed(delta(active,index))+" points"} type="range" min={0} max={n} value={index} onChange={e=>inspect(Number(e.target.value))}/>
    <div className="pl-row pl-dim"><span>{data===history?day(data.dates[0]):"Start"}</span><span>{day(data.dates[n])}</span></div>
    <div className="pl-legend">{chart.map(k=><span key={k}>{label(k)} <b>{signed(delta(k,index))}</b></span>)}</div>
    {oilFocus&&<p>Versus plain earnings at this mark <b>{signed(delta(active,index)-delta("earnings",index))} pp</b></p>}
    <small>Percentage points after costs. {data===history?"Every fifth open.":"Each scored open."} Above zero means ahead.</small>
  </section>;
}

function Board({data,active,baseOnly}:{data:Comparison;active:Model;baseOnly:boolean}) {
  const {rows}=data;
  const order:Book[]=[...baseOnly?original:models,"control","spy"];
  return <div className="pl-grid">
    <GapChart data={data} active={active}/>
    <section><h2>Net standings</h2>
      <p>Same $10,000 start. The control resets every five sessions. SPY is held throughout.</p>
      <div className="dl-rank pl-caption"><span>Portfolio</span><span>Net</span><span>Gap</span></div>
      {order.sort((a,b)=>rows[b].returnPct-rows[a].returnPct).map(k=>
        <div key={k} className={"dl-rank"+(active===k?" dl-focus":"")}>
          <span>{label(k)}</span><b>{signed(rows[k].returnPct)}%</b>
          <span className={color(gap(rows,k))}>{k==="control"?"Base":signed(gap(rows,k))}</span>
        </div>)}
      <div className="pl-legend"><span>Selected equity <b>{money(rows[active].equity)}</b></span>
        <span>Drawdown <b>{rows[active].maxDrawdownPct.toFixed(2)}%</b></span><span>Costs <b>{money(rows[active].cost)}</b></span></div>
    </section>
  </div>;
}

function Diagnostics({active}:{active:Model}) {
  if(active==="confirmed"||active==="rolling")return <OilStats active={active}/>;
  const check=history.tests[active];
  const cases:[string,typeof archive.history.rows][]=[["No fees",history.stress[0]],["10 bp",history.rows],["25 bp",history.stress[25]],["One open later",history.stress.late]];
  const contributions=Object.entries(check.byTicker).sort((a,b)=>b[1]-a[1]);
  const weakest=contributions[contributions.length-1], best=contributions[0];
  return <>
    <section className="dl-evidence">
      <h2>{identity[active][2]}</h2>
      <p>{identity[active][3]}</p>
      <div className="dl-note">{tips[active]}</div>
      <div className="dl-stats">
        <div><small>Active windows</small><b>{check.active} / 180</b></div>
        <div><small>Wins when active</small><b>{check.wins} / {check.active}</b></div>
        <div><small>Mean five-day gap</small><b>{signed(check.mean)} bp</b></div>
        <div><small>95% range of mean</small><b>{signed(check.ci[0])} to {signed(check.ci[1])} bp</b></div>
      </div>
      <p>The mean includes all 180 intervals. Zero falls inside the range, so no advantage is also plausible. One basis point is 0.01 percentage points.</p>
    </section>
    <div className="pl-grid">
      <section><h2>Did it hold up over time?</h2>
        <p>Each period starts over. Net gap in percentage points.</p>
        {history.periods.map(row=><div className="dl-split" key={row.first}><span>{day(row.first)} – {day(row.last)}</span><b className={color(gap(row.rows,active))}>{signed(gap(row.rows,active))}</b></div>)}
      </section>
      <section><h2>Costs and execution delay</h2>
        <p>Full-period gap versus the control under the same rules.</p>
        {cases.map(([name,rows])=><div className="dl-split" key={name}><span>{name}</span><b className={color(gap(rows,active))}>{signed(gap(rows,active))} pp</b></div>)}
      </section>
    </div>
    <section><h2>Could sector exposure explain the result?</h2>
      <p>We shuffled the stock weights inside each sector while preserving sector totals. {check.shuffleWins} of 499 shuffles matched or beat this rule before costs.</p>
      <p>Largest positive and negative contributions to the average five-session gap before costs were {best[0]} ({signed(best[1])} bp) and {weakest[0]} ({signed(weakest[1])} bp). These are hindsight diagnostics.</p>
      {active==="earnings"&&<p>In a separate check, energy companies accounted for 82% of the gross earnings advantage. Setting their earnings scores to zero kept all 36 stocks and costs in the test. That check was chosen after seeing the results.</p>}
      <details><summary>How we tested uncertainty</summary>
        <p>We resampled four consecutive five-session intervals at a time, 5,000 times, to keep nearby changes together. The middle 95% of mean gaps is shown above. The original universe was selected retrospectively. These are exploratory comparisons with no correction for testing several rules.</p>
      </details>
    </section>
  </>;
}

function Decisions({result,active,unverified}:{result?:Result|null;active:Model;unverified:boolean}) {
  const [selection,set]=useState("");
  const [all,expand]=useState(false);
  const entries:Review[]=result?.reviews??[first];
  const review=entries.find(r=>r.close===selection)??entries[entries.length-1];
  const {scores,note}=review.models[active];
  const avg=Object.values(scores).reduce((a,b)=>a+b,0)/36;
  const targets=archive.names.map(n=>({name:n,score:scores[n]??0,weight:100*(1+.5*((scores[n]??0)-avg))/36})).sort((a,b)=>b.weight-a.weight);
  const eligible=Object.keys(scores).length;
  const trades=result?.trades.filter(t=>t.strategy===active&&t.decisionDate===review.close)??[];
  return <section>
    <div className="pl-row"><h2>{label(active)}</h2><label>Decision close <select value={review.close} onChange={e=>set(e.target.value)}>
      {[...entries].reverse().map(r=><option value={r.close} key={r.close}>{day(r.close)}</option>)}</select></label></div>
    <p>{identity[active][2]} {identity[active][3]}</p>
    <div className="dl-note">{note}</div>
    {review.models[active].energy&&<OilMarks energy={review.models[active].energy!}/>}
    <div className="pl-row"><b>{review.opened?"Simulated at the "+day(review.opened)+" open":unverified?"Starting targets only":"Pending next opening mark"}</b>
      <span className="pl-dim">{eligible} nonzero scores · {eligible?"Equal weight is 2.78%":"Holding the control weights"}</span></div>
    {eligible>0&&<p>Each score shifts the stock relative to the average score across the 36 names. A score of zero can still produce a small offset to keep total weights at 100%.</p>}
    <div className="pl-tickers">{(all?targets:[...targets.slice(0,3),...targets.slice(-3)]).map(t=><div key={t.name}>
      <b>{t.name}</b><span>{signed(t.score)} score</span>
      <div className="pl-bar"><div style={{background:identity[active][1],width:t.weight*18+"%"}}/></div>
      <b>{t.weight.toFixed(2)}%</b>
    </div>)}</div>
    <button className="pl-btn" onClick={()=>expand(!all)}>{all?"Show six":"All 36 targets"}</button>
    {trades.length>0&&<details><summary>Inspect {trades.length} simulated trades for this decision</summary>
      <div className="pl-scroll"><table><thead><tr><th>Stock</th><th>Action</th><th>Target</th><th>Value</th><th>Fee</th></tr></thead>
        <tbody>{trades.map(t=><tr key={t.ticker}><td>{t.ticker}</td><td>{t.reason}</td><td>{(100*t.targetWeight).toFixed(2)}%</td><td>{money(t.notional)}</td><td>{money(t.cost)}</td></tr>)}</tbody></table></div>
    </details>}
  </section>;
}

export function Directional({feed}:{feed?:DirectionalFeed}) {
  const [params]=useSearchParams();
  const [active,select]=useState<Model>(()=>models.find(k=>k===params.get("book"))??"earnings");
  const [live,show]=useState(true);
  const [saved,save]=useState<DirectionalFeed|null>(null);
  const valid=feed?.digest===archive.digest?feed:null;
  const stale=!!saved?.result&&(!valid?.result||(saved.asof??"")>(valid.asof??""));
  const current=stale?saved:valid;
  useEffect(()=>{if(valid?.result&&!stale)save(valid)},[valid,stale]);
  const result=current?.result;
  const status=stale?"Refresh failed. Showing the last verified scores.":!valid?"Feed unavailable. Only the locked targets can be verified.":
    valid.state==="missing_config"?"Market data is unconfigured.":valid.state==="partial"||valid.state==="unavailable"?"Incomplete data. Scoring stops at the last common mark.":
    valid.state==="complete"?"Final standings":result?"Scoring in progress":"Waiting for the first completed session";
  const badLock=live&&result&&(result.confirmation!==oil.confirmation||result.rollingLock!==oil.rollingLock||
    !result.rows.confirmed||!result.rows.rolling);
  const missing=badLock&&(active==="rolling"||active==="confirmed");
  const data=live?result:history;
  return <div className="paper-lab dl">
    <header><div className="pl-row"><span className="pl-kicker">Paper league &nbsp; / &nbsp; Signal contest</span><span className="pl-stamp">5 strategies · $10,000 each</span></div>
      <h1>Which signals add value?</h1>
      <p>Five rules change the weights of the same 36 stocks. Each competes against equal weight on the same five-session schedule, after costs.</p>
    </header>
    <div className="pl-modes">
      <button aria-pressed={live} onClick={()=>show(true)}>Forward contest</button>
      <button aria-pressed={!live} onClick={()=>show(false)}>901-session replay</button>
    </div>
    {live?<div className="pl-status" role="status"><b>Dec 28 – Jan 28</b><span>{status}</span>
      <small>{current?.asof?"Scored through "+day(current.asof):"IEX after 4:20 pm ET"}</small></div>:
      <div className="pl-status"><b>May 2023 – Dec 2026</b><span>Retrospective test · 180 five-session intervals</span><small>Adjusted IEX opens</small></div>}
    <div className="dl-picker">{models.map(k=><button key={k} aria-pressed={k===active} onClick={()=>select(k)}>{label(k)}</button>)}</div>
    {(active==="confirmed"||active==="rolling")&&<p><Link to="/paper-league?group=oil">Explore the oil study and individual reports ↗</Link></p>}
    {badLock&&<p role="alert">Oil scores unavailable. The two new entries could not be verified.</p>}
    {data&&!missing&&<Board key={live?"forward":"history"} data={data} active={active} baseOnly={!!badLock}/>}
    {!missing&&(live?<Decisions key={active} result={result} active={active} unverified={!valid||valid.state==="unavailable"||valid.state==="missing_config"}/>:<Diagnostics active={active}/>)}
    <footer>Daily adjusted IEX prices. Simulated buys and sales cost 0.10% each. Decisions use prior closes, with no borrowing, short sales or broker orders. The matched control resets more often than the original Equal 36 portfolio.
      <details><summary>Data, timing and limitations</summary>
        <p>Starting targets locked {new Date(archive.lockedUtc).toLocaleString("en-US",{timeZone:"America/New_York"})} ET. The forward round runs from the Dec 28 open to the Jan 28 open. The server needs all 39 symbols, including SPY and both funds, before advancing a date. Prices can be revised. No liquidation at the final mark.</p>
        <p>Quarterly SEC filings are frozen through Dec 24, 2026 and age out during this round. Relationships are dated but may have changed. Energy funds can diverge from commodity prices. Results describe this selected universe only.</p>
      </details>
    </footer>
  </div>;
}
