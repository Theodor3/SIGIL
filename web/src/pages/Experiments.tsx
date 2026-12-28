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
import RelationshipStudy from "../components/Relationships/Study";
import { FollowUp, series } from "../components/Spillovers";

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
  const desk = new URLSearchParams(search).get("desk");
  if (!experimentId && desk && ["filings","options","workspace","cases","proposal"].includes(desk)) {
    return <div className="experiment-research">
      {desk==="cases" || desk==="proposal" ? <>
        <Link className="research-back" to="/experiments">← All studies</Link>
        {desk==="cases" ? <CompanyStudies /> : <article className="research-panel">
          <p className="research-kicker">Rejected in review</p><h1>Diversified proposal review</h1>
          <p>The proposed portfolio lacked allocation rules, realistic cash returns and consistent benchmark fees. It was never tested.</p>
          <Link className="research-button" to="/experiments/diversified-strategy">Compare the tested ETF strategy</Link>
        </article>}
      </> : <StudyLinks search={search} />}
    </div>;
  }
  return <div className="experiment-research">
    <header className="research-heading">
      <p className="research-kicker">Sigil / Research</p>
      <h1>{selected ? selected.title : "Studies"}</h1>
      {selected && <p>Recorded results, limitations and next steps.</p>}
    </header>
    {error && <section className="research-panel" role="alert"><h2>Studies could not be refreshed</h2><p>{data ? "The previously loaded publication is still shown. It may be out of date." : "The published study registry could not be loaded. Standalone tools remain available in Studies."}</p><button className="research-button" onClick={() => setAttempt(n => n + 1)}>Try again</button></section>}
    {loading && <p role="status">{data ? "Refreshing the published studies..." : "Loading the published studies..."}</p>}
    {!experimentId && <StudyCatalog offline={publication!==undefined} studies={data?.experiments??[]} reviewedOn={data?.reviewedOn} refresh={() => setAttempt(n => n + 1)} refreshing={loading} />}
    {!experimentId && <details className="research-panel study-context" open={new URLSearchParams(search).has("evidence")}>
      <summary>Evidence breakdown and archived highlights</summary>
      {data && <EvidenceExplorer studies={data.experiments} />}<ResearchCheckpoint />{data && <ResearchUpdates registry={data}/>}
    </details>}
    {data && <>
        <div className="research-publication"><span>Reviewed snapshot · {data.reviewedOn}</span><span>Published with the app · Not a live swarm feed</span></div>
        {experimentId && !selected ? <section className="research-panel"><h2>Experiment not found</h2><Link to={`/experiments${search}`}>Back to all experiments →</Link></section>
          : selected ? <>
            <Link className="research-back" to={`/experiments${search}`}>← All experiments</Link>
            <RelatedTools id={selected.id} />
            {series.some(entry=>entry.id===selected.id && entry.version===selected.hypothesisVersion) &&
              <FollowUp key={selected.id} id={selected.id} link={item=>
                <Link key={item.id} aria-current={selected.id===item.id?"page":undefined} to={`/experiments/${item.id}${search}`}>{item.no} {item.label}</Link>}/>}
            {selected.id==="MARKET-LEAD-LAG-001" && <nav className="sl-related" aria-label="Market relationships follow-up">
              <span>Follow-up studies</span>{series.map(item=><Link key={item.id} to={`/experiments/${item.id}`}>{item.no} {item.label}</Link>)}
            </nav>}
            {selected.id === "MARKET-LEAD-LAG-001" && selected.hypothesisVersion === "lead-lag-39-v1" && <RelationshipStudy />}
            {selected.id==="BA-Q1-2027-FORECAST-001" && <p className="research-caption"><a className="research-button" href="/research/company-growth/index.html">Open the frozen Boeing forecast</a> Q1 2027 business results · outcome pending in this snapshot</p>}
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
