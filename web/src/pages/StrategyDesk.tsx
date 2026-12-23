import { Link, NavLink, useSearchParams } from 'react-router-dom';
import FrozenForecasts from '../components/FrozenForecasts';
import RankingStudy from '../components/RankingStudy';
import OpeningArchive from '../components/OpeningArchive';
import Concentration from '../components/Concentration';
import SectorRisk from '../components/SectorRisk';
import OpeningStudy from '../components/OpeningStudy';
import { studyTools, type StudyTool } from '../components/StudyLinks';

export default function StrategyDesk({ tool, offline = false }: { tool: StudyTool; offline?: boolean }) {
  const [params] = useSearchParams();
  const ticker = (params.get("ticker") ?? "").toUpperCase().trim().slice(0, 15);
  const forecasts = <FrozenForecasts key={ticker} offline={offline} initialTicker={ticker}/>;
  return <section className="sl-desk">
    <nav aria-label="Study navigation" className="sl-sections">
      <Link to="/experiments">← All studies</Link>
      {Object.entries(studyTools).map(([key,item])=><NavLink key={key} to={'/experiments/'+key}>{item.title}</NavLink>)}
    </nav>
    {tool === 'rankings' && <>{ticker && forecasts}<RankingStudy offline={offline}/>{!ticker && forecasts}</>}
    {tool === 'opening' && <><h1 className="sl-title">First five minutes</h1><OpeningArchive/><OpeningStudy/></>}
    {tool === 'concentration' && <Concentration/>}
    {tool === 'sector-risk' && <SectorRisk/>}
    <nav className="sl-related" aria-label="Prior studies"><span>Related studies with different rules</span>
      {studyTools[tool].records.map(id=><Link key={id} to={'/experiments/'+id}>{id} ↗</Link>)}
    </nav>
  </section>;
}
