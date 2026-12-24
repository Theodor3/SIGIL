import { lazy, Suspense, useMemo, useState } from 'react';
import panel from '../data/factorPanel.json';
import { compareFactors, minMonths, type Mode, type Match } from '../lib/factorComparison';
import type { DiversifiedResult } from '../lib/diversifiedStrategy';
import { useStudyFocus } from '../hooks/useStudyFocus';
import { saveDesk } from '../lib/deskExport';
import FactorBlend from './FactorBlend';
import './FactorLens.css';

const FactorChart=lazy(()=>import('./FactorChart'));
const labels = {gap:'Trend minus fixed',trend:'Trend',fixed:'Fixed mix'};
const modes:Mode[]=['gap','trend','fixed'];
const fmt=(r:number|null)=>r===null?'—':(r>=0?'+':'')+r.toFixed(3);
const shortcuts=['Beta','CustomerMomentum','iomom_supp','Mom12m'];
function save(row:Match,mode:Mode,cost:number) {
  const text=['date,'+(mode==='gap'?'trend_minus_fixed_pp':mode+'_pct')+',factor_pct,factor,fee_bps_per_side',
    ...row.points.map(p=>[p.date,p.value,p.reference,row.factor.id,cost].join(','))].join('\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/csv'}));
  const a=document.createElement('a'); a.download='sigil-'+mode+'-'+row.factor.id+'-'+cost+'bp.csv'; a.href=url; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function FactorLens({result, cost}:{result:DiversifiedResult;cost:number}) {
  useStudyFocus('factor-lens');
  const [mode,modeSet]=useState<Mode>('gap');
  const [id,choose]=useState('CustomerMomentum');
  const [query,search]=useState('');
  const view=useMemo(()=>{
    try { return compareFactors(panel,result.version,result.equity,mode); }
    catch { return null; }
  },[result,mode]);
  if (!view) return <p role="alert">The factor sample does not match this study. Rebuild it before comparing returns.</p>;
  const {matches,eligible}=view;
  const selected=matches.find(r=>r.factor.id===id)!;
  const {factor,points,r}=selected;
  const end=points[points.length-1];
  const list=matches.filter(({factor:f})=>[f.id,f.name,f.category,f.authors].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <><section id="factor-lens" className="fl" tabIndex={-1} aria-label="Factor comparison">
    <div className="fl-title"><div><p className="strategy-kicker">DUCKDB / MONTHLY RETURNS</p>
      <h2>What moves with the strategy?</h2></div>
      <button className="fl-save" type="button" disabled={!list.length} onClick={() => saveDesk(
        'factors', labels[mode]+' · '+cost+' bps per side',
        'OSAP monthly long-short portfolios vs. the Sigil ETF study. Correlation is unitless. Missing comparisons stay blank.',
        list.map(({factor:f,r,points:p}) => ({
          Category:f.category, Factor:f.id, Name:f.name, Strategy:labels[mode], FeeBps:cost,
          FirstMonth:p[0]?.date.slice(0,7) ?? null, LastMonth:p[p.length-1]?.date.slice(0,7) ?? null,
          Months:p.length, Missing:eligible-p.length, Correlation:r, AbsoluteR:r===null ? null : Math.abs(r)
        }))
      )}>Export {list.length} to workspace</button>
      <button className="fl-save" type="button" disabled={r===null} onClick={()=>save(selected,mode,cost)}>Export paired months ↓</button></div>
    <p className="fl-intro">Compare the same ETF run at {cost} bps per side with {matches.length} published long–short portfolios.
      {' '}The selected period has {eligible} complete return months within the archive. It ends in December 2025.</p>
    <div className="fl-modes" role="group" aria-label="Strategy return series">
      {modes.map(k=><button key={k} type="button" aria-pressed={mode===k} onClick={()=>modeSet(k)}>{labels[k]}</button>)}
      <button type="button" onClick={() => {
        const blend = document.getElementById('factor-blend');
        blend?.focus({ preventScroll: true });
        blend?.scrollIntoView({ block: 'start' });
      }}>Combine factors ↓</button>
    </div>
    <div className="fl-grid">
      <div className="fl-detail">
        <div className="fl-stats" aria-live="polite"><div><h3>{factor.name}</h3><p>{factor.id} · {factor.authors}, {factor.year}</p></div>
          <div><small>Correlation</small><strong>{fmt(r)}</strong></div></div>
        <p className="fl-window">{points.length} matched / {eligible-points.length} missing
          {end && ' · '+points[0].date.slice(0,7)+' to '+end.date.slice(0,7)}</p>
        {r===null?<p className="fl-empty">No comparison. We need at least {minMonths} matching months and variation in both series.</p>:
          <Suspense fallback={<p role="status">Preparing the chart…</p>}>
            <FactorChart points={points} name={labels[mode]+(mode==='gap'?' (pp)':' (%)')} benchmark={id+' (%)'}/>
          </Suspense>}
        <div className="fl-presets" role="group" aria-label="Example factors">
          {shortcuts.map(key=><button type="button" key={key} aria-pressed={id===key} onClick={()=>{choose(key);search('')}}>{key}</button>)}
        </div>
      </div>
      <div className="fl-list"><input type="search" aria-label="Search factors" placeholder="Find a factor or author" value={query} onChange={e=>search(e.target.value)}/>
        <div className="fl-legend"><span>{list.length} factors · highest |r| first</span><span>Months / r</span></div>
        <div className="fl-scroll" key={query} tabIndex={0} role="region" aria-label="Factor matches">
          {!list.length && <p>No matches. Try “momentum”.</p>}
          {list.map(({factor:f,r:score,points:pts})=><button key={f.id} type="button" onClick={()=>choose(f.id)} aria-pressed={id===f.id}>
            <span>{f.id}<small>{f.name}</small></span><span>{pts.length}</span><b>{fmt(score)}</b>
          </button>)}
        </div>
      </div>
    </div>
    <p className="fl-note">{mode==='gap'?'The gap is the trend return less the fixed mix return, in percentage points. ':''}
      Pearson correlation measures how the two monthly series moved together. A negative value means they tended to move in opposite directions.
      Searching 212 factors can produce large correlations by chance.</p>
    <details><summary>Dates, costs and sources</summary>
      <p>{panel.engine} aligned the strategy and factor calendars. The first month is the starting value. The last month needs a later observation to confirm its end.
      Only matching dates contribute. Missing returns stay missing. Lines connect available observations. Market holidays and provider revisions have not been audited.</p>
      <p>Each row uses its own available sample. {matches.filter(item=>item.r!==null).length} comparisons meet the {minMonths}-month minimum.
      Sigil costs apply to the ETF portfolios only. Factor returns retain the authors’ conventions. These retrospective comparisons do not affect live signals.</p>
      <p>Andrew Y. Chen and Tom Zimmermann, <a href="https://www.openassetpricing.com/data/" target="_blank" rel="noreferrer">Open Source Cross-Sectional Asset Pricing</a> (2022).
        {' '}<a href="https://huggingface.co/datasets/OpenSourceAP/CrossSection" target="_blank" rel="noreferrer">Release {panel.release}</a>, filtered and rounded to nine decimal places under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.</p>
    </details>
  </section>
    <FactorBlend result={result} cost={cost} mode={mode} setMode={modeSet} />
  </>;
}
