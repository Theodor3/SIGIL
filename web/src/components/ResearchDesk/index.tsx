import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import OptionScenarios from '../OptionScenarios';
import Holdings from './Holdings.tsx';
import { saveDesk } from '../../lib/deskExport';
import { historyTable } from '../../lib/deskTables';
import panel from '../../data/factorPanel.json';
import './desk.css';

const sections={filings:'Fund holdings',options:'Options scenarios',workspace:'Research workspace'};
type Desk=keyof typeof sections;
function exportPanel() {
  saveDesk(...historyTable(panel));
}
function Workspace() {
  return <section className="rd-pane">
    <small>DUCKDB / OSAP {panel.release}</small>
    <h2>Take a study into your workspace</h2>
    <p>Export a local JSON table. Use Perspective to explore it or give FINOS Workspace a set of tables for your agents. Sigil sends nothing when you export.</p>
    <div className="rd-snapshots">
      <article><small>MONTHLY HISTORY</small>
        <h3>{panel.factors.length} factors × {panel.dates.length} months</h3>
        <p>{panel.dates[0].slice(0,7)} through {panel.dates[panel.dates.length-1].slice(0,7)}. Monthly long-short returns in percent. Missing values stay blank.</p>
        <button onClick={exportPanel}>Export factor history</button>
      </article>
      <article><small>STUDY TABLES</small><h3>Export the current selection</h3>
        <p>Open a study, then choose its workspace export.</p>
        <nav className="rd-tools">
          <Link to="/experiments/diversified-strategy?focus=factor-lens">Factor matches</Link>
          <Link to="/experiments?desk=filings">Holdings</Link>
          <Link to="/experiments?desk=options">Scenarios</Link>
          <Link to="/experiments/CROP-SPATIAL-ALIGNMENT-001?focus=planting-map">Site totals</Link>
        </nav>
      </article>
    </div>
    <details><summary>Export from an agent</summary>
      <p>With Node 26, run from the Sigil checkout. Use a new output filename. Replace --ivv with --history or the path to a local report to export another table.</p>
      <pre>node web/scripts/export-workspace.mjs --ivv "$HOME/Downloads/ivv.desk.json"</pre>
    </details>
    <details open><summary>Perspective · interactive tables and charts</summary>
      <p>On the Sigil workstation, open <strong>Start-Perspective.cmd</strong> in research/workspace. Then choose a table below or load your own .desk.json export.</p>
      <nav className="rd-tools" aria-label="Open a local Perspective table">
        {[['ivv','IVV holdings'],['options','QuantLib scenarios'],['ranked','Factor matches'],['history','Monthly returns']].map(([key,label])=>
          <a key={key} href={'http://127.0.0.1:5178/?table='+key} target="_blank" rel="noreferrer">{label} ↗</a>)}
      </nav>
    </details>
    <details><summary>FINOS Workspace · dashboards and agent data</summary>
      <p>Start the connector with the files you want to share locally. Add http://127.0.0.1:5050 as a data backend in a local FINOS installation that can reach this address.</p>
      <pre>python research/workspace/finos.py "$HOME/Downloads/sigil-factors.desk.json"</pre>
      <p>Setup and data handling are in research/workspace/README.md. Only add files you want that workspace to access.</p>
    </details>
    <p>Monthly portfolios by Andrew Y. Chen and Tom Zimmermann, <a href="https://huggingface.co/datasets/OpenSourceAP/CrossSection" target="_blank" rel="noreferrer">Open Source Cross-Sectional Asset Pricing</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Filtered and rounded in Sigil.</p>
  </section>;
}

export default function ResearchDesk({desk}:{desk:Desk}) {
  const box=useRef<HTMLElement>(null);
  useEffect(()=>{
    box.current?.focus({preventScroll:true});
    box.current?.scrollIntoView({block:'start'});
  },[desk]);
  return <section className="rd" ref={box} tabIndex={-1} aria-label={sections[desk]}>
    <nav className="sl-sections" aria-label="Research tools">
      <Link to="/experiments">← All studies</Link>
      {(Object.keys(sections) as Desk[]).map(k=><Link key={k} to={'/experiments?desk='+k}
        aria-current={k===desk?'page':undefined}>{sections[k]}</Link>)}
    </nav>
    {desk==='filings'?<Holdings/>:desk==='options'?<OptionScenarios/>:<Workspace/>}
  </section>;
}
