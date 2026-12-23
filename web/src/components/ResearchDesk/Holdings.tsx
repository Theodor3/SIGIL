import { useMemo, useRef, useState } from 'react';
import { saveDesk } from '../../lib/deskExport';
import { holdingsTable } from '../../lib/deskTables';
import { parsePanel, type Change, type Panel } from './holdings.ts';
import ivv from './ivv.json';

const example = ivv as Panel;
const pct=(n:number|null)=>n===null?'—':n.toFixed(3)+'%';
const ny=(stamp:string)=>new Date(stamp).toLocaleString('en-US',{
  timeZone:'America/New_York',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'
});
const sorts:Record<string,(a:Change,b:Change)=>number>={
  'Largest move':(a,b)=>Math.abs(b.deltaPp)-Math.abs(a.deltaPp),
  'Weight increased':(a,b)=>b.deltaPp-a.deltaPp,
  'Weight decreased':(a,b)=>a.deltaPp-b.deltaPp,
  'Current weight':(a,b)=>(b.newPct??0)-(a.newPct??0),
  'Issuer':(a,b)=>a.name.localeCompare(b.name)
};

export default function Holdings() {
  const seq=useRef(0);
  const [data,setData]=useState(example);
  const [error,setError]=useState('');
  const [status,setStatus]=useState('all');
  const [query,setQuery]=useState('');
  const [sort,setSort]=useState('Largest move');
  const [limit,more]=useState(60);
  const [old,recent]=data.snapshots;
  const visible=useMemo(()=>data.changes.filter(c=>(status==='all'||c.status===status)
    && (c.name+' '+(c.ticker??'')).toLowerCase().includes(query.trim().toLowerCase())).sort(sorts[sort]),
    [data,query,status,sort]);
  function replace(next:Panel) {
    seq.current++; setData(next); setError(''); setStatus('all'); setQuery(''); setSort('Largest move'); more(60);
  }
  async function load(file:File) {
    const token=++seq.current;
    try {
      if(file.size>12000000) throw Error();
      const panel=parsePanel(JSON.parse(await file.text()));
      if(token===seq.current) replace(panel);
    } catch {
      if(token===seq.current) setError('Could not read this panel. Use a complete Sigil N-PORT comparison under 12 MB. The previous data is still shown.');
    }
  }
  function exportView() {
    saveDesk(...holdingsTable(data,visible));
  }
  const max=Math.max(0.000001,...visible.map(c=>Math.abs(c.deltaPp)));
  return <section className="rd-pane" aria-label="Holdings changes">
    <div className="rd-heading">
      <div><small>{data===example?'IVV / PUBLIC SEC FILINGS':'LOCAL N-PORT / '+data.seriesId}</small>
        <h2>{data.fundName}</h2><p>Known by {ny(data.asOf)}</p></div>
      <div className="rd-actions">
        <label>Load panel.json <input type="file" accept=".json,application/json" onChange={e=>{
          const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f) void load(f);
        }}/></label>
        {data!==example && <button onClick={()=>replace(example)}>Restore IVV</button>}
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="rd-snapshots">{data.snapshots.map(s=><article key={s.accession}>
      <small>HOLDINGS ON {s.reportDate}</small>
      <h3>{s.equityClasses} share classes · {pct(s.weightPct)} of NAV</h3>
      <p>{s.positions} total positions · usable {ny(s.availableAt)}</p>
      {data===example && <a target="_blank" rel="noreferrer" href={'https://www.sec.gov/Archives/edgar/data/1100663/'+s.accession.replace(/-/g,'')+'/'+s.accession+'-index.htm'}>SEC filing {s.accession} ↗</a>}
    </article>)}</div>
    <p>{data===example && 'EdgarTools read the two filings and OpenBB Core normalized the positions. The example waits until the next market open after each filing. '}
      Matching uses share-class identifiers. An identifier change can appear as an addition and a removal.
      Prices and fund flows also change weights.</p>
    <div className="rd-controls">
      <label>Issuer or ticker<input type="search" value={query} onChange={e=>{setQuery(e.target.value);more(60);}} placeholder="Search holdings"/></label>
      <label>Share classes<select value={status} onChange={e=>{setStatus(e.target.value);more(60);}}>
        {['all','added','removed','retained'].map(s=><option key={s} value={s}>{s[0].toUpperCase()+s.slice(1)} ({s==='all'?data.changes.length:data.changes.filter(c=>c.status===s).length})</option>)}
      </select></label>
      <label>Sort by<select value={sort} onChange={e=>{setSort(e.target.value);more(60);}}>{Object.keys(sorts).map(k=><option key={k}>{k}</option>)}</select></label>
      <button disabled={!visible.length} onClick={exportView}>Export {visible.length} to workspace</button>
    </div>
    <div className="rd-scroll" tabIndex={0} role="region" aria-label="Holdings table" key={query+sort+status+recent.sha256}>
      <table><thead><tr><th>Issuer</th><th>Class status</th><th>{old.reportDate}</th><th>{recent.reportDate}</th><th>Change (pp)</th></tr></thead>
        <tbody>{visible.slice(0,limit).map((c,i)=><tr key={i}>
          <th scope="row">{c.name}{c.ticker && <small> · {c.ticker}</small>}</th>
          <td>{c.status}</td><td>{pct(c.oldPct)}</td><td>{pct(c.newPct)}</td>
          <td className={c.deltaPp<0?'rd-down':'rd-up'}><span className="rd-bar" aria-hidden="true">
            <i style={{width:50*Math.abs(c.deltaPp)/max+'%',left:c.deltaPp<0?undefined:'50%',right:c.deltaPp<0?'50%':undefined}}/></span>
            {c.deltaPp>0?'+':''}{c.deltaPp.toFixed(4)}</td></tr>)}</tbody></table>
      {!visible.length && <p role="status">No classes match these filters.</p>}
      {visible.length>limit && <button onClick={()=>more(limit+100)}>Show more · {visible.length-limit} remaining</button>}
    </div>
    <p>Weights use fund net assets. Changes use percentage points (pp). A dash means the class is absent from the selected long common shares.</p>
    <details><summary>Import a different fund</summary><p>Use the same fund series for both dates. Prepare the local files described in research/filing_sources/README.md. Use EdgarTools and OpenBB Core, or append --stdlib for two public SEC XML files with Python 3.11 or newer.</p>
      <pre>./research/workspace/sigil-tools.cmd filings "$HOME/SigilPrivate/manifest.json" "$HOME/SigilPrivate/panel.json"</pre>
      <p>Load the resulting panel above. The browser reads it locally. Only the selected rows are included when you export.</p>
    </details>
  </section>;
}
