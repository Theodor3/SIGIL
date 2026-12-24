import {useRef, useState} from "react";
import {Link} from "react-router-dom";
import {classify, compareCsv, type Layer, type Region} from "./analysis";
import archive from "./outlooks.json";
import geo from "../PlantingMap/paths.json";
import "./ResearchMaps.css";

const layers: Record<Layer,string> = {temperature:"Temperature",precipitation:"Precipitation",pair:"Warm + dry"};
const keys: Record<Layer, Record<string,[string,string]>> = {
  temperature:{B:["Cooler","#6fb1e1"],N:["Near normal","#c4cfcc"],A:["Warmer","#f28f61"]},
  precipitation:{B:["Drier","#e6ae5d"],N:["Near median","#c4cfcc"],A:["Wetter","#67c6bb"]},
  pair:{both:["Warmer and drier","#ee946b"],other:["Other combinations","#769699"]},
};
const compareKey: Record<string,[string,string]> = {
  agree:["Same category","#73cdb7"],differ:["Different","#efae63"],missing:["No match","#4a5863"],
};
const labels = ["Jul 30 – Aug 3", "Aug 1 – 7"];
const periodName = (index: number) => archive.windows[index].horizon.replace("-","–")+" days";
const regionLabel = (r: Region) => keys.temperature[r.temperature][0]+" · "+keys.precipitation[r.precipitation][0].toLowerCase();
type Alternative = ReturnType<typeof compareCsv>;

