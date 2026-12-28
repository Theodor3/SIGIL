import { useState } from "react";
import data from "./books.json";
import "./books.css";

type Schedule = "weekly" | "fed";
type Entry = typeof data.weekly.rows[number] & {
  odds?: {cut:number|null; raise:number|null};
};
const {rules,names,periods,labels} = data;
const benchmark = rules.length;
const signed = (n:number, unit="%") => (n>0?"+":"")+n.toFixed(n!==0 && Math.abs(n)<.005?4:2)+unit;
const money = (n:number) => n.toLocaleString("en-US",{style:"currency",currency:"USD"});
const tone = (n:number) => n<0?"mb-down":n>0?"mb-up":"";
const prob = (v:number|null) => v==null?"No eligible quote":(100*v).toFixed(1)+"%";
const info = [
  "Follow the strongest 21-session price move across eight instruments. Price leadership is our proxy for consensus.",
  "Buy the weakest 21-session performer in the same group and look for a rebound.",
  "When EUR/USD and the leading commodity fund are both rising, hold that fund. Otherwise hold SPY.",
  "Use oil and gas fund moves to rank energy stocks by their historical sensitivity to both funds.",
  "Follow the strongest of the other four rules over the last 12 completed rounds. Start with Consensus until four results are available.",
];
function explain(r:Entry, j:number) {
  switch (j) {
    case 0: return "Highest 21-session return in the group at "+signed(r.leader)+".";
    case 1: return "Lowest 21-session return in the group at "+signed(r.laggard)+".";
    case 2: return "EUR/USD moved "+signed(r.euro)+" over 20 fixes through "+r.fxDate+
      ". "+names[r.fund]+" led the two funds at "+signed(r.fundTrend)+" over 21 sessions.";
    case 3: return "Five sessions against SPY gave oil "+signed(r.oil," pp")+" and gas "+signed(r.gas," pp")+
      ". Estimated exposures of "+r.oilBeta.toFixed(2)+" and "+r.gasBeta.toFixed(2)+
      " gave the highest combined score, "+signed(r.expected," pp")+".";
    default: return r.learned<4?"Defaulted to Consensus with only "+r.learned+" prior results.":
      "Followed "+rules[r.follows]+", the highest average return over "+r.learned+
      " completed rounds through "+r.lastLearned+".";
  }
}

