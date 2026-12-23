import { useRef, useState } from "react";
import { cornPlanting } from "../../data/cornPlanting";
import { useStudyFocus } from "../../hooks/useStudyFocus";
import { saveDesk } from "../../lib/deskExport";
import { sitesTable } from "../../lib/deskTables";
import geo from "./paths.json";
import borders from "./neighbors.json";
import { readExposure, type StateExposure } from "./stateExposure";
import "./PlantingMap.css";

type Row = typeof cornPlanting.rows[number];
const rows = new Map<string, Row>(cornPlanting.rows.map(r => [r.state, r]));
const bins = ["−10 or less", "−9 to −1", "On average", "+1 to +9", "+10 or more"];
const bin = (n: number) => n <= -10 ? 0 : n < 0 ? 1 : n === 0 ? 2 : n < 10 ? 3 : 4;
const signed = (n: number) => n < 0 ? "−" + Math.abs(n) : n > 0 ? "+" + n : "0";
const places = geo.states.filter(s => rows.has(s.state));
const context = geo.states.filter(s => !rows.has(s.state));
const ordered = [...cornPlanting.rows].sort((a,b) => a.gap - b.gap);
const below = ordered.filter(r => r.gap < 0).length;
const number = new Intl.NumberFormat("en-US");
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const mean = new Intl.NumberFormat("en-US", { signDisplay: "exceptZero", maximumFractionDigits: 1 });

function exportSites(data: StateExposure) {
  saveDesk(...sitesTable(data,cornPlanting,geo.states));
}

function Neighbors({ row, code, select }: { row: Row; code: string; select: (state: string) => void }) {
  const adjacent = places.filter(place => borders.sharedBorders.some(([a, b]) =>
    (a === code && b === place.code) || (b === code && a === place.code)
  )).map(place => rows.get(place.state)!);
  const average = adjacent.length ? adjacent.reduce((sum, state) => sum + state.gap, 0) / adjacent.length : null;
  return <div className="sga-neighbors">
    <div aria-live="polite" aria-atomic="true">
      <strong>Reporting states that share a border with {row.state}</strong>
      {average === null
        ? <p>No shared border appears in these map outlines.</p>
        : <p>Planting gap in {row.state} <b>{signed(row.gap)} pp</b>
          {" · "}Neighbor average <b>{mean.format(average)} pp</b>
          {" · "}Difference <b>{mean.format(row.gap - average)} pp</b></p>}
    </div>
    {adjacent.length > 0 && <div className="sga-neighbor-links" role="group" aria-label="Inspect a neighboring state">
      {adjacent.map(state => <button key={state.state} type="button" onClick={() => select(state.state)}>
        {state.state} <span>{signed(state.gap)} pp</span>
      </button>)}
    </div>}
    <div className="sga-note">Each neighboring state counts equally. Only the 18 reporting states are included.
      Simplified outlines can miss borders or include boundaries across water. Corner contacts do not count.</div>
  </div>;
}

