import {useState} from "react";
import type {ReactNode} from "react";
import moves from "./moves.json";
import links from "./links.json";
import options from "./options.json";

const num=(x:number,d=2)=>x.toFixed(d).replace("-", "−");
const sign=(x:number,d=2)=>(x>0?"+":"")+num(x,d);
const pct=(x:number,d=2)=>sign(x,d)+"%";
const count=(x:number)=>x.toLocaleString("en-US");
const tone=(x:number)=>x<0?"sp-loss":"sp-win";
const width=(x:number)=>({width:x+"%"});
const when=(s:string)=>new Date(s+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
function Switch({name,items,chosen,onPick}:{name:string;items:string[];chosen:number;onPick:(i:number)=>void}){
  return <div className="sp-switch" role="group" aria-label={name}>
    {items.map((item,i)=><button type="button" key={item} aria-pressed={chosen===i} onClick={()=>onPick(i)}>{item}</button>)}
  </div>;
}
function Head({title,children}:{title:string;children?:ReactNode}){
  return <div className="sp-head"><h3>{title}</h3>{children}</div>;
}
function Stat({title,value,note}:{title:string;value:string;note:string}){
  return <div className="sp-stat"><span>{title}</span><strong>{value}</strong><p>{note}</p></div>;
}
function Thirds({values,d=2,suffix="%",pairCount=false}:{values:number[];d?:number;suffix?:string;pairCount?:boolean}){
  return <div className="sp-thirds">{values.map((v,i)=><div key={i}>
    <span>{["First","Middle","Last"][i]} third</span>
    <b className={tone(v)}>{sign(v,d)}{suffix}</b>
    <small>{pairCount?(i===2?227:228)+" pairs":"230 sessions"}</small>
  </div>)}</div>;
}
function Interval({low,high,d=2}:{low:number;high:number;d?:number}){
  return <p className="sp-interval">95% interval {pct(low,d)} to {pct(high,d)}.{low<=0&&high>=0?" Includes zero.":""}</p>;
}
function Breakdown({title,labels,rows,children}:{title:string;labels:string[];rows:(number|string)[][];children:ReactNode}){
  return <div className="sp-breakdown">
    <table>
      <caption>{title}</caption>
      <thead><tr>{labels.map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(([name,...values])=><tr key={name}>
        <th scope="row">{name}</th>{values.map((v,i)=><td key={i}>{v}</td>)}
      </tr>)}</tbody>
    </table>
    <p className="sp-sub">{children}</p>
  </div>;
}

export function Forecast(){
  const [metric,choose]=useState(0);
  const [pick,setPick]=useState("XOM");
  const key=metric?"signed":"magnitude";
  const own=moves.models[1][key], extra=moves.peerIncrement[key];
  const fits=moves.models.slice(1).map((m,i)=>({name:["Own history","+ SPY","+ 35 peers"][i],...m[key]}));
  const rows=metric?fits:[...fits,{name:"Weighted average",...moves.ewma}];
  const pos=(n:number)=>(n+6)/14*100;
  const tickers=own.byStock;
  return <div className="sp-body">
    <Head title="Forecast error reduction"><Switch name="Forecast target" items={["Move size","Signed return"]} chosen={metric} onPick={choose}/></Head>
    <div className="sp-layout">
      <figure>
        <p className="sp-sub">Against each stock’s training mean · Higher is better</p>
        <div className="sp-forest">
          {rows.map((m,j)=><div className="sp-forest-row" key={m.name}>
            <div><b>{m.name}</b><strong className={tone(m.gain)}>{pct(m.gain)}</strong></div>
            <div className="sp-line" role="img" aria-label={m.name+" "+pct(m.gain)+", interval "+pct(m.low)+" to "+pct(m.high)}>
              <i className="sp-zero" style={{left:pos(0)+"%"}}/>
              <i className="sp-band" style={{left:pos(m.low)+"%",...width(pos(m.high)-pos(m.low)),color:j===3?"var(--gold)":m.gain<0?"var(--loss)":"var(--mint)"}}>
                <i style={{left:100*(m.gain-m.low)/(m.high-m.low)+"%"}}/>
              </i>
            </div>
          </div>)}
          <div className="sp-scale">{[-6,-4,-2,0,2,4,6,8].map(v=><span key={v}>{num(v,0)}%</span>)}</div>
        </div>
        <figcaption>Dots show the reduction in normalized mean squared error. Lines show 95% intervals from 10,000 resamples in 20-session blocks. The first three models build on one another.</figcaption>
      </figure>
      <div aria-live="polite" className="sp-aside">
        <Stat title="Own history vs. mean" value={pct(own.gain)} note={own.wins+" of 36 stocks improved. Results by period"}/>
        <Thirds values={own.thirds}/>
        <p><b>Adding peers</b> {extra.gain<0?"increased":"reduced"} error by {num(Math.abs(extra.gain))}% compared with the model using own history and SPY.</p>
        <Interval {...extra}/>
        {!metric&&<p>The weighted average gives yesterday 6% weight. In this follow-up check, the regression beat it for {moves.ewma.ownVsEwma.wins} of 36 stocks.</p>}
      </div>
    </div>
    <div className="sp-strip">
      <Head title="Own history by stock"><output aria-live="polite">{pick} &nbsp; {pct(tickers.find(t=>t.ticker===pick)!.gain)}</output></Head>
      <div className="sp-tiles">{tickers.map(t=><button key={t.ticker} aria-pressed={t.ticker===pick}
        onClick={()=>setPick(t.ticker)} title={pct(t.gain)} style={{backgroundColor:"rgba("+(t.gain>0?"64,190,164":"228,116,87")+","+Math.min(.5,.06+Math.abs(t.gain)/32)+")"}}>
        {t.ticker}<small>{pct(t.gain,1)}</small></button>)}</div>
      <p className="sp-sub"><span className="sp-interactive">Choose a stock for the precise change. </span>Positive values mean less forecast error. For signed returns, the own-history model increased error by {num(-moves.models[1].signed.gain)}% overall.</p>
    </div>
  </div>;
}

function Cloud({p}:{p:typeof links.pair.panels[number]}){
  const {bins,limit}=links.pair, n=300/bins;
  const coord=(v:number)=>150+150*v/limit;
  const y=(v:number)=>300-coord(p.intercept+p.slope*v);
  const ink=p.lag?"var(--gold)":"var(--sky)";
  const label=p.lag?"Chevron 7 sessions later":"Same session";
  return <figure>
    <div className="sp-pair"><b>{label}</b><strong style={{color:ink}}>r {sign(p.r,3)}</strong></div>
    <svg className="sp-cloud" viewBox="0 0 360 352" role="img" aria-label={label+", correlation "+sign(p.r,3)+", "+p.n+" matched daily returns"}>
      <g transform="translate(40 13)">
        {[-4,-2,0,2,4].map(t=><g key={t} stroke={t?"#294044":"#637575"} strokeWidth="0.8">
          <path d={"M0 "+coord(t)+"h300 M"+coord(t)+" 0v300"}/>
          <g stroke="none" fill="#afc2c3" fontSize="12">
            <text x={coord(t)} y="319" textAnchor="middle">{t}%</text>
            <text x="-8" y={coord(-t)+4} textAnchor="end">{t}%</text>
          </g>
        </g>)}
        {p.cells.map(([x,y0,c])=><circle key={x+"-"+y0} cx={(x+.5)*n} cy={300-(y0+.5)*n}
          r={Math.min(4.8,1.5+.86*Math.sqrt(c))} fill={ink} fillOpacity={Math.min(1,.32+.135*Math.sqrt(c))}>
          <title>{c} {c===1?"pair":"pairs"} near XOM {num(((x+.5)/bins*2-1)*limit,1)}%, CVX {num(((y0+.5)/bins*2-1)*limit,1)}%</title>
        </circle>)}
        <path stroke="#fffbeb" strokeWidth="1.7" d={"M0 "+y(-limit)+" L300 "+y(limit)} />
        <text x="150" y="339" textAnchor="middle" fill="#cbdddd" fontSize="13">Exxon daily return</text>
      </g>
    </svg>
    <figcaption>{p.n} pairs · {p.outside} outside ±4% · Correlation by period</figcaption>
    <Thirds values={p.thirds} d={3} suffix="" pairCount={!!p.lag}/>
  </figure>;
}
export function Residuals(){
  const [choice,adjust]=useState(2);
  const panels=links.pair.panels.filter(p=>p.adjustment===["raw","market","energy"][choice]);
  return <div className="sp-body">
    <Head title="Which moves remain?"><Switch name="Remove common drivers" items={["Raw","SPY","SPY + energy"]} chosen={choice} onPick={adjust}/></Head>
    <p className="sp-sub" aria-live="polite">{["Original daily returns.","SPY exposure removed.","SPY and an equal-weight basket of COP, OXY and SLB removed."][choice]} Chevron is on the vertical axis.</p>
    <div className="sp-layout sp-equal">{panels.map(p=><Cloud key={p.lag} p={p}/>)}</div>
    <p className="sp-foot">Larger, brighter dots represent more observations in the same return range. The fitted lines and correlations use every matched pair. The adjustment uses only coefficients fitted on the earlier 1,610 days.</p>
  </div>;
}

export function Tails(){
  const [part,select]=useState(0);
  const t=moves.tail, sample=part?t.thirds[part-1]:t;
  const period=part?moves.periods[part-1]:moves;
  const gap=sample.shock.rate-sample.other.rate;
  return <div className="sp-body">
    <Head title="Chance of an extreme move"><Switch name="Test period" items={["All","Early","Middle","Late"]} chosen={part} onPick={select}/></Head>
    <p className="sp-sub">{when(period.first)} – {when(period.last)} · An extreme move exceeds the stock’s earlier 90th percentile for daily move size.</p>
    <div className="sp-layout">
      <figure>
        <div className="sp-key"><span>Large gain</span><span>Large loss</span></div>
        {[sample.shock,sample.other].map((row,i)=><div key={i} className="sp-tail">
          <div className="sp-pair"><b>{i?"Other observations":"After a shock"}</b><strong>{num(row.rate)}%</strong></div>
          <div className="sp-stack" role="img" aria-label={row.up+" large gains and "+row.down+" large losses in "+row.n+" observations"}>
            <i style={width(2.5*row.upRate)}/><i style={width(2.5*row.downRate)}/>
          </div>
          <div className="sp-stats"><span>{row.up} up · {row.down} down</span><span>{count(row.hits)} of {count(row.n)}</span></div>
        </div>)}
        <div className="sp-scale">{[0,10,20,30,40].map(n=><span key={n}>{n}%</span>)}</div>
        <figcaption>Each observation is one stock on one date. A shock means the other 35 stocks had an unusually large average move the previous day, after scaling each by its typical size.</figcaption>
      </figure>
      <div className="sp-aside" aria-live="polite">
        <Stat title="Difference in probability" value={sign(gap)+" pp"} note={sample.shock.dates===1?"Only 1 shock date in this period. Too sparse to generalize.":sample.shock.dates+" shock dates in this period. Each stock excludes itself, so dates can appear in both groups."}/>
        <p><b>Full period · {t.shock.dates} shock dates</b></p>
        <p>95% interval for the gap, {num(t.gap.low)} to {num(t.gap.high)} percentage points. Dropping one shock date at a time gave gaps from {num(t.leaveOneOut[0])} to {num(t.leaveOneOut[1])} points.</p>
      </div>
    </div>
    <p className="sp-foot"><b>Did the flag improve forecasts?</b> Across all dates it reduced mean squared probability error by {num(t.brier.gain)}% beyond own history and SPY. The 95% interval of {pct(t.brier.low)} to {pct(t.brier.high)} includes zero.</p>
    <Breakdown title="How stable was the difference?" labels={["Period","Shock dates","After shock","Other"]}
      rows={t.thirds.map((r,i)=>[["Early","Middle","Late"][i],r.shock.dates,num(r.shock.rate)+"%",num(r.other.rate)+"%"])}>
      Each period covers 230 sessions. The last period contained {t.thirds[2].shock.dates} of the {t.shock.dates} shock dates. The first had only one.
    </Breakdown>
  </div>;
}

const net=links.network;
function Placebo(){
  const {gains,atLeast,median}=net.placebo;
  const edge=Math.ceil(10*Math.max(...gains.map(Math.abs),Math.abs(net.gain)))/10;
  const pos=(n:number)=>100*(n+edge)/(2*edge);
  const bins=Array<number>(24).fill(0);
  for(const value of gains)bins[Math.min(23,Math.floor(pos(value)*.24))]++;
  return <figure>
    <div className="sp-key"><span>Shuffled links</span><span>Observed links</span></div>
    <div className="sp-dist" role="img" aria-label={atLeast+" of 199 shuffled models did as well or better than the observed network"}>
      {bins.map((v,i)=><i key={i} style={{height:v/Math.max(...bins)*100+"%"}} title={v+" trials"}/>)}
      <b style={{left:pos(net.gain)+"%"}}><span>{pct(net.gain,3)}</span></b>
    </div>
    <div className="sp-scale"><span>{pct(-edge,1)}</span><span>0%</span><span>{pct(edge,1)}</span></div>
    <figcaption>Reduction in mean squared error vs. own return and SPY. Each bar counts shuffles. The median shuffled model scored {pct(median,3)}. {atLeast} of 199 shuffles matched or beat the actual links.</figcaption>
  </figure>;
}
function Flows(){
  const [industry,pick]=useState("333");
  const g=net.groups.find(r=>r.code===industry)!;
  const list=g.customers.map(c=>({weight:c.weight,label:net.groups.find(item=>item.code===c.code)!.label}));
  const shown=list.length<=5?list:[...list.slice(0,4),{weight:list.slice(4).reduce((s,c)=>s+c.weight,0),label:"Other covered buyers"}];
  const y=(i:number)=>shown.length===1?105:20+170*i/(shown.length-1);
  return <figure>
    <label className="sp-select">Supplier industry
      <select value={industry} onChange={e=>pick(e.target.value)}>{net.groups.map(r=>
        <option value={r.code} key={r.code}>{r.label} · {r.symbols.join(" / ")}</option>)}</select>
    </label>
    <div aria-live="polite" className="sp-coverage"><b>{g.coverage===null?"Coverage missing":num(100*g.coverage)+"% sales coverage"}</b> · {g.gain===null?"No forecast":pct(g.gain,3)+" error reduction"}</div>
    {shown.length?<div className="sp-flow">
      <svg viewBox="0 0 140 210" preserveAspectRatio="none" aria-hidden="true">
        {shown.map((v,i)=><path key={i} d={"M10 105 C68 105 80 "+y(i)+" 136 "+y(i)}
          stroke={"var(--flow"+i+")"} strokeWidth={1+23*v.weight} fill="none" opacity=".83"/>)}
        <circle cx="10" cy="105" r="8" fill="#ecffef" />
      </svg>
      {shown.map((v,i)=><div key={i} style={{top:y(i)/210*100+"%"}}><b>{v.label}</b>
        <strong>{v.weight<.001?"<0.1":num(100*v.weight,1)}%</strong></div>)}
    </div>:<p className="sp-empty">{g.coverage===null?"No sales denominator for this industry.":"No observed cross-sector customer sales in this sample."}</p>}
    <figcaption>Line widths show relative weights among covered customers only. The sales coverage above includes uncovered industries in its denominator.</figcaption>
  </figure>;
}
export function Network(){
  const [view,change]=useState(0);
  return <div className="sp-body">
    <Head title="Industry connections"><Switch name="Network view" items={["Sales links","Shuffled test"]} chosen={view} onPick={change}/></Head>
    <div className="sp-layout">
      {view?<Placebo/>:<Flows/>}
      <div className="sp-aside">
        <Stat title="Error reduction vs. own return + SPY" value={pct(net.gain,3)} note={"Customers improved "+net.wins+" of "+net.stocks+" forecasts. Negative values mean higher error."}/>
        <Interval low={net.interval[0]} high={net.interval[1]} d={3}/>
        <Thirds values={net.thirds} d={3}/>
        <p><b>{net.eligible} of {net.stocks} stocks</b> reached 40% coverage. We mapped {net.mapped} names to {net.industries} industries and excluded same-sector customers.</p>
      </div>
    </div>
    <p className="sp-foot">Sigil’s archived US BEA Summary Use table has no verified vintage. These flows describe industries. We used stocks as proxies and could not verify individual contracts.</p>
    <Breakdown title="Four industries with the most sales covered" labels={["Supplier","Coverage","Error reduction"]}
      rows={net.groups.filter(g=>g.coverage!==null&&g.gain!==null).sort((a,b)=>b.coverage!-a.coverage!).slice(0,4)
        .map(g=>[g.label,num(100*g.coverage!)+"%",pct(g.gain!,3)])}>
      In the placebo test, {net.placebo.atLeast} of {net.placebo.count} shuffled customer networks matched or beat the actual links. The typical shuffle scored {pct(net.placebo.median,3)}.
    </Breakdown>
  </div>;
}
export function Options(){
  const [view,change]=useState(0);
  const [index,choose]=useState(0);
  const ev=options.events[index];
  return <div className="sp-body">
    <Head title="Straddles around earnings"><Switch name="Quote comparison" items={["Positive pairs","Median change"]} chosen={view} onPick={change}/></Head>
    <div className="sp-layout">
      <figure>
        <div className="sp-key"><span>Midpoint</span><span>Ask to bid</span></div>
        <p className="sp-sub">{view?"Change as a share of the opening midpoint. All four medians fell.":"Positive quote changes among pairs with valid opening and closing quotes."}</p>
        {options.events.map((row,i)=>{
          const vals=view?[row.medianMidChangePct,row.medianAfterSpreadPct]:[row.midUp,row.afterSpreadUp];
          return <button className="sp-event" key={row.ticker} onClick={()=>choose(i)} aria-pressed={i===index}>
            <b>{row.ticker}</b>
            <span>{vals.map((v,j)=><span className="sp-bar" key={j}><i style={{...width(Math.abs(v)/(view?50:row.matched)*100),marginLeft:view?"auto":0}}/></span>)}</span>
            <span>{vals.map((v,j)=><span key={j}>{view?pct(v,1):v+" / "+row.matched}</span>)}</span>
          </button>;
        })}
        <div className="sp-scale sp-option-axis">{(view?["−50%","−25%","0%"]:["0%","50%","100%"]).map(v=><span key={v}>{v}</span>)}</div>
        <figcaption><span className="sp-interactive">Choose an issuer for details. </span>A straddle pairs one call and one put at the same strike and expiry. Fees, size and slippage are unknown.</figcaption>
      </figure>
      <div className="sp-aside" aria-live="polite">
        <Stat title={ev.ticker+" · "+when(ev.event)} value={ev.matched+" / "+ev.eligible} note="Eligible straddles with usable quotes at both endpoints"/>
        <p>{when(ev.first)} through {when(ev.last)}. The last date had <b>{ev.missing} missing</b> and <b>{ev.invalid} invalid</b> pairs among eligible entries.</p>
        <p><b>{num(ev.medianHurdlePct)}% median spread cost</b> relative to the opening midpoint, summing both half-spreads.</p>
        <p>Across all issuers, {options.midUp} of {options.matched} midpoint changes were positive. Buying at the ask and marking to the final bid left {options.afterSpreadUp}. No fills verified.</p>
      </div>
    </div>
    <Breakdown title="Where the sample shrank" labels={["Issuer","Usable","Missing","Invalid","Median cost"]}
      rows={options.events.map(r=>[r.ticker,r.matched+" / "+r.eligible,r.missing,r.invalid,num(r.medianHurdlePct)+"%"])}>
      {options.matched} of {options.eligible} eligible straddles had quotes at both ends. Their median spread cost was {num(options.medianHurdlePct)}% of the opening midpoint. All {options.afterSpreadUp} positive ask-to-bid changes came from CRC.
    </Breakdown>
    <p className="sp-foot">{options.credit} <a href={options.sources[0]} target="_blank" rel="noreferrer">Options</a> · <a href={options.sources[1]} target="_blank" rel="noreferrer">Stocks</a> · <a href={options.license} target="_blank" rel="noreferrer">CC BY-SA 4.0</a></p>
  </div>;
}
