import { useId, useState, type PointerEvent } from "react";
import { scenario } from "./scenario";
import terms from "../OptionScenarios/example.json";

const abs = (n:number) => Math.abs(n).toLocaleString("en-US",{style:"currency",currency:"USD"});
const dollars = (n:number) => (n<-.005?"−":n>=.005?"+":"")+abs(n);
const percent = (n:number) => (n>0?"+":"")+n+"%";

// Exit-only frictions leave both entries fully funded. These are adjustable
// teaching scenarios, never observations or issuer-specific cost estimates.
function compare(move:number, iv:number, stress:boolean) {
  const result=scenario(move,iv);
  if (!result.ok) throw new Error(result.reason);
  const shareCost=stress?5:0;
  const callCost=stress?10:0;
  return {...result, shareCost,callCost,move,
    stock:result.stock-shareCost, covered:result.covered-shareCost-callCost};
}
type Point = ReturnType<typeof compare>;
const x = (move:number) => 5*(move+10);
const y = (usd:number) => 100*(1100-usd)/2400;

function Chart({points,current,choose}:{points:Point[];current:Point;choose:(n:number)=>void}) {
  const id=useId();
  function drag(e:PointerEvent<SVGSVGElement>) {
    const box=e.currentTarget.getBoundingClientRect();
    const position=Math.max(0,Math.min(1,(e.clientX-box.left)/box.width));
    choose(Math.round(position*200)/10-10);
  }
  const path=(k:"stock"|"covered")=>points.map(p=>x(p.move)+","+y(p[k])).join(" ");
  return <div className="ct-chart" role="img" aria-label={
    "One-day change in dollars for stock moves from minus ten to plus ten percent. At "+
    percent(current.move)+", cash stays flat, shares "+dollars(current.stock)+", covered call "+dollars(current.covered)+"."}>
    <div className="ct-plot">
      {[1000,500,0,-500,-1000].map(n=><span key={n} style={{top:y(n)+"%"}} className="ct-y">
        {n===0?"$0":(n<0?"−":"")+"$"+Math.abs(n).toLocaleString("en-US")}</span>)}
      {[-10,-5,0,5,10].map(n=><span key={n} style={{left:x(n)+"%"}} className="ct-x">{percent(n)}</span>)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag(e);}}
        onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)) drag(e);}}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#84eed2" stopOpacity=".24"/>
            <stop offset="1" stopColor="#84eed2" stopOpacity=".01"/>
          </linearGradient>
        </defs>
        {[-1000,-500,0,500,1000].map(n=><line key={n} x1="0" x2="100" y1={y(n)} y2={y(n)}
          stroke={n?"#2d414d":"#c4d1dc"} strokeDasharray={n?"0":"4 5"} />)}
        {[-10,-5,0,5,10].map(n=><line key={n} y1="0" y2="100" x1={x(n)} x2={x(n)} stroke="#2c3f49" strokeDasharray="2 4"/>)}
        <polygon points={"0,100 "+path("covered")+" 100,100"} fill={"url(#"+id+")"}/>
        <polyline points={path("stock")} stroke="#89b6ff" strokeWidth="2.5" fill="none"/>
        <polyline points={path("covered")} stroke="#81efd0" strokeWidth="3" fill="none"/>
        <line x1={x(current.move)} x2={x(current.move)} y1="0" y2="100" stroke="#f6d8a0" strokeWidth="1.5"/>
      </svg>
      {(["cash","stock","covered"] as const).map(k=><i className={"ct-"+k} key={k}
        style={{top:y(current[k])+"%",left:x(current.move)+"%"}}/>)}
    </div>
  </div>;
}

