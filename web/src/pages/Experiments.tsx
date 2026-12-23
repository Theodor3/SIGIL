import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import "./Experiments.css";
import ResearchUpdates from "../components/ResearchUpdates";
import CompanyStudies from "../components/CompanyStudies";
import ResearchCheckpoint from "../components/ResearchCheckpoint";
import EvidenceExplorer from "../components/EvidenceExplorer";
import { StudyLinks, RelatedTools } from "../components/StudyLinks";
import StudyCatalog from "../components/StudyCatalog";
import CornPlantingChart from "../components/CornPlantingChart";

// Reviewed citation exceptions only; do not normalize variants into permission.
const exactSourceUrls = [
  "https://esmis.nal.usda.gov/sites/default/release-files/796099/wasde1026.pdf",
  "https://esmis.nal.usda.gov/sites/default/release-files/796142/wasde1126.pdf",
  "https://www.kibot.com/free-historical-intraday-data.html",
  "https://agtransport.usda.gov/resource/deqi-uken.json",
  "https://www.ams.usda.gov/services/transportation-analysis/gtr/archive-2025",
  "https://content.govdelivery.com/accounts/USDHSCG/bulletins/3f132bb",
  "https://content.govdelivery.com/accounts/USDHSCG/bulletins/3f57772",
  "https://www.navcen.uscg.gov/broadcast-notice-to-mariners-message?guid=66239383",
  "https://www.iso-ne.com/markets-operations/system-forecast-status/seven-day-capacity-forecast-list",
  "https://www.iso-ne.com/static-assets/documents/100029/we_2025_11_09_weekly_final.pdf",
  "https://www.nrc.gov/documents-reports/document-collections/events-reports-associated-with/power-reactor-status-reports/2025/20251103ps",
  "https://www.nrc.gov/documents-reports/document-collections/events-reports-associated-with/power-reactor-status-reports/2025/20251104ps",
];

const sourceHosts = ["www.stb.gov", "stb.gov", "www.csx.com", "csx.com", "www.cpc.ncep.noaa.gov", "www.ers.usda.gov", "noaa-gfs-bdp-pds.s3.amazonaws.com", "www.ncei.noaa.gov", "www.eia.gov", "www.bls.gov", "calmainefoods.gcs-web.com", "data.cms.gov", "opendata.usac.org", "croplandcros.scinet.usda.gov", "www.nass.usda.gov", "api.weather.gov", "api.fda.gov", "api.usaspending.gov", "www.fda.gov", "open.fda.gov", "www.ncbi.nlm.nih.gov", "www.usaspending.gov", "www.sec.gov", "investor.starbucks.com", "docs.advanresearch.com"];
function safeSource(value: string) { try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password && (sourceHosts.includes(u.hostname) || exactSourceUrls.includes(value)); } catch { return false; } }

function validRegistryDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
function validRegistryInstant(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && validRegistryDate(value.slice(0,10)) && +value.slice(11,13) < 24 && +value.slice(14,16) < 60 && +value.slice(17,19) < 60 && Number.isFinite(Date.parse(value));
}