export default function PlantingMap() {
  useStudyFocus('planting-map');
  const [active, setActive] = useState("Iowa");
  const statePicker = useRef<HTMLSelectElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [exposure, setExposure] = useState<StateExposure | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  async function openSummary(file: File) {
    setProblem("");
    setExposure(null);
    setReading(true);
    try {
      setExposure(await readExposure(file));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not read the site summary.");
    } finally {
      setReading(false);
    }
  }
  const row = rows.get(active);
  if (!row || places.length !== rows.size || rows.size !== 18 || cornPlanting.observation !== "2024-05-12") {
    return <p role="status">The map needs the matching 18-state USDA report.</p>;
  }
  const edge = places.find(s => s.state === active);
  const selectedCount = exposure?.byCode.get(edge?.code ?? "") ?? 0;
  return <section id="planting-map" className="sga" tabIndex={-1} style={{scrollMarginTop:90}} aria-label="State planting map">
    <div className="sga-top">
      <h3>Corn planting vs. the five-year average</h3>
      <span>May 12, 2024</span>
    </div>
    <div className="sga-body">
      <div className="sga-image">
        <svg role="group" aria-label="Select one of 18 states to compare corn planting"
          viewBox={`0 0 ${geo.width} ${geo.height}`}>
          {context.map(s => <path key={s.code} d={s.path} fill="#233639" stroke="#34484a" aria-hidden="true"/>)}
          {places.map(s => {
            const r = rows.get(s.state)!;
            const label = `${s.state}, ${r.current}% planted, ${signed(r.gap)} percentage points vs average`
              + (exposure ? `, sites: ${number.format(exposure.byCode.get(s.code) ?? 0)}` : "");
            return <path key={s.code} className="sga-region" d={s.path} stroke="#152634" strokeWidth={2}
              fill={geo.colors[bin(r.gap)]} role="button" aria-label={label} aria-pressed={active === s.state}
              tabIndex={0} onClick={() => setActive(s.state)} onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActive(s.state); }
              }}><title>{label}</title></path>;
          })}
          {exposure && exposure.largest > 0 && <g aria-hidden="true" pointerEvents="none">
            {places.map(s => {
              const count = exposure.byCode.get(s.code) ?? 0;
              if (!count) return null;
              const radius = Math.max(4, 18 * Math.sqrt(count / exposure.largest));
              return <circle key={s.code} className="sga-sites-dot" cx={s.x + 20} cy={s.y - 15} r={radius}/>;
            })}
          </g>}
          {edge && <path d={edge.path} fill="none" aria-hidden="true" stroke="#fff7ce" strokeWidth={4} pointerEvents="none"/>}
          {places.map(s => <text key={s.code} x={s.x} y={s.y} dy=".34em" textAnchor="middle"
            stroke={exposure ? geo.colors[bin(rows.get(s.state)!.gap)] : "none"} strokeWidth={3} paintOrder="stroke"
            className={Math.abs(rows.get(s.state)!.gap) >= 10 ? "sga-light" : "sga-dark"}
            aria-hidden="true" pointerEvents="none">{s.code}</text>)}
        </svg>
      </div>
      <div className="sga-side">
        <label>Inspect a state
          <select ref={statePicker} value={active} onChange={e => setActive(e.target.value)}>
            {places.map(s => <option key={s.code} value={s.state}>{s.state}</option>)}
          </select>
        </label>
        <div aria-live="polite" aria-atomic="true">
          <div className="sga-gap" style={{ color: row.gap < 0 ? "#ffb28b" : row.gap > 0 ? "#8ae2ca" : "#edf1ed" }}>
            {signed(row.gap)} pp
          </div>
          <div>{row.state} vs. 2019–23</div>
          <dl>
            <div><dt>Planted</dt><dd>{row.current}%</dd></div>
            <div><dt>2019–23 average</dt><dd>{row.average}%</dd></div>
            <div><dt>Weekly change</dt><dd>{signed(row.change)} pp</dd></div>
            {exposure && <>
              <div><dt>Sites in {row.state}</dt><dd>{number.format(selectedCount)}</dd></div>
              <div><dt>Share of matched sites</dt><dd>{exposure.matchedCount
                ? percent.format(selectedCount / exposure.matchedCount) : "—"}</dd></div>
            </>}
          </dl>
        </div>
        <div className="sga-summary">{below} of {rows.size} states trailed their average. {ordered[0].state} had the largest gap below average ({signed(ordered[0].gap)} pp).</div>
      </div>
    </div>
    <div className="sga-scale" aria-label="Percentage points relative to average">
      {bins.map((label,i) => <span key={label}><i style={{background:geo.colors[i]}}/>{label}</span>)}
      <span><i style={{background:"#233639"}}/>Outside report</span>
      {exposure && exposure.largest > 0 && <span><i className="sga-sites-dot"/>Larger circles show more sites</span>}
    </div>
    {edge && borders.observation === cornPlanting.observation &&
      <Neighbors row={row} code={edge.code} select={state => {
        setActive(state);
        statePicker.current?.focus({ preventScroll: true });
      }}/>}
    <div className="sga-sites">
      <div className="sga-sites-heading">
        <div>
          <strong>Site coverage</strong>
          <div className="sga-note">{exposure
            ? <>Inventory as of <time dateTime={exposure.asOf}>{exposure.asOf.replace("T", " ").replace("Z", " UTC")}</time></>
            : <>Open <code>state-exposure.json</code> locally. The file stays in this browser tab.</>}</div>
        </div>
        <div className="sga-sites-actions">
          <input type="file" hidden ref={picker} accept=".json,application/json" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void openSummary(file);
          }}/>
          <button type="button" disabled={reading} onClick={() => picker.current?.click()}>
            {reading ? "Reading…" : exposure ? "Replace summary" : "Open site summary"}
          </button>
          {exposure && <button type="button" onClick={() => exportSites(exposure)}>Export to desk</button>}
          {(exposure || problem) && <button type="button" onClick={() => {
            setExposure(null);
            setProblem("");
          }}>Clear</button>}
        </div>
      </div>
      {problem && <div className="sga-sites-problem" role="alert">{problem}</div>}
      {exposure && <div role="status">
        <dl className="sga-site-totals">
          <div><dt>Matched sites</dt><dd>{number.format(exposure.matchedCount)} of {number.format(exposure.inputCount)}</dd></div>
          <div><dt>Outside report</dt><dd>{number.format(exposure.outsideCount)}</dd></div>
          <div><dt>Ambiguous</dt><dd>{number.format(exposure.ambiguousCount)}</dd></div>
          <div><dt>Site-weighted gap</dt><dd>{exposure.meanGap === null ? "—" : mean.format(exposure.meanGap) + " pp"}</dd></div>
        </dl>
        <div className="sga-note">{exposure.meanGap === null
          ? "No sites matched a single reporting state. Select another inventory to see a weighted gap."
          : "Each matched site counts equally toward the average May 2024 planting gap. Sites on boundaries or in overlapping states are excluded."}</div>
      </div>}
    </div>
    <div className="sga-note">Gaps in percentage points (pp). Each color represents a state total. Boundaries include some lake waters.
      {" "}USDA NASS · <a target="_blank" rel="noreferrer" href="https://github.com/maplibre/maplibre-gl-js/blob/ea43bac65df09c44fc3c7ba30ce0e86f630b9f3b/docs/assets/us_states.geojson">MapLibre boundaries</a>
      {" "}· <a target="_blank" rel="noreferrer" href="https://github.com/visgl/deck.gl/blob/f18aa5712d95bfce2777ae2495d272ecafb6a4fc/test/data/us-states.geo.json">deck.gl state codes</a>
      {" · "}<a href="/research/corn-planting/licenses.txt" target="_blank" rel="noreferrer">Map licenses</a>
    </div>
  </section>;
}
