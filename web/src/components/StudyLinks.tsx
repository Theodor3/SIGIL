import { Link } from "react-router-dom";
import { lazy, Suspense } from "react";
import "./StudyLinks.css";

const ResearchDesk = lazy(() => import("./ResearchDesk"));

export const studyTools = {
  rankings: { title: "Saved rankings", text: "Compare each pick with eligible stocks in its sector.", tag: "01 / Model",
    records: ["PROFITABLE-GROWTH-Q2-001", "PROFITABLE-GROWTH-BUSINESS-001"] },
  opening: { title: "First five minutes", text: "Replay the IBM pilot or test a minute-by-minute file.", tag: "02 / Intraday",
    records: ["SPY-2022-INTRADAY-001","IBM-KIBOT-30M-DEV-001"] },
  "sector-risk": { title: "Sector momentum", text: "Test sector selection and risk weights side by side.", tag: "03 / New study",
    records: ["PROFITABLE-GROWTH-Q2-001","SPY-TREND-QC-001"] },
  concentration: { title: "Top five stress test", text: "Remove Microsoft and Nvidia across 20 start dates.", tag: "04 / Portfolio",
    records: ["SPY-TREND-QC-001","SPY-FOMC-OVERNIGHT-001","DIVERSIFIED-WORKBENCH-001"] }
};
export type StudyTool = keyof typeof studyTools;
export function StudyLinks({search = ""}: {search?: string}) {
  const desk = new URLSearchParams(search).get("desk");
  if (desk === "filings" || desk === "options" || desk === "workspace") {
    return <Suspense fallback={<p role="status">Opening research tools…</p>}>
      <ResearchDesk desk={desk} />
    </Suspense>;
  }
  return <nav className="sl-launch" aria-label="Strategy tests">
    {Object.entries(studyTools).map(([id,tool])=><Link key={id} to={"/experiments/"+id}>
      <span>{tool.tag} <b aria-hidden="true">↗</b></span>
      <strong>{tool.title}</strong>{tool.text}
    </Link>)}
    <Link className="sl-feature" to="/experiments/diversified-strategy?focus=factor-lens">
      <span>05 / DuckDB <b aria-hidden="true">↗</b></span>
      <strong>Factor comparison</strong>See what moves with Sigil’s ETF strategy across 212 published factors.
    </Link>
    <Link className="sl-feature" to="/experiments/CROP-SPATIAL-ALIGNMENT-001?focus=planting-map">
      <span>06 / Agriculture <b aria-hidden="true">↗</b></span>
      <strong>Corn planting map</strong>Compare 18 states with their five-year average for May 12, 2024.
    </Link>
    <Link className="sl-feature" to="/experiments/cotton-forecast">
      <span>07 / Agriculture <b aria-hidden="true">↗</b></span>
      <strong>Cotton forecast revisions</strong>See how USDA changed its production and export forecasts for eight countries from November to December 2026.
    </Link>
    <Link className="sl-feature" to="/experiments?desk=filings">
      <span>08 / EdgarTools + OpenBB <b aria-hidden="true">↗</b></span>
      <strong>Fund holdings</strong>Compare two SEC reports and see which positions changed weight.
    </Link>
    <Link className="sl-feature" to="/experiments?desk=options">
      <span>09 / QuantLib <b aria-hidden="true">↗</b></span>
      <strong>Options scenarios</strong>Explore how price, time and volatility affect each position.
    </Link>
    <Link className="sl-feature" to="/experiments?desk=workspace">
      <span>10 / Perspective + FINOS <b aria-hidden="true">↗</b></span>
      <strong>Research workspace</strong>Export study tables for local pivot charts and agent dashboards.
    </Link>
  </nav>;
}
const links: [string, string, string[]][] = [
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
