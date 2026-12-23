import { useState } from "react";
import data from "./data.json";
import geo from "./worldPaths.json";
import "./CottonForecast.css";

type Metric = "production" | "exports";
const countries = data.rows.filter(row => row.iso3 !== "WORLD");
const world = data.rows.find(row => row.iso3 === "WORLD")!;
const byIso = new Map(countries.map(row => [row.iso3, row]));
const fmt = new Intl.NumberFormat("en-US");
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmt.format(Math.abs(n))}`;
const color = (n: number | null) => n === null ? "#293b47" : n <= -500 ? "#ee886b" : n < 0 ? "#f3bc8b" : n === 0 ? "#d9cfaa" : n < 500 ? "#9cd6c0" : "#42b7a0";

/** Retained monthly forecast vintages; no price feed or trading inference. */
export default function CottonForecast() {
  const [metric, setMetric] = useState<Metric>("production");
  const [active, setActive] = useState("USA");
  const selected = byIso.get(active) ?? byIso.get("USA")!;
  const label = metric === "production" ? "Production" : "Exports";
  const max = Math.max(...countries.map(r => Math.abs(r[metric].change)), 1);
  const ordered = [...countries].sort((a,b) => a[metric].change-b[metric].change || a.country.localeCompare(b.country));
  const value = selected[metric];
  const describe = (r: typeof selected) => `${r.country}: November ${fmt.format(r[metric].november)}, December ${fmt.format(r[metric].december)}, change ${signed(r[metric].change)} thousand 480-lb bales`;
  return <section id="cotton-forecast" className="research-panel cotton-layer" aria-labelledby="cotton-title">
    <p className="research-kicker">USDA FAS / 2026–27 FORECAST REVISIONS</p>
    <h2 id="cotton-title">Where did the cotton outlook change?</h2>
    <p>November 2026 → December 2026, for the same 2026/27 marketing year. Compare forecast revisions in production and exports—not realized output or shipments.</p>
    <div className="cotton-controls" role="group" aria-label="Cotton measure">
      <button type="button" aria-pressed={metric === "production"} onClick={() => setMetric("production")}>Production</button>
      <button type="button" aria-pressed={metric === "exports"} onClick={() => setMetric("exports")}>Exports</button>
      <span>Thousands of 480-lb bales</span>
    </div>
    <div className="cotton-world" aria-live="polite"><strong>World {label.toLowerCase()} forecast</strong><span>{fmt.format(world[metric].november)} → {fmt.format(world[metric].december)}</span><b>{signed(world[metric].change)}</b><span>December minus November · World is separate from country geometry.</span></div>
    <div className="cotton-layout">
      <div className="cotton-map">
        <svg viewBox={`0 0 ${geo.width} ${geo.height}`} role="group" aria-label={`${label} forecast revision by country. Select a highlighted country.`}>
          {geo.shapes.filter(s => !byIso.has(s.iso3)).map(s => <path key={s.id} d={s.path} fill={color(null)} stroke="#51616a" strokeWidth={0.5} aria-hidden="true"/>)}
          {geo.shapes.filter(s => byIso.has(s.iso3)).map(s => {
            const row = byIso.get(s.iso3)!;
            return <path key={s.iso3} className="cotton-country" d={s.path} fill={color(row[metric].change)} stroke={active===s.iso3?"#fff5d6":"#172832"} strokeWidth={active===s.iso3?2:0.75}
              role="button" tabIndex={0} aria-label={describe(row)} aria-pressed={active===s.iso3}
              onMouseEnter={() => setActive(s.iso3)} onFocus={() => setActive(s.iso3)} onClick={() => setActive(s.iso3)} onKeyDown={e => {if(e.key === "Enter" || e.key === " "){e.preventDefault();setActive(s.iso3);}}}>
              <title>{describe(row)}</title>
            </path>;
          })}
        </svg>
        <div className="cotton-legend" aria-label="Change scale, thousands of bales">
          {[["−500 or less",-500],["−499 to −1",-1],["Zero revision",0],["+1 to +499",1],["+500 or more",500],["Outside selected sample",null]].map(([text,n]) => <span key={String(text)}><i style={{background:color(n as number|null)}}/>{text}</span>)}
        </div>
        <p className="research-caption">Eight selected countries; grey means outside this layer, not zero. All country shapes show national forecasts, not field locations. Made with Natural Earth 5.1.1; equirectangular outlines, Antarctica omitted.</p>
      </div>
      <aside className="cotton-inspector">
        <label>Inspect a country<select value={active} onChange={e => setActive(e.target.value)}>{countries.map(r => <option key={r.iso3} value={r.iso3}>{r.country}</option>)}</select></label>
        <div role="status" aria-live="polite" aria-atomic="true"><h3>{selected.country}</h3><strong style={{color:color(value.change)}}>{signed(value.change)}</strong><p>{label} forecast revision</p><dl><div><dt>November 2026</dt><dd>{fmt.format(value.november)}</dd></div><div><dt>December 2026</dt><dd>{fmt.format(value.december)}</dd></div></dl><p className="research-caption">Thousands of 480-lb bales. {value.change===0?"Zero is a verified unchanged forecast in these two editions.":"A forecast change, not a realized outcome."}</p></div>
      </aside>
    </div>
    <h3>{label}: December minus November</h3>
    <div className="cotton-scroll" tabIndex={0} role="region" aria-label={`${label} revision comparison chart`}>
      <svg className="cotton-bars" viewBox="0 0 740 350" role="img" aria-labelledby="cotton-bars-title"><title id="cotton-bars-title">{`${label} forecast changes in thousands of 480-lb bales; country values also appear in the table.`}</title>
        <line x1={430} x2={430} y1={28} y2={335} stroke="#a4b6bc"/>
        {[-max,0,max].map(n => <text key={n} x={430+n*180/max} y={18} textAnchor="middle">{signed(n)}</text>)}
        {ordered.map((r,i) => {const y=49+i*38,change=r[metric].change,w=Math.abs(change)*180/max;return <g key={r.iso3}>
          <text x={220} y={y+5} textAnchor="end">{r.country}</text>
          {change===0 ? <circle cx={430} cy={y} r={4} fill={color(0)}/> : <rect x={change<0?430-w:430} y={y-8} width={w} height={16} fill={color(change)}/>}
          <text x={637} y={y+5}>{signed(change)}</text>
        </g>;})}
      </svg>
    </div>
    <details open><summary>Inspect the forecast table</summary><div className="cotton-scroll" tabIndex={0} role="region" aria-label="Cotton forecast table"><table><caption>{label} forecasts, 2026/27 marketing year · thousands of 480-lb bales</caption><thead><tr><th scope="col">Country / aggregate</th><th scope="col">ISO3</th><th scope="col">November 2026</th><th scope="col">December 2026</th><th scope="col">Change</th></tr></thead><tbody>{[...ordered,world].map(r => <tr key={r.iso3} className={r.iso3==="WORLD"?"cotton-total":""}><th scope="row">{r.country}{r.iso3==="WORLD"?" (reported aggregate)":""}</th><td>{r.iso3==="WORLD"?"Not mapped":r.iso3}</td><td>{fmt.format(r[metric].november)}</td><td>{fmt.format(r[metric].december)}</td><td>{signed(r[metric].change)}</td></tr>)}</tbody></table></div></details>
    <details><summary>Sources, selection and timing</summary>
      <p>The December change-summary table identifies eight countries with nonzero production or export revisions for MY 2026/27. Levels are checked against Table 05 in both original monthly PDFs; revisions equal December minus November. World is the USDA reported aggregate, not a geographic feature. Countries omitted from this layer may have reported values elsewhere in the report.</p>
      <p>Report vintages: November 2026 and December 2026 (month precision). Marketing year: August 2026–July 2027. Historical first-public and historical first-received times: unknown. Exact publication instants and original first-release certification remain unverified. Today's retained receipt times and hashes are in the manifest; they are not evidence of earlier availability.</p>
      <p><a href="/research/cotton-forecast/cotton-november-2026.pdf" download>November PDF</a> · <a href="/research/cotton-forecast/cotton-december-2026.pdf" download>December PDF</a> · <a href="/research/cotton-forecast/data.csv" download>All forecast rows CSV</a> · <a href="/research/cotton-forecast/data.json" download>JSON with source rows</a> · <a href="/research/cotton-forecast/manifest.json">Hashes and provenance</a> · <a href="/research/cotton-forecast/retrieval.json">Receipt clocks and exact source URLs</a></p>
      <p>Map credit: <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noreferrer">Made with Natural Earth · public-domain terms</a>. Pinned 5.1.1 country geometry is joined one-to-one using ISO3 codes for the eight mapped countries. Boundaries are simplified context, not a statement of legal sovereignty.</p>
    </details>
    <p className="research-caption"><strong>Forecast revisions only.</strong> This layer is not realized output, trade execution, a price prediction, or a trading signal. No return test or causal inference is supplied.</p>
  </section>;
}