function Sensitivity({current,iv,stress,pick,shares,setShares}:{
  current:Point;iv:number;stress:boolean;pick:(move:number,iv:number)=>void;
  shares:boolean;setShares:(on:boolean)=>void;
}) {
  const moves=terms.spot_shocks_pct;
  const vols=terms.vol_shocks_pp.map(n=>n+terms.volatility_pct);
  const delta=(p:Point)=>p.covered-(shares?p.stock:p.cash);
  const basis=shares?"shares":"cash";
  return <section className="ct-panel ct-matrix" aria-label="Covered call sensitivity">
    <header>
      <div>
        <div className="ct-eyebrow">Fictional stock · 18 modeled exits</div>
        <h2>When does the covered call help?</h2>
      </div>
      <div className="ct-switch" role="group" aria-label="Comparison baseline">
        <button type="button" aria-pressed={shares} onClick={()=>setShares(true)}>Vs shares</button>
        <button type="button" aria-pressed={!shares} onClick={()=>setShares(false)}>Vs cash</button>
      </div>
    </header>
    <p>Each cell shows the covered position’s gain or loss relative to {basis}.
      {shares && " It can beat shares and still lose money."} {stress?"Exit stress is on.":"Prices exclude costs."}</p>
    <div className="ct-matrix-body">
      <div className="ct-cells" role="region" aria-label="Scenario grid" tabIndex={0}>
        <table>
          <caption>Pick a stock move and exit volatility to update the chart.</caption>
          <thead><tr><th scope="col">Move</th>{moves.map(m=><th scope="col" key={m}>{percent(m)}</th>)}</tr></thead>
          <tbody>{vols.map(v=><tr key={v}>
            <th scope="row">{v}% IV</th>
            {moves.map(m=>{
              const gap=delta(compare(m,v,stress));
              const alpha=0.1+0.44*Math.min(1,Math.abs(gap)/600);
              return <td key={m}><button type="button" onClick={()=>pick(m,v)}
                aria-pressed={m===current.move && v===iv}
                aria-label={percent(m)+" stock, "+v+"% IV, "+dollars(gap)+" vs "+basis}
                style={{backgroundColor:"rgba("+(gap>=0?"22,148,121,":"189,75,61,")+alpha+")"}}>
                {dollars(gap)}
              </button></td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="ct-selection" aria-live="polite">
        <b>Stock {percent(current.move)} · IV {iv}%</b>
        <strong>{dollars(delta(current))} vs {basis}</strong>
        <p>The covered position {current.covered<0?"loses":"gains"} {abs(current.covered)} on the original $10,000.</p>
      </div>
    </div>
  </section>;
}

export default function Payoff() {
  const [move,setMove]=useState(2);
  const [iv,setIv]=useState(25);
  const [stress,setStress]=useState(false);
  const [shares,setShares]=useState(true);
  const select=(n:number)=>setMove(+n.toFixed(1));
  const current=compare(move,iv,stress);
  const points=Array.from({length:81},(_,i)=>compare(i/4-10,iv,stress));
  const effect=current.covered-current.stock;
  const costs=current.shareCost+current.callCost;
  return <><section className="ct-sim ct-panel" aria-label="Fictional scenario" tabIndex={-1}>
    <div className="ct-row">
      <div className="ct-eyebrow">Fictional stock · One-day P&amp;L</div>
      <button type="button" className="ct-reset" onClick={()=>{setMove(2);setIv(25);setStress(false);setShares(true);}}>Reset</button>
    </div>
    <h2>Cash, shares or a covered call?</h2>
    <p>The $10,000 example uses a $100 stock independent of the gas study.
      The covered position adds one short 30-day call at a $100 strike to 100 shares.</p>
    <dl className="ct-outcomes" aria-live="polite">
      {([["cash","Stay in cash"],["stock","100 shares"],["covered","Covered call"]] as const).map(([key,label])=>
        <div key={key} className={"ct-"+key}><dt>{label}</dt><dd>{dollars(current[key])}</dd></div>)}
    </dl>
    <Chart points={points} current={current} choose={select}/>
    <div className="ct-inputs">
      <label>
        <span className="ct-row">Stock move <strong>{percent(move)}</strong></span>
        <input type="range" min="-10" max="10" step="0.1" value={move} aria-label="Stock move"
          aria-valuetext={percent(move)} onChange={e=>select(+e.target.value)}/>
        <span className="ct-row"><small>−10%</small><small>$100 → {abs(current.exitSpot)}</small><small>+10%</small></span>
      </label>
      <label>
        <span className="ct-row">Exit volatility <strong>{iv}%</strong></span>
        <input type="range" min="25" max="75" value={iv} aria-label="Exit implied volatility"
          aria-valuetext={iv+"%"} onChange={e=>setIv(+e.target.value)}/>
        <span className="ct-row"><small>25%</small><small>Entry IV 50%</small><small>75%</small></span>
      </label>
    </div>
    <div className="ct-tradeoff">
      <p>At this exit, selling the call {Math.abs(effect)<.005 ? "breaks even" :
        <>{effect>0?"adds":"gives up"} <strong>{abs(effect)}</strong></>} versus shares alone.</p>
      <div className="ct-presets">
        {[points[0],points[points.length-1]].map(p=>
          <button type="button" key={p.move} aria-pressed={move===p.move} onClick={()=>select(p.move)}>
            <b>Stock {percent(p.move)}</b> · Covered {dollars(p.covered)}
          </button>)}
      </div>
    </div>
    <label className="ct-check">
      <input type="checkbox" checked={stress} onChange={e=>setStress(e.target.checked)}/>
      Stress the exit · $5 worse on shares and $10 more to buy back the call
    </label>
    <details className="ct-math">
      <summary>How the dollars add up</summary>
      <dl>
        <div><dt>Cash committed to shares</dt><dd>{abs(current.committed)}</dd></div>
        <div><dt>Unused starting cash</dt><dd>{abs(current.residual)}</dd></div>
        <div><dt>Share move before costs</dt><dd>{dollars(current.stock+current.shareCost)}</dd></div>
        <div><dt>Premium collected</dt><dd>{dollars(current.premium)}</dd></div>
        <div><dt>Call buyback at model price</dt><dd>{dollars(-current.buyback)}</dd></div>
        <div><dt>Assumed exit costs</dt><dd>{dollars(-costs)}</dd></div>
        <div><dt>Covered result</dt><dd>{dollars(current.covered)}</dd></div>
      </dl>
      <p>Buy 100 shares and sell one 30-day European call covering all 100 at a $100 strike.
        After one calendar day, buy it back with 29 days left and sell the shares. The premium comes with a liability.
        The model prices the call using Black–Scholes with a 4% rate, zero dividends and a 365-day year. Idle cash earns zero.</p>
      <p>Stress applies 5¢ per share to both stock exits and 10¢ per option share to the buyback.
        Other spreads, fees, taxes, financing and early assignment are excluded.
        The chart covers a limited range of moves. Losses can be larger. No probabilities or real fills are assumed.</p>
    </details>
  </section>
    <Sensitivity current={current} iv={iv} stress={stress} shares={shares} setShares={setShares}
      pick={(n,v)=>{select(n);setIv(v);}}/>
  </>;
}
