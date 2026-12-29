import { useState } from "react";
import data from "./eqt.json";
import { pct, price } from "./scenario";

const expiries=[...new Set(data.calls.concat(data.puts).map(r=>r.expiry))].sort();
const monthDay=(s:string)=>s.slice(5).replace("-","/");
type Quote = typeof data.calls[number];
const spread=(q:Quote)=> (Math.round(q.ask*100)-Math.round(q.bid*100))/100;
const relative=(q:Quote)=>spread(q)/((q.bid+q.ask)/2);

export default function EqtSpreads(){
  const [side,setSide]=useState<"calls"|"puts">("calls");
  const [expiry,setExpiry]=useState("2025-06-20");
  const [pick,setPick]=useState(49);
  const rows=data[side].filter(r=>r.expiry===expiry);
  const strikes=[...new Set(rows.map(r=>r.strike))].sort((a,b)=>a-b);
  const selected=strikes.reduce((best,k)=>Math.abs(pick-k)<Math.abs(best-pick)?k:best);
  const quotes=data.closes.map(d=>rows.find(q=>q.strike===selected&&q.date===d.date));
  const widest=Math.max(...quotes.map(q=>q?spread(q):0),.01);
  return <section className="qt-panel qt-eqt" aria-label="Archived EQT option spreads">
    <div className="qt-row">
      <h2>EQT option spreads</h2><span className="qt-label">April 2025 · {data.calls.length+data.puts.length} archived quotes</span>
    </div>
    <p>Three sessions around the April 22 earnings release. Quotes are daily snapshots in dollars per share. Quote times and sizes are unavailable.</p>
    <div className="qt-chain">
      <div>
        <div className="qt-row">
          <div className="qt-switch">
            {(["calls","puts"] as const).map(s=><button type="button" key={s} aria-pressed={side===s}
              onClick={()=>setSide(s)}>{s==="calls"?"Calls":"Puts"}</button>)}
          </div>
          <label>Expiry <select aria-label="Option expiry" value={expiry} onChange={e=>setExpiry(e.target.value)}>
            {expiries.map(s=><option key={s} value={s}>{s}</option>)}
          </select></label>
        </div>
        <p>Pick a strike · each square shows spread ÷ midpoint</p>
        <div className="qt-heatmap">
          {strikes.map(k=><button type="button" key={k} aria-pressed={selected===k} onClick={()=>setPick(k)}
            aria-label={"Strike "+k}>
            {price(k,false,k%1===0?0:2)}
            <span>{data.closes.map(d=>{
              const q=rows.find(r=>r.strike===k&&r.date===d.date);
              return <i key={d.date} title={d.date+" · "+(q?pct(relative(q)):"Missing")}
                style={{background:!q?"#344153":relative(q)<.05?"var(--up)":relative(q)<.15?"var(--gold)":"var(--down)"}}/>;
            })}</span>
          </button>)}
        </div>
        <p><span className="qt-up">Under 5%</span> · <span className="qt-warning">5 to &lt;15%</span> · <span className="qt-down">15%+</span> · Gray missing</p>
      </div>
      <div>
        <h3>{price(selected)} {side==="calls"?"call":"put"} · {expiry}</h3>
        <div className="qt-quote-row qt-label"><span>Date</span><span>Bid</span><span>Ask</span><span>Spread</span><span>Of mid</span></div>
        {data.closes.map((d,i)=>{
          const q=quotes[i];
          return <div className="qt-quote-row" key={d.date}>
            <span>{monthDay(d.date)}</span>
            {q?<><span className="qt-up">{q.bid.toFixed(2)}</span><span className="qt-down">{q.ask.toFixed(2)}</span>
              <span>{spread(q).toFixed(2)}</span><span>{pct(relative(q))}</span>
              <i style={{width:spread(q)/widest*100+"%"}}/></>:<span className="qt-missing">No observation</span>}
          </div>;
        })}
        <p>Bars compare dollar spreads on this contract. These observations stay separate from stock costs and cannot establish a fill.</p>
        <p>Stock closes · {data.closes.map(row=>monthDay(row.date)+" "+price(row.close)).join(" · ")}</p>
      </div>
    </div>
    <p>Adapted from <a href="https://www.dolthub.com/repositories/post-no-preference/options">post-no-preference/options</a> under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</p>
  </section>;
}