export default function Books() {
  const [sample,switchSample]=useState<Schedule>("weekly");
  const [period,switchPeriod]=useState(0);
  const [cost,switchCost]=useState(10);
  const [chosen,focus]=useState(4);
  const [picked,choose]=useState("");
  const source=data[sample];
  const trades=source.tests.find(t=>t.bps===cost)!.books;
  const {frozen}=source;
  const locked=trades[frozen.follows].summaries[2].result;
  const adaptive=trades[rules.indexOf("Adaptive")].summaries[2].result;
  const results=trades.map(b=>b.summaries[period]);
  const gross=source.tests[0].books.map(b=>b.summaries[period].result);
  const timing=data.timing[period];
  const feeIndex=source.tests.findIndex(t=>t.bps===cost);
  const offsets=timing.offsets.map(t=>t.scores[feeIndex][chosen]);
  const maxGap=Math.max(1,...offsets.map(Math.abs));
  const control=results[benchmark];
  const best=Math.max(...results.slice(0,benchmark).map(b=>b.result));
  const winner=results.findIndex(b=>b.result===best);
  const rows:Entry[]=source.rows;
  const indices=rows.map((_,i)=>i).filter(i=>period===0 || (rows[i].date<"2024-01-01")===(period===1));
  const n=indices.length;
  const first=indices[0], last=indices[n-1];
  const index=indices.find(i=>rows[i].date===picked)??last;
  const r=rows[index], k=r.picks[chosen];
  const active=results[chosen];
  const book=trades[chosen];
  const [net,tag]=book.tape[index];
  const start=book.tape.slice(first,index).reduce((v,item)=>v*(1+item[0]/100),10000);
  const buy=start*data.stake/(1+cost/10000);
  const fees=buy*(cost/10000)*(2+r.returns[k]/100);
  const span=Math.max(5,Math.ceil(Math.max(...[...gross,...results.map(b=>b.result)].map(Math.abs))/5)*5);
  const len=(p:number)=>Math.abs(p)/span*50;
  const bar=(p:number,css:string)=><i className={css} style={{
    left:(p<0?50-len(p):50)+"%",width:len(p)+"%"
  }}/>;
  const score=trades.map((b,j)=>({j,ret:b.tape[index][0]}));
  const weeklyBest=score.slice(0,benchmark).sort((a,b)=>b.ret-a.ret)[0];
  const winners=score.slice(0,benchmark).filter(s=>s.ret>score[benchmark].ret).length;
  return <div className="mb-books">
    <div className="mx-card mb-header">
      <div className="mb-heading">
        <div>
          <span className="mb-label">Historical paper competition</span>
          <h2>Five rules, one benchmark</h2>
        </div>
        <div className="mb-controls">
          <label>Paper sample
            <select value={sample} onChange={e=>{switchSample(e.target.value as Schedule);choose("");}}>
              <option value="weekly">Every five sessions</option>
              <option value="fed">Fed decisions</option>
            </select>
          </label>
          <label>Review period
            <select value={period} onChange={e=>{switchPeriod(Number(e.target.value));choose("");}}>
              {periods.map((p,i)=><option key={p} value={i}>{p}</option>)}
            </select>
          </label>
          <label>Cost per side
            <select value={cost} onChange={e=>switchCost(Number(e.target.value))}>
              {source.tests.map(t=><option key={t.bps} value={t.bps}>{t.bps} bp</option>)}
            </select>
          </label>
        </div>
      </div>
      <p className="mb-standfirst">{rows[first].entry} to {rows[last].exit} · {n} completed rounds · $10,000 each · 25% invested for five sessions, 75% cash</p>
      <div className="mb-verdict" aria-live="polite">
        <strong>{rules[winner]}</strong> led the five rules at <b>{signed(best)}</b> net.
        {best<control.result?" Even the leader trailed":best>control.result?" It beat":" It matched"} the equal basket
        {best!==control.result?" by "+Math.abs(best-control.result).toFixed(2)+" percentage points":""}.
        {best<0?" Every rule lost money.":""}
      </div>
      <div className="mb-compare">
        <figure>
          <div className="mb-heading">
            <h3>Account return</h3>
            <span className="mb-key"><i/>Before costs <i/>Net</span>
          </div>
          <div className="mb-row mb-axis">
            <span>Strategy</span>
            <div><span>−{span}%</span><span>0</span><span>+{span}%</span></div>
            <span>Net</span>
          </div>
          {[...rules,"Equal basket"].map((name,j)=>{
            const v=results[j].result;
            const content=<>
              <span>{name}</span>
              <span className="mb-plot" aria-hidden="true">
                {bar(gross[j],"mb-before")}{bar(v,"mb-after "+tone(v))}
              </span>
              <b className={tone(v)}>{signed(v)}</b>
            </>;
            const hint=name+" • "+signed(gross[j])+" before costs • "+signed(v)+" net";
            return j===benchmark?<div className="mb-row mb-reference" title={hint} key={name}>{content}</div>:
              <button className="mb-row" type="button" key={name} title={hint}
                aria-label={name} aria-pressed={chosen===j} onClick={()=>focus(j)}>{content}</button>;
          })}
          <figcaption>Select a strategy to inspect its decisions. The benchmark splits the same stake equally across all eight instruments and pays the same trading costs.</figcaption>
        </figure>
        <section className="mb-focus" aria-label="Selected strategy">
          <span className="mb-label">Strategy {chosen+1} / 5</span>
          <h3>{rules[chosen]}</h3>
          <p>{info[chosen]}</p>
          <div className="mb-equity">{money(active.equity)}</div>
          <span className={tone(active.result-control.result)}>{signed(active.result-control.result," pp")} vs basket</span>
          <dl>
            <div><dt>Before costs</dt><dd>{signed(gross[chosen])}</dd></div>
            <div><dt>Trading costs</dt><dd>{money(active.costs)}</dd></div>
            <div><dt>Worst exit drawdown</dt><dd>{signed(active.draw)}</dd></div>
            <div><dt>Beat basket</dt><dd>{active.ahead} / {n}</dd></div>
            <div><dt>Profitable rounds</dt><dd>{active.wins} / {n}</dd></div>
            <div><dt>Gains erased by costs</dt><dd>{active.erased}</dd></div>
          </dl>
        </section>
      </div>
      {sample==="weekly"&&<details className="mb-robust">
        <summary>Starting date check · {rules[chosen]} beat the basket on {offsets.filter(d=>d>0).length} of 5 schedules</summary>
        <p>Shift the starting close by up to four sessions. Each schedule has its own history. We trim longer schedules to {timing.common} rounds for this comparison, so the first result can differ from the main chart. These samples overlap.</p>
        {timing.offsets.map(({offset,start})=>{
          const gap=offsets[offset];
          const size=50*Math.abs(gap)/maxGap;
          return <div className="mb-row mb-offset" key={offset}>
            <span>{start}</span>
            <span className="mb-plot" aria-hidden="true"><i className={tone(gap)} style={{left:(gap<0?50-size:50)+"%",width:size+"%"}}/></span>
            <b className={tone(gap)}>{signed(gap," pp")}</b>
          </div>;
        })}
        <p>Net return minus the equal basket in percentage points. Dates are the first decision closes in the selected period.</p>
      </details>}
    </div>

    <section className="mx-card mb-review">
      <div className="mb-heading">
        <div><span className="mb-label">Automatic reviews · Round {index-first+1} of {n}</span>
          <h2>What happened that week?</h2></div>
        <div className="mb-skip">
          <button type="button" aria-label="Previous review" disabled={index<=first} onClick={()=>choose(rows[index-1].date)}>‹</button>
          <label>Review week
            <select value={r.date} onChange={e=>choose(e.target.value)}>
              {[...indices].reverse().map(i=><option value={rows[i].date} key={i}>{rows[i].date}</option>)}
            </select>
          </label>
          <button type="button" aria-label="Next review" disabled={index>=last} onClick={()=>choose(rows[index+1].date)}>›</button>
        </div>
      </div>
      <p className="mb-standfirst">Signal at {r.date} close · Bought {r.entry} open · Sold {r.exit} open</p>
      <div className="mb-compare">
        <div>
          <h3>{winners} of 5 beat the basket</h3>
          <p>{score.slice(0,benchmark).filter(s=>s.ret===weeklyBest.ret).map(s=>rules[s.j]).join(" and ")} ranked first at {signed(weeklyBest.ret)} net.</p>
          <div className="mb-week mb-axis"><span>Rule</span><span>Held</span><span>Net</span><span>vs basket</span></div>
          {score.map(({j,ret})=>{
            const content=<><span>{rules[j]??"Equal basket"}</span>
              <span>{j===benchmark?"All 8":names[r.picks[j]]}</span>
              <b className={tone(ret)}>{signed(ret)}</b>
              <span>{j===benchmark?"—":signed(ret-score[benchmark].ret," pp")}</span></>;
            return j===benchmark?<div key={j} className="mb-week mb-reference">{content}</div>:
              <button key={j} type="button" className="mb-week" aria-label={"Review "+rules[j]}
                aria-pressed={j===chosen} onClick={()=>focus(j)}>{content}</button>;
          })}
          {sample==="fed"&&r.odds&&<p className="mb-odds">Kalshi · Cut {prob(r.odds.cut)} · Raise {prob(r.odds.raise)}. Two-sided midpoints from hourly bars ending 24 to 30 hours before the statement. These estimates provide context and never enter the rules.</p>}
        </div>
        <div className="mb-focus" aria-live="polite">
          <span className="mb-label">{rules[chosen]} · {names[k]}</span>
          <h3>{labels[tag]}</h3>
          <p>{explain(r,chosen)}</p>
          <dl>
            <div><dt>Invested before buy costs</dt><dd>{money(buy)}</dd></div>
            <div><dt>Asset after one session</dt><dd>{signed(r.first[k])}</dd></div>
            <div><dt>Asset after five sessions</dt><dd>{signed(r.returns[k])}</dd></div>
            <div><dt>Round-trip costs</dt><dd>{money(fees)}</dd></div>
            <div><dt>Account profit or loss</dt><dd className={tone(net)}>{money(start*net/100)}</dd></div>
            <div><dt>Ending balance</dt><dd>{money(start*(1+net/100))}</dd></div>
          </dl>
          <p>Best in hindsight · {names[r.alternative]} {signed(r.returns[r.alternative])} gross. {k===r.alternative?"This pick led the group.":"The selected instrument lagged by "+(r.returns[r.alternative]-r.returns[k]).toFixed(2)+" pp."}</p>
        </div>
      </div>
      <details><summary>How the replay works</summary>
        <p>At the selected close, Adaptive had {r.learned} eligible rounds{r.lastLearned?" through "+r.lastLearned:""}. It {r.learned<4?"defaulted to Consensus":"followed "+rules[r.follows]}. Only exits strictly before {r.date} qualified.</p>
        {period!==1&&<div className="mb-fixed">
          <h3>Did switching rules help from 2024 onward?</h3>
          <p>We froze the rule choice on {frozen.cutoff} using the last {frozen.learned} completed rounds through {frozen.lastLearned}. We kept following {rules[frozen.follows]} as it made new picks. Adaptive could still switch rules.</p>
          <p>For decisions from 2024 onward at {cost} bp per side, Adaptive returned <b>{signed(adaptive)}</b> and the fixed rule returned <b>{signed(locked)}</b>. The gap was <b className={tone(adaptive-locked)}>{signed(adaptive-locked," pp")}</b>. We added this check after seeing the replay.</p>
        </div>}
        <p>Each book starts fresh in the selected period. Adaptive retains strictly earlier results from the same schedule. Every stake expires and gets sold even if the next pick repeats. Cash earns zero. Costs include an allowance for slippage on both sides. The drawdown uses completed exits and can miss larger losses while invested.</p>
        <p>Names chosen with hindsight · {names.join(", ")}. Yahoo adjusted opens and closes through {data.through}. USO and UNG are oil and natural gas funds. The macro rule uses ECB reference rates strictly before the decision. Transmission uses a joint regression against 126 earlier sessions that end before the five-session move.</p>
        <p>The two schedules overlap. The Fed replay starts at the next open after each of 32 meetings in 2022–25, including unchanged rates. Idle days remain in cash. Basis points (bp) measure cost per trade. Percentage points (pp) compare returns. Historical simulations only. No broker access or change to the active contest.</p>
      </details>
    </section>
  </div>;
}
