import { useState } from 'react';
import starts from '../data/portfolioStarts.json';
import { compareStarts } from '../lib/compareStarts';
import './Concentration.css';

const study = compareStarts(starts);
const pct = (v:number) => (v*100).toFixed(2)+'%';
const pp = (v:number) => (v>0?'+':'')+(v*100).toFixed(2)+' pp';
const usd = (v:number) => Math.round(v).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
const medianStart = [...starts].sort((a,b)=>a.full-b.full)[9].offset;
const names=['Simple frequency','Equal-weight 36','SPY held throughout'];
const scale=Math.max(...study.transitions.flatMap(t=>[Math.abs(t.fullSpread),Math.abs(t.reducedSpread)]));
const worst=starts.reduce((a,b)=>a.drawdown<b.drawdown?a:b).offset;
export default function Concentration(){
  const [offset,select]=useState(medianStart);
  const [base,compare]=useState(0);
  const row=starts[offset], pair=study.transitions[offset];
  const paths=row.sample.map(([,a,...refs])=>[Number(a),Number(refs[base])]);
  const top=Math.max(...paths.flat());
  const path=(i:number)=>paths.map((v,j)=>(j?'L':'M')+(800*j/(paths.length-1)).toFixed(1)+','+(192-184*v[i]/top).toFixed(1)).join(' ');
  const last=paths[paths.length-1];
  return <article className="sgc">
    <header><span>Trend research · 2021–26 · Before costs</span>
      <h1>How much did two stocks matter?</h1>
      <p>Removing Microsoft and Nvidia cut the number of wins against the same 36-stock basket from <b>{study.fullWins} to {study.reducedWins} in 20 starts</b>.
        The alternative picks earned less on {study.lowerStrategyReturns} starts. Both portfolios held cash on the same dates.</p>
    </header>
    <div className="sgc-layout"><section>
      <h2>Gap to the fixed basket</h2>
      <p>Each row is a different start. Choose one to inspect the dates and returns.</p>
      <div className="sgc-key"><span>All eligible</span><span>Without MSFT &amp; NVDA</span></div>
      <div className="sgc-grid" aria-label="Cumulative return gaps by start">
        {study.transitions.map(t=><button key={t.offset} onClick={()=>select(t.offset)} aria-pressed={offset===t.offset}
          aria-label={starts[t.offset].start+' full gap '+pp(t.fullSpread)+', reduced gap '+pp(t.reducedSpread)}>
          <span>{starts[t.offset].start.slice(5)}</span><i>
          {[t.fullSpread,t.reducedSpread].map((g,j)=><b key={j} style={{left:(50+Math.min(0,g)*49/scale)+'%',width:Math.abs(g)*49/scale+'%'}}/>)}</i>
          <em>{t.fullState} → {t.reducedState}</em>
        </button>)}
      </div>
      <p>Median change in the cumulative gap <strong>{pp(study.medianPairedChange)}</strong>. {study.lostWins} wins disappeared and {study.gainedWins} new ones appeared.</p>
    </section>
    <section>
      <h2>{row.start} → {row.end}</h2>
      <p>{row.periods} invested periods · {row.skipped} in cash · {offset===medianStart?'10th of 20 by return':'Start '+(offset+1)+' of 20'}</p>
      <dl aria-live="polite">{[['Full top five',pct(row.full)],['Two excluded',pct(row.reduced)],['Fixed basket',pct(row.benchmark)],['Paired change',pp(pair.pairedChange)]].map(([key,v])=><div key={key}><dt>{key}</dt><dd>{v}</dd></div>)}</dl>
      <h2>Growth of $10,000</h2>
      <label>Full top five vs. <select aria-label="Growth benchmark" value={base} onChange={e=>compare(+e.target.value)}>
        {names.map((name,i)=><option value={i} key={name}>{name}</option>)}</select></label>
      <div className="sgc-key"><span>Full {usd(last[0])}</span><span>{names[base]} {usd(last[1])}</span></div>
      <svg role="img" aria-label={'Gross growth for the full strategy and '+names[base]+' from '+row.start+' to '+row.end} viewBox="0 0 800 200">
        {[.25,.5,.75,1].map(v=><path key={v} d={'M0 '+(192-184*v)+'h800'} stroke="#34493e"/>)}
        <path d={'M0 '+(192-184*10000/top)+'h800'} stroke="#a6b6ad" strokeDasharray="4 6" />
        <path d={path(1)} stroke="#f2b27b" strokeWidth="3" fill="none"/>
        <path d={path(0)} stroke="#95dfbe" strokeWidth="4" fill="none"/>
      </svg>
      <p>The largest daily-close drop for this start was <b>{pct(row.drawdown)}</b> from {row.peak} to {row.trough}. {row.recovery?'Recovered '+row.recovery+'.':'Still below that peak at the end.'}</p>
      <div className="sgc-jump"><button onClick={()=>select(worst)}>Worst drawdown</button><button onClick={()=>select(medianStart)}>Middle start</button></div>
      <details><summary>How the replay works</summary>
        <p>Five equal positions entered at the next close and reset every 20 sessions. The simple rule ranks by how often each stock rose over prior 20-session intervals. It beat the full trend model on {starts.filter(r=>r.full<r.simple).length} starts.</p>
        <p>Daily equity levels are sampled every 10 sessions plus extreme dates. The dotted line marks $10,000. SPY stays invested. The overlap, surviving companies, revised prices and changes to replacement holdings prevent a causal claim. No fees or slippage included.</p>
      </details>
    </section></div>
  </article>;
}