type Finding = { id: string; status: string; summary: string };
type Source = { title: string; url: string; sha256?: string };
type Experiment = {
  status: string;
  id: string; title: string; ticker: string; stage: string; hypothesis: string;
  hypothesisVersion: string; createdAt: string; decisionAt?: string; targetAt?: string; nextAction: string; sourceSamples: number;
  originalPublicationTimesVerified: boolean; predictiveResultsAvailable: boolean;
  findings: Finding[]; publicSources: Source[];
};
type Snapshot = { schemaVersion: number; publicationMode: string; reviewedOn: string; contentSha256: string; experiments: Experiment[] };
function validSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const data = value as Snapshot;
  return data.schemaVersion === 1 && data.publicationMode === "reviewed_snapshot"
    && typeof data.reviewedOn === "string" && validRegistryDate(data.reviewedOn)
    && typeof data.contentSha256 === "string" && /^[a-f0-9]{64}$/.test(data.contentSha256)
    && Array.isArray(data.experiments) && new Set(data.experiments.map(item => item?.id)).size === data.experiments.length && data.experiments.every(item =>
      item && [item.id, item.title, item.ticker, item.stage, item.hypothesis, item.hypothesisVersion, item.createdAt, item.nextAction].every(v => typeof v === "string")
      && (validRegistryDate(item.createdAt) || validRegistryInstant(item.createdAt))
      && (item.decisionAt === undefined || validRegistryInstant(item.decisionAt))
      && (item.targetAt === undefined || validRegistryInstant(item.targetAt))
      && (!item.decisionAt || !item.targetAt || Date.parse(item.targetAt) > Date.parse(item.decisionAt))
      && typeof item.status === "string"
      && Number.isSafeInteger(item.sourceSamples) && item.sourceSamples >= 0
      && typeof item.originalPublicationTimesVerified === "boolean" && typeof item.predictiveResultsAvailable === "boolean"
      && Array.isArray(item.findings) && item.findings.every(f => f && [f.id, f.status, f.summary].every(v => typeof v === "string"))
      && Array.isArray(item.publicSources) && item.publicSources.every(s => s && typeof s.title === "string"
        && typeof s.url === "string" && safeSource(s.url)
        && (s.sha256 === undefined || /^[a-f0-9]{64}$/.test(s.sha256))));
}
export default function Experiments({ publication }: { publication?: unknown }) {
  const { experimentId } = useParams();
  const { search } = useLocation();
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    const timeout = setTimeout(() => controller.abort(), 10000);
    setError(false); setLoading(true);
    const request = publication === undefined
      ? fetch("/research/experiments.json", { signal: controller.signal, cache: "no-store" })
      : Promise.resolve(new Response(JSON.stringify(publication)));
    request
      .then(async response => {
        if (!response.ok) throw new Error("Unavailable");
        const raw = await response.text();
        if (raw.length > 1_000_000) throw new Error("Oversized publication");
        const result: unknown = JSON.parse(raw);
        if (!validSnapshot(result)) throw new Error("Invalid publication");
        // Match the publisher's JSON-array fingerprint before trusting its identity.
        // This detects inconsistent publications, not source authenticity.
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(result.experiments)));
        const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        if (actual !== result.contentSha256) throw new Error("Publication fingerprint mismatch");
        if (current) setData(result);
      }).catch(() => { if (current) setError(true); })
      .finally(() => { clearTimeout(timeout); if (current) setLoading(false); });
    return () => { current = false; controller.abort(); clearTimeout(timeout); };
  }, [attempt, publication]);
  const selected = data?.experiments.find(item => item.id === experimentId);
  return <div className="experiment-research">
    <header className="research-heading">
      <p className="research-kicker">SIGIL FIELDNOTES / EXPERIMENTS</p>
      <h1>{selected ? selected.title : "Studies"}</h1>
      <p>{selected ? "A research dossier. Recorded results, limitations and next steps." : "Explore forecasts, check their results against a baseline and inspect the data behind each decision."}</p>
    </header>
    {!experimentId && <StudyLinks search={search} />}
    {!experimentId && data && <EvidenceExplorer studies={data.experiments} />}
    {!experimentId && <section className="recent-replay" aria-label="Historical replays">
      <Link to="/experiments/replay/corn"><span>01 / USDA</span><strong>Corn planting</strong>Forecast vs. actual and the ETF reaction →</Link>
      <Link to="/experiments/replay/cross"><span>02 / FX + commodity</span><strong>Dollar and CORN</strong>Compare four trading rules after costs →</Link>
      <Link to="/experiments/replay/fed"><span>03 / Policy</span><strong>Fed decisions</strong>Check FX and SPY over 32 meetings →</Link>
      <Link to="/experiments/replay/odds"><span>04 / Kalshi</span><strong>Rate thresholds</strong>Inspect both sides of the market →</Link>
      <Link to="/experiments/replay/sterling"><span>05 / Bank of England</span><strong>Sterling surprises</strong>Test sensitivity to March 2020 →</Link>
      <Link to="/experiments/replay/transit"><span>06 / MTA + NOAA</span><strong>NYC subway</strong>Compare wet days with other days →</Link>
      <Link to="/experiments/replay/volume"><span>07 / Equities</span><strong>Momentum and volume</strong>How much did the rebalance date matter? →</Link>
    </section>}
    {error && <section className="research-panel" role="alert"><h2>Studies could not be refreshed</h2><p>{data ? "The previously loaded publication is still shown. It may be out of date." : "The published study registry could not be loaded. This does not mean studies were deleted. Archived context and standalone reports remain available below."}</p><button className="research-button" onClick={() => setAttempt(n => n + 1)}>Try again</button></section>}
    {loading && <p role="status">{data ? "Refreshing the published studies..." : "Loading the published studies..."}</p>}
    {!experimentId && data && <StudyCatalog studies={data.experiments} reviewedOn={data.reviewedOn} refresh={() => setAttempt(n => n + 1)} refreshing={loading} />}
    {!experimentId && <details className="research-panel study-context"><summary>Archived highlights and curated updates</summary><p>Supplementary reading, not a list of the latest studies. These sections are maintained separately from the registry.</p><ResearchCheckpoint />{data && <ResearchUpdates registry={data} />}<CompanyStudies /></details>}
    {!experimentId && <section className="research-section" aria-label="Strategy experiments">
      <div className="research-section-title"><h2>Research tools and standalone reports</h2><span>Research only · No live trading</span></div>
      <div className="research-findings">
        <article className="research-panel"><p className="research-kicker">FROZEN BUSINESS FORECAST / OUTCOME PENDING</p><h2>Can Boeing's sales growth last?</h2><p>For January–March 2027, compare last year’s sales level ($22.217 billion) with continued recent growth ($23.093 billion). Frozen November 4 before the quarter begins. This tests a business forecast, not stock returns.</p><a className="research-button" href="/research/company-growth/index.html">Open the frozen forecast</a></article>
        <article className="research-panel"><p className="research-kicker">REAL SOURCE / RESEARCH PREVIEW</p><h2>Inside the freight network</h2><p>Click through terminal dwell observations, inspect workbook cells and see where publication timing or trend evidence is missing.</p><Link className="research-button" to="/experiments/freight-evidence">Explore freight evidence →</Link></article>
        <article className="research-panel"><p className="research-kicker">PRIMARY SOURCES / EVIDENCE INTAKE</p><h2>When company guidance changes</h2><p>Inspect a fixed sample of 30 disclosure slots before looking at returns. Compare source receipts, missing evidence, and the checks required before testing a possible delayed reaction.</p><Link className="research-button" to="/experiments/guidance-audit">Open evidence ledger ↗</Link></article>
        <article className="research-panel"><p className="research-kicker">REAL DATA / DIVERSIFIED TEST</p><h2>Four assets, one monthly decision</h2><p>Test equal sleeves of US stocks, international stocks, Treasuries and gold, with a Treasury-bill ETF as the defensive allocation. Compare with fixed diversification at two cost assumptions.</p><Link className="research-button" to="/experiments/diversified-strategy">Explore diversified results ↗</Link></article>
        <article className="research-panel"><p className="research-kicker">REAL DATA / HISTORICAL TEST</p><h2>SPY trend versus simpler portfolios</h2><p>Compare a fixed trend rule, buy-and-hold and an initial 70/30 stock/cash mix. The trend rule reduced drawdowns but lagged both alternatives in annualized return.</p><Link className="research-button" to="/experiments/market-strategy">Explore results ↗</Link></article>
        <article className="research-panel"><p className="research-kicker">SYNTHETIC DEMO / IMPORT WORKBENCH</p><h2>Freight strategy workbench</h2><p>Define a CSX/cash rule, account for costs, and save reproducible runs. The supplied sample is invented; imported source timing still needs verification.</p><Link className="research-button" to="/experiments/freight-strategy">Open workbench ↗</Link></article>
        <article className="research-panel"><p className="research-kicker">SCENARIOS / HYPOTHESES</p><h2>Market Ripple Lab</h2><p>Explore assumed freight effects and record hypotheses before observing outcomes. Scenario sensitivities are illustrative, not forecasts.</p><Link className="research-button" to="/experiments/ripple-lab">Explore scenarios ↗</Link></article>
        <article className="research-panel"><p className="research-kicker">DIVERSIFIED PROPOSAL / REJECTED IN REVIEW</p><h2>A proposal that needs better rules</h2><p>The local swarm's multi-asset design omitted allocation rules, realistic cash returns and consistent benchmark fees. It was not implemented or tested. The finding is retained without a performance claim.</p></article>
      </div>
    </section>}
    {data && <>
        <div className="research-publication"><span>Reviewed snapshot · {data.reviewedOn}</span><span>Published with the app · Not a live swarm feed</span></div>
        {experimentId && !selected ? <section className="research-panel"><h2>Experiment not found</h2><Link to={`/experiments${search}`}>Back to all experiments →</Link></section>
          : selected ? <>
            <Link className="research-back" to={`/experiments${search}`}>← All experiments</Link>
            <RelatedTools id={selected.id} />
            <div className="research-dossier">
              <section className="research-panel research-thesis">
                <p className="research-kicker">{selected.ticker} / {selected.stage.replace(/_/g, " ")} / {selected.id}</p>
                <p className="research-caption">Status: {selected.status.replace(/_/g, " ")}</p><h2>The question</h2><p className="research-large">{selected.hypothesis}</p>
                <div className="research-tags"><span>{selected.predictiveResultsAvailable ? "Results recorded · review required" : "Predictive value untested"}</span><span>{selected.originalPublicationTimesVerified ? "Publication timing verified" : "Publication timing unresolved"}</span></div>
                <p className="research-caption">Hypothesis {selected.hypothesisVersion} · Registry record: {selected.createdAt} {selected.createdAt.length === 10 ? "(date only; time unknown)" : "(explicit timezone)"}</p>
                {selected.decisionAt && <p className="research-caption">Decision / freeze time: {selected.decisionAt} (explicit timezone; separate from registry date)</p>}
                {selected.targetAt && <p className="research-caption">Target event time: {selected.targetAt}</p>}
              </section>
              <aside className="research-panel research-plan"><p className="research-kicker">NEXT USEFUL STEP</p><h2>Earn the next experiment.</h2><p>{selected.nextAction}</p><hr/><h3>Trading evidence</h3><p>No paper-trial or live trading performance is established by these research summaries.</p></aside>
            </div>
            {selected.id === "CROP-SPATIAL-ALIGNMENT-001" && <CornPlantingChart />}
            <section className="research-section"><div className="research-section-title"><h2>Evidence & open questions</h2><span>{selected.findings.length} recorded findings · {selected.sourceSamples} study samples</span></div>
              <div className="research-findings">{selected.findings.map(f => <article className="research-panel" key={f.id}><p className="research-kicker">{f.id} / {f.status.replace(/_/g, " ")}</p><p>{f.summary}</p></article>)}</div>
              <p className="research-caption">Scope and timing limitations are recorded with each result. Statistical prediction, physical effects and trading returns are different outcomes.</p>
            </section>
            <section className="research-panel"><h2>Inspect the source material</h2><p>Primary documents used in the saved audit. A source link is not proof of original publication timing.</p>
              {selected.publicSources.length === 0 ? <p>No public source references published yet.</p> : <ul className="research-sources">{selected.publicSources.map((source, i) => <li key={`${source.url}-${i}`}><a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a>{source.sha256 && <details><summary>Audit fingerprint</summary><code>{source.sha256}</code></details>}</li>)}</ul>}
            </section>
          </> : <>
          </>}
        <footer className="research-footer">Research can end in a useful dataset, a rejected idea or a better question. Agreement between agents is not validation.<details><summary>Publication identity</summary><code>{data.contentSha256}</code></details></footer>
      </>}
  </div>;
}
