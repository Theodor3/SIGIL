import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { saveDesk } from '../../lib/deskExport';
import { optionsTable } from '../../lib/deskTables';
import { greekNames, names, parseReport, type Report } from './report';
import example from './example.json';
import quantlibExample from './quantlib-example.json';
import { workedExample } from './workedExample';
import StrategyComparison from './StrategyComparison';
import { startingCell } from './comparison';
import './options.css';

const money=(v:number)=>v.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2});
const readable=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:4});
const inputURL='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(example,null,2)+'\n');
const units={delta:'per $1 move',gamma:'delta per $1',theta:'per day',vega:'per IV point',rho:'per rate point'};

function bundledReport(value:unknown):Report|null {
  if(value===null) return null;
  try {
    const report=parseReport(value);
    return {...report,label:'Precomputed example | '+report.label};
  } catch {
    return null;
  }
}
const bundled=bundledReport(quantlibExample);

function ScenarioGrid({report:r}:{report:Report}) {
  const [leg,selectLeg]=useState('call');
  const [cell,selectCell]=useState(() => startingCell(r));
  const [display,setDisplay]=useState<'pnl'|'mark'>('pnl');
  const entry=r.base[leg];
  const current=r.cells[cell], position=current.positions[leg];
  const max=Math.max(0.01,...r.cells.map(x=>Math.abs(x.positions[leg].pnl)));
  return <div className="os-results">
    <div className="os-caption"><strong>{r.label}</strong> &middot; {r.engine}</div>
    <div>{r.dates}</div><p>{r.description}</p>
    <StrategyComparison report={r} cell={cell} leg={leg} selectCell={selectCell} selectLeg={selectLeg}/>
    <h3>Explore the full grid</h3>
    <div className="os-controls">
      <button type="button" onClick={()=>saveDesk(...optionsTable(r,names))}>Export grid to workspace</button>
      <label>Position <select value={leg} onChange={e=>selectLeg(e.target.value)}>
        {Object.keys(r.base).map(k=><option key={k} value={k}>{names[k]}</option>)}
      </select></label>
      <label>Cell value <select value={display} onChange={e=>setDisplay(e.target.value==='mark'?'mark':'pnl')}>
        <option value="pnl">Gross change</option><option value="mark">Exit value</option>
      </select></label>
      <span>Entry value <b>{money(entry.mark)}</b></span>
    </div>
    <div className="os-heat" tabIndex={0} role="region" aria-label="Scrollable option scenarios">
      <table><caption>Choose a cell to update the comparison above. Columns show stock price and rows show IV. Green means a gain and red means a loss, even when displaying exit values.</caption>
        <thead><tr><th scope="col">IV / spot</th>{r.spots.map((v,i)=><th key={i} scope="col">${readable(v)}</th>)}</tr></thead>
        <tbody>{r.vols.map((v,i)=><tr key={i}><th scope="row">{readable(v)}%</th>
          {r.spots.map((s,j)=>{
            const idx=i*r.spots.length+j;
            const p=r.cells[idx].positions[leg];
            const rgb=p.pnl>0?'29,148,112':p.pnl<0?'190,75,62':'100,110,115';
            return <td key={j}><button type="button" aria-pressed={cell===idx}
              aria-label={'Spot $'+readable(s)+', IV '+readable(v)+'%, '+(display==='mark'?'exit value ':'gross change ')+money(p[display])}
              onClick={()=>selectCell(idx)} style={{backgroundColor:'rgba('+rgb+','+(0.14+0.44*Math.abs(p.pnl)/max)+')'}}>
              {money(p[display])}</button></td>;
          })}</tr>)}</tbody>
      </table>
    </div>
    <div aria-live="polite" className="os-mark">
      <span>Spot ${readable(current.spot)} &middot; IV {readable(current.vol)}%</span>
      <span>Exit <b>{money(position.mark)}</b></span><span>Gross change <b>{money(position.pnl)}</b></span>
    </div>
    {entry.greeks&&position.greeks ? <>
      <div className="os-greeks">{greekNames.map(k=><div key={k}>
        <strong>{k}</strong><span>{readable(entry.greeks![k])} &rarr; {readable(position.greeks![k])}</span>
        <small>{units[k]}</small></div>)}</div>
      <p>Greeks show entry &rarr; exit for the whole position. Theta is a local estimate. Actual scenario changes use a fresh model price.</p>
      {r.hash&&<details><summary>Input file fingerprint</summary><code>{r.hash}</code></details>}
    </>:<p>The original study contains rounded changes. Exit values add those changes to rounded entry debits. Greeks are unavailable.</p>}
  </div>;
}

export default function OptionScenarios() {
  const sequence=useRef(0);
  const [data,setData]=useState({key:0,report:bundled??workedExample});
  const [error,showError]=useState('');
  function choose(report:Report) {
    setData({key:++sequence.current,report});
    showError('');
  }
  async function load(file:File){
    const key=++sequence.current;
    showError('');
    try {
      if(file.size>1500000) throw new Error('Use a scenario report smaller than 1.5 MB.');
      const report=parseReport(JSON.parse(await file.text()));
      if(key===sequence.current) setData({key,report:{...report,label:'Imported report | '+report.label}});
    } catch(e) {
      if(key===sequence.current) showError(e instanceof SyntaxError?'The selected file is not JSON.':e instanceof Error?e.message:'Could not read report.');
    }
  }
  return <section className="os-lab" aria-label="Option scenarios">
    <div className="os-kicker">OPTION SCENARIOS &middot; HYPOTHETICAL USD</div>
    <h2>What changes an option’s value?</h2>
    <p>See how a rising stock can still leave a call buyer with a loss. These hypothetical prices carry no probabilities.</p>
    <div className="os-actions"><Link to="/experiments/catalyst">Compare cash, shares and a covered call</Link>
      <span>Separate $10,000 example with a one-day exit</span></div>
    <details className="os-tools"><summary>Change example or load your own report</summary>
    <p>{bundled?'The QuantLib example was priced offline. The browser formula uses the same hypothetical inputs.':
        'Explore the browser example or import a locally priced QuantLib report.'}</p>
    {quantlibExample!==null&&!bundled&&<p role="status">The bundled QuantLib report could not be read.</p>}
    <div className="os-actions">
      {bundled&&<button type="button" aria-pressed={data.report===bundled} onClick={()=>choose(bundled)}>Show QuantLib example</button>}
      <button type="button" aria-pressed={data.report===workedExample} onClick={()=>choose(workedExample)}>Show browser example</button>
      <a href={inputURL} download="option-input.json">Download example input</a>
      <label>Load QuantLib report  <input type="file" accept=".json,application/json" onChange={e=>{
        const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f) void load(f);
      }}/></label>
    </div>
    <details><summary>Generate a QuantLib report locally</summary>
      <p>Save the example to Downloads. From the Sigil root in PowerShell, use the Python environment with QuantLib 1.44 described in research/quantlib_lab/README.md.</p>
      <pre>./research/workspace/sigil-tools.cmd price "$HOME/Downloads/option-input.json" "$HOME/Downloads/option-report.json"</pre>
      <p>Load option-report.json above. The original output from research/offline/option_scenarios.py also works. The file stays in the current tab.</p>
    </details>
    {error&&<p role="alert">{error}</p>}
    </details>
    <ScenarioGrid key={data.key} report={data.report}/>
    <p className="os-foot">European exercise, constant volatility per scenario and continuous yields. No quotes, execution costs, financing or early exercise. Positions use unequal starting capital. The grid assigns no probabilities.</p>
  </section>;
}
