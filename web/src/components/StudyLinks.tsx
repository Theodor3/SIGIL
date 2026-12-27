import { Link } from "react-router-dom";
import { lazy, Suspense } from "react";
import "./StudyLinks.css";

const ResearchDesk = lazy(() => import("./ResearchDesk"));

import { destinations, studyTools } from "../lib/studyDirectory";
export { studyTools };
export type StudyTool = keyof typeof studyTools;
export function StudyLinks({search = ""}: {search?: string}) {
  const desk = new URLSearchParams(search).get("desk");
  if (desk === "filings" || desk === "options" || desk === "workspace") {
    return <Suspense fallback={<p role="status">Opening research tools…</p>}>
      <ResearchDesk desk={desk} />
    </Suspense>;
  }
  return <nav className="sl-launch" aria-label="Strategy tests">
    {destinations.map(item=>item.external
      ? <a href={item.url} key={item.key}>{item.title}</a>
      : <Link key={item.key} to={item.url}><span>{item.kind}</span><strong>{item.title}</strong>{item.text}</Link>)}
  </nav>;
}
const links: [string, string, string[]][] = [
  ["/experiments/relationships","Open the lead-lag scanner",["MARKET-LEAD-LAG-001"]],
  ...Object.entries(studyTools).map(([id,tool]):[string,string,string[]] => ["/experiments/"+id,tool.title,tool.records]),
  ["/experiments/replay/corn","USDA planting replay",["CPC-CASH-MONTHLY-001","CORN-JULY-YIELD-PILOT-001","CROP-SPATIAL-ALIGNMENT-001","CORN-EXPORT-WASDE-2026-001"]],
  ["/experiments/replay/transit","Subway and weather replay",["TRANSIT-BLEND","TRANSIT-WEEKPART-001","LOCATION-DEMAND-LSTM-001"]],
  ["/experiments/replay/sterling","Sterling replay",["PPP-USDGBP-001"]],
  ["/experiments/replay/fed","Federal Reserve replay",["SPY-FOMC-OVERNIGHT-001"]],
  ["/experiments/guidance-audit","Guidance audit",["GUIDANCE-INTAKE-001"]],
  ["/experiments/freight-evidence","Freight evidence",["EXP-CSX-001"]],
  ["/experiments/diversified-strategy","Diversified strategy",["DIVERSIFIED-WORKBENCH-001"]],
  ["/experiments/replay/volume","Momentum and volume",["PROFITABLE-GROWTH-Q2-001","SPY-TREND-QC-001"]]
];
export function RelatedTools({ id }: { id: string }) {
  const tools = links.filter(([, ,ids])=>ids.includes(id));
  return tools.length ? <nav className="sl-related" aria-label="Related tools">
    <span>Related tests with separate samples</span>
    {tools.map(([url,title])=><Link key={url} to={url}>{title} →</Link>)}
  </nav> : null;
}
