import { useState } from "react";
import { cornPlanting } from "../data/cornPlanting";
import PlantingMap from "./PlantingMap";
import "./CornPlantingChart.css";

export default function CornPlantingChart() {
  const [order, setOrder] = useState("state");
  const [showYear, setShowYear] = useState(true);
  const rows = [...cornPlanting.rows].sort((a,b) => order === "gap" ? a.gap-b.gap : order === "current" ? b.current-a.current : a.state.localeCompare(b.state));
  const iowa = cornPlanting.rows.find(row => row.state === "Iowa")!;
  const x = (n: number) => 155 + n * 7.15;
  const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
  return <section id="corn-planting" className="research-panel corn-planting" aria-labelledby="corn-planting-title">
    <p className="research-kicker">USDA NASS / DESCRIPTIVE DATA</p>
    <h2 id="corn-planting-title">How far along was corn planting?</h2>
    <p>Compare 18 states on May 12, 2024 with the prior year and the 2019–2023 average. This planting snapshot is supplementary context, not a result of the forecast study above.</p>
    <div className="corn-stats"><p>Iowa planted<strong>{iowa.current}%</strong></p><p>Iowa vs average<strong>{signed(iowa.gap)} pp</strong></p><p>Iowa vs prior week<strong>{signed(iowa.change)} pp</strong></p></div>
    <PlantingMap />
    <div className="corn-controls"><label>Order <select value={order} onChange={e=>setOrder(e.target.value)}><option value="state">State A–Z</option><option value="gap">Gap to average, lowest first</option><option value="current">Planted %, highest first</option></select></label><label><input type="checkbox" checked={showYear} onChange={e=>setShowYear(e.target.checked)}/> Show prior year</label></div>
    <div className="corn-legend"><span>● 2024 planted</span><span>■ 2019–2023 average</span>{showYear && <span>◆ 2023 planted</span>}</div>
    <p className="research-caption">Percent of acreage; pp means percentage points. Swipe or scroll horizontally on small screens. Iowa is highlighted.</p>
    <div className="corn-scroll" tabIndex={0} role="region" aria-label="Scrollable corn planting comparison">
      <svg viewBox="0 0 900 745" role="img" aria-labelledby="corn-svg-title"><title id="corn-svg-title">Corn planted percent in 18 states, May 12, 2024</title>
        {[0,20,40,60,80,100].map(n=><g key={n}><line x1={x(n)} x2={x(n)} y1={30} y2={730} stroke="#475569"/><text x={x(n)} y={20} textAnchor="middle">{n}%</text></g>)}
        {rows.map((r,i)=>{const y=54+i*37;return <g key={r.state}>
          {r.state==="Iowa" && <rect x={0} y={y-16} width={900} height={34} fill="#24483a"/>}
          <text x={142} y={y+5} textAnchor="end">{r.state}</text>
          <line x1={x(r.average)} x2={x(r.current)} y1={y} y2={y} stroke="#94a3b8" strokeWidth={3}/>
          <rect x={x(r.average)-5} y={y-5} width={10} height={10} fill="#ffcf7d"/>
          {showYear && <path d={`M ${x(r.priorYear)} ${y-7} l 7 7 -7 7 -7 -7 Z`} fill="#b6a6ff"/>}
          <circle cx={x(r.current)} cy={y} r={5} fill="#79e2b7"><title>{`${r.state}: ${r.current}%; gap ${signed(r.gap)} pp`}</title></circle>
        </g>;})}
      </svg>
    </div>
    <details><summary>Inspect all 18 rows and calculations</summary><div className="corn-scroll" tabIndex={0} role="region" aria-label="Corn planting data table"><table><caption>Percent planted; differences in percentage points (pp)</caption><thead><tr><th>State</th><th>May 12 2024</th><th>2019–23 avg</th><th>Gap pp</th><th>May 12 2023</th><th>May 5 2024</th><th>Week Δ pp</th></tr></thead><tbody>{rows.map(r=><tr key={r.state}><th scope="row">{r.state}</th>{[r.current,r.average,signed(r.gap),r.priorYear,r.priorWeek,signed(r.change)].map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table></div></details>
    <details><summary>Source, dates and limitations</summary>
      <p>All 18 named states in Corn Planted – Selected States, covering 92% of 2023 corn acreage. The weighted aggregate is excluded. No missing cells imputed. Differences use the printed columns; the five-year average is not recomputed.</p>
      <p>Observation week ending May 12, 2024; report dated May 13, 2024. Retained archive receipt: December 21, 2026, 06:48:08.3381581 UTC. Historical first-public and first-received times: unknown. Original first-release vintage: unverified. Estimates can be corrected or revised; this preserves one archived edition, including its prior-week value.</p>
      <p><a href="https://esmis.nal.usda.gov/sites/default/release-files/8336h188j/0v839q40t/xs55p3233/prog1924.txt" target="_blank" rel="noreferrer">Exact USDA report</a> · <a href="https://data.nass.usda.gov/charts-and-maps/crop-progress-and-condition/metadata" target="_blank" rel="noreferrer">Revision policy</a> · <a href="/research/corn-planting/raw-usda-20240513.txt">Retained raw report</a> · <a href="/research/corn-planting/data.csv" download>CSV</a> · <a href="/research/corn-planting/data.json" download>JSON</a></p>
      <p>Raw SHA256: <code className="corn-hash">e977ff669d67c8107164e731e242d0279ec4ea19b127c919b87347eff37b474b</code></p>
    </details>
    <p className="research-caption">Descriptive comparison only. No weather, transit or price join; no predictive, causal or investment claim. The 1.7 days-suitable-for-fieldwork value is a different metric and is excluded. This is one edition, not a seasonal time series.</p>
  </section>;
}
