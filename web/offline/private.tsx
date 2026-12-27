import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { archive, snapshot, companyFile } from 'private:archive';
import { checkTape } from '../src/lib/equityTape';
import { setStudyTape, useSharedTape } from '../src/hooks/useSharedTape';
import { studyTools, type StudyTool } from '../src/components/StudyLinks';
import EquityTape from '../src/components/EquityTape';
import { EtfHistory } from '../src/components/EtfHistory';
import Experiments from '../src/pages/Experiments';
import CottonForecast from '../src/components/CottonForecast';
import StrategyDesk from '../src/pages/StrategyDesk';
import Replay from '../src/pages/Replay';
import GasMap from '../src/components/GasMap';
import credits from '../public/research/corn-planting/licenses.txt';
import Catalyst from '../src/components/Catalyst';
import DiversifiedStrategy from '../src/pages/DiversifiedStrategy';
import { Workspace, etfSnapshot } from '../src/components/Relationships';
import FreightEvidence from '../src/pages/FreightEvidence';
import GuidanceAudit from '../src/pages/GuidanceAudit';
import MarketStrategy from '../src/pages/MarketStrategy';
import StrategyLab from '../src/pages/StrategyLab';
import RippleLab from '../src/pages/RippleLab';
import '../src/pages/StockIdeas.css';
import '../src/components/MarketMap.css';
import './private.css';

const saved = checkTape(snapshot);
const relationshipArchive = etfSnapshot(archive['/research/diversified-history.json']);
setStudyTape(saved);

function Prices() {
  const [tape, setTape] = useSharedTape();
  return <div className="stock-home">
    {tape !== saved && <button className="sw-restore" onClick={()=>setTape(saved)}>Restore archived prices from {saved.asOf}</button>}
    <EquityTape />
  </div>;
}

function PrivateWorkspace() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0,0); },[pathname]);
  return <>
    <header className="sw-top">
      <Link className="sw-name" to="/">SIGIL <span>Private workspace</span></Link>
      <nav aria-label="Research workspace">
        <NavLink end to="/">Market</NavLink>
        <NavLink to="/etfs">ETFs</NavLink>
        <NavLink end to="/experiments">Studies <b>{archive['/research/experiments.json'].experiments.length}</b></NavLink>
        <NavLink to="/experiments/rankings">Saved rankings</NavLink>
        <NavLink to="/experiments/opening">First five minutes</NavLink>
      </nav>
      <span className="sw-status">Offline</span>
    </header>
    <main className="sw-main">
      <Routes>
        <Route path="/" element={<Prices/>}/>
        <Route path="/etfs" element={<div className="stock-home"><EtfHistory/></div>}/>
        <Route path="/experiments/:experimentId?" element={<Experiments publication={archive['/research/experiments.json']}/>}/>
        <Route path="/experiments/replay/:track" element={<Replay/>}/>
        <Route path="/experiments/natural-gas" element={<GasMap credits={credits}/>}/>
        <Route path="/experiments/catalyst" element={<Catalyst/>}/>
        <Route path="/experiments/cotton-forecast" element={<div className="experiment-research">
          <Link className="research-back" to="/experiments">← All studies</Link>
          <h1>Cotton forecast revisions</h1>
          <CottonForecast/>
        </div>}/>
        {(Object.keys(studyTools) as StudyTool[]).map(tool=>
          <Route key={tool} path={'/experiments/'+tool} element={<StrategyDesk tool={tool} offline/>}/>)}
        <Route path="/experiments/diversified-strategy" element={<DiversifiedStrategy/>} />
        <Route path="/experiments/relationships" element={<Workspace datasets={[relationshipArchive]}/>} />
        <Route path="/experiments/freight-evidence" element={<FreightEvidence/>} />
        <Route path="/experiments/guidance-audit" element={<GuidanceAudit/>} />
        <Route path="/experiments/market-strategy" element={<MarketStrategy/>} />
        <Route path="/experiments/freight-strategy" element={<StrategyLab/>} />
        <Route path="/experiments/ripple-lab" element={<RippleLab/>} />
        <Route path="/experiments/company-growth" element={<><Link className="sw-return" to="/experiments">← All studies</Link>
          <iframe title="Frozen business forecast" className="sw-report" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={companyFile} /></>} />
        <Route path="*" element={<Link className="sw-return" to="/experiments">Unknown study · Return to all studies</Link>} />
      </Routes>
    </main>
    <footer className="sw-foot">Local research copy · No account connection or order submission. Source links open external sites.</footer>
  </>;
}

createRoot(document.getElementById('root')!).render(<HashRouter><PrivateWorkspace/></HashRouter>);