export default function WeatherMap() {
  const [windowIndex,setWindow] = useState(0);
  const [layer,setLayer] = useState<Layer>("precipitation");
  const [selected,select] = useState("IA");
  const [alternative,compare] = useState<Alternative>();
  const [problem,setProblem] = useState("");
  const [reading,setReading] = useState(false);
  const [comparison,showComparison] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const period = archive.windows[windowIndex];
  const byCode = new Map(period.places.map(s => [s.code,s.regions]));
  const legend: Record<string,[string,string]> = comparison ? compareKey
    : {...keys[layer],mixed:["Split regions","#776c99"]};
  const states = geo.states.map(s => {
    const regions = byCode.get(s.code)!;
    const cpc = classify(regions,layer);
    const local = alternative?.regions.get(s.code);
    const agreement = !local || cpc === "mixed" ? "missing" : cpc === classify([local],layer) ? "agree" : "differ";
    return {...s, category:comparison ? agreement : cpc, agreement};
  });
  const active = states.find(s => s.code === selected)!;
  const tally = (category:string) => states.filter(s => s.category === category).length;
  const matches = states.filter(s => s.agreement === "agree").length;
  const shared = states.filter(s => s.agreement !== "missing").length;
  const other = alternative?.regions.get(selected);
  const current = byCode.get(selected)!;
  const example = "model,issued_utc,start,end,state,temperature,precipitation\nExample,2023-07-24T18:00:00Z,"+period.start+","+period.end+",IA,A,N";
  function clear() { compare(undefined); setProblem(""); showComparison(false); }
  async function importFile(file: File) {
    clear();
    setReading(true);
    try {
      if (file.size > 65536) throw new Error("Use a CSV smaller than 64 KB.");
      compare(compareCsv(await file.text(), period));
      showComparison(true);
    } catch (e) { setProblem(e instanceof Error ? e.message : "Unable to read forecast."); }
    finally { setReading(false); }
  }
  return <section className="rm-panel rm-weather">
    <div className="rm-rail"><Link to="/experiments">← All studies</Link>
      <span className="rm-kicker">NOAA CPC · Archive · Issued July 24, 2023</span>
    </div>
    <h1>US weather outlook</h1>
    <p><Link to="/experiments/natural-gas">Explore winter heating demand and natural gas storage →</Link></p>
    <p>Where did NOAA expect warmer, wetter or drier weather? Compare two overlapping windows from one forecast. Both describe expected conditions across a period. Neither shows observed weather.</p>
    <div className="rm-rail">
      <div className="rm-switch" role="group" aria-label="Weather layer">
        {(Object.keys(layers) as Layer[]).map(k => <button key={k} onClick={() => setLayer(k)}
          aria-pressed={layer===k}>{layers[k]}</button>)}
      </div>
      <div className="rm-switch" role="group" aria-label="Forecast horizon">
        {labels.map((label,i) => <button key={i} disabled={reading} aria-pressed={windowIndex===i}
          onClick={() => {if(i !== windowIndex){clear();setWindow(i);}}}>{periodName(i)} · {label}</button>)}
      </div>
    </div>
    <div className="rm-split">
      <figure>
        <figcaption>{comparison ? "Model agreement" : "NOAA forecast"} · {layers[layer]} · {labels[windowIndex]}, 2023</figcaption>
        <svg viewBox="-275 -70 1155 780" role="group" aria-label="Forecast categories for the contiguous United States">
          {states.map(s => {
            const [category,color] = legend[s.category];
            const name = s.state+", "+category;
            return <path key={s.code} role="button" tabIndex={0} aria-label={name}
              aria-pressed={selected===s.code} onClick={() => select(s.code)}
              onKeyDown={e => {if(e.key==="Enter" || e.key===" "){e.preventDefault();select(s.code);}}}
              className="rm-state" d={s.path} fill={color} stroke="#122124" strokeWidth="2.5">
              <title>{name}</title>
            </path>;
          })}
          <path d={active.path} fill="none" stroke="#fff" strokeWidth="5" pointerEvents="none"/>
          {states.filter(s => s.x && s.y).map(s => <text aria-hidden="true" key={s.code}
            x={s.x} y={s.y+7} pointerEvents="none" textAnchor="middle">{s.code}</text>)}
        </svg>
        <div className="rm-legend">{Object.entries(legend).map(([key,[title,color]]) =>
          <span key={key}><i style={{backgroundColor:color}}/>{title} · {tally(key)}</span>)}</div>
      </figure>
      <div className="rm-side">
        <label>Choose a state
          <select value={selected} onChange={e => select(e.target.value)}>
            {states.map(s => <option key={s.code} value={s.code}>{s.state}</option>)}
          </select>
        </label>
        <div aria-live="polite">
          <div className="rm-kicker">NOAA · {active.state}</div>
          {archive.windows.map((w,i) => <div className="rm-period" key={w.start} data-selected={windowIndex===i}>
            <b>{periodName(i)} · {labels[i]}, 2023</b>
            {w.places.find(s => s.code===selected)!.regions.map(r => <div key={r.name}>
              {current.length > 1 && <small>{r.name} · </small>}{regionLabel(r)}
            </div>)}
          </div>)}
          {alternative && <div className="rm-period">
            <b>{alternative.model} · {labels[windowIndex]}</b>
            {other ? regionLabel(other) : "No local forecast here"}
          </div>}
        </div>
        <div className="rm-description">
          {layer==="pair" ? "Warm + dry flags regions expecting both above-normal temperature and below-median precipitation. This does not establish a drought." :
            "The outlook gives categories relative to local temperature normals and precipitation medians. Colors show direction only."}
          {" "}Split regions disagree within a state.
        </div>
      </div>
    </div>
    <div className="rm-compare">
      <div className="rm-rail">
        <h2>Compare another predictor</h2>
        <input type="file" ref={upload} accept=".csv,text/csv" hidden onChange={e => {
          const file = e.target.files?.[0];e.target.value="";if(file) void importFile(file);
        }}/>
        <button disabled={reading} onClick={() => upload.current?.click()}>{reading ? "Reading…" : "Open local CSV"}</button>
      </div>
      {problem && <div role="alert">{problem}</div>}
      {alternative ? <>
        <p role="status">{alternative.model} · issued {alternative.issued} · {matches} of {shared} comparable states agree on {layers[layer].toLowerCase()}. States with mixed NOAA categories or missing local forecasts are excluded. Agreement does not measure accuracy.</p>
        <div className="rm-switch">
          <button onClick={() => showComparison(false)} aria-pressed={!comparison}>NOAA outlook</button>
          <button onClick={() => showComparison(true)} aria-pressed={comparison}>Agreement map</button>
          <button onClick={clear}>Clear file</button>
        </div>
      </> : <p>Compare NOAA with another model for {labels[windowIndex]}, 2023. Your file stays in this tab and clears when you change dates.</p>}
      <details><summary>CSV format and matching rules</summary>
        <p>Use one model and one UTC issue time before the selected period. Give one row per state, with A for above, N for near and B for below. Use the same regional definitions and climate reference as NOAA. Categories, issue claims and model provenance are supplied by you. Different issue times may give one forecast a shorter lead.</p>
        <p>Illustrative format only</p><pre>{example}</pre>
      </details>
    </div>
    <details><summary>Source, timing and limitations</summary>
      <p>Issued {archive.issued} · retrieved {archive.retrieved.slice(0,10)}. NOAA rated confidence 3 out of 5 for each period. The time this archive first became public is unverified. Windows overlap August 1–3, so changes between them do not represent forecast revisions.</p>
      <p>Each of the 48 contiguous states counts once. Where NOAA divides a state, a single color requires all reported regions to agree. State results are unweighted by crop acreage. Lake waters are included in some boundaries. These outlooks have no verified outcomes or link to stock returns here.</p>
      <a href={archive.source} target="_blank" rel="noreferrer">NOAA Climate Prediction Center · July 24 bulletin</a>
      <p>SHA-256 <code>{archive.sha256}</code></p>
      <a href="/research/corn-planting/licenses.txt" target="_blank" rel="noreferrer">MapLibre and deck.gl boundary licenses</a>
    </details>
  </section>;
}
