import {useId, useState} from "react";
import {useStudyFocus} from "../../hooks/useStudyFocus";
import data from "./stations.json";
import {routes, stationWindow, type Station} from "./analysis";
import "./ResearchMaps.css";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const count = (n: number) => n.toLocaleString("en-US");
const change = (a: number, b: number) => a === 0 ? "No base" : ((b - a) / a).toLocaleString("en-US",
  {style: "percent", signDisplay:"exceptZero", maximumFractionDigits: 1});
const tint = (a: number, b: number) => b > a ? "#8be1b3" : b < a ? "#ff9b83" : "#b6bec8";
const shortName = (s: Station) => s.name.replace("/Port Authority Bus Terminal", "").replace("Lexington Av/", "Lex / ");

// Fixed callouts for this archive. Project the coordinates locally around Midtown.
const labels: Record<string,[string,number,number]> = {
  320: ["23 St · 1", 157, 469], 165: ["23 St · CE", 75, 433], 319: ["28 St", 191, 410],
  403: ["33 St", 362, 430], 607: ["Herald Sq", 284, 368],
  318: ["Penn · 123", 163, 359], 164: ["Penn · ACE", 131, 306],
  609: ["Bryant Park", 350, 261], 225: ["Rockefeller Ctr", 379, 174],
  10: ["49 St", 272, 158], 316: ["50 St · 1", 250, 130], 162: ["50 St · CE", 244, 93],
  224: ["57 St · M", 438, 51], 9: ["57 St · 7 Av", 322, 46], 277: ["7 Av", 393, 116],
  610: ["Grand Central", 443, 312], 612: ["Lex · 51–53", 543, 208],
  613: ["Lex · 59", 584, 99], 611: ["Times Sq", 211, 236],
};
const point = (s: Station) => [94 + (s.lon + 73.99804) * Math.cos(40.755*Math.PI/180) * 20000,
  54 + (40.764664 - s.lat) * 20000];
const positions = new Map(data.stations.map(s => [s.id, point(s).join(",")]));

export default function SubwayMap() {
  useStudyFocus("subway-map");
  const grid = useId();
  const [day,setDay] = useState(-1);
  const [selected,select] = useState("611");
  const result = stationWindow(data.stations, day);
  const active = result.rows.find(s => s.id === selected) ?? result.rows[0];
  const peak = Math.max(1, ...result.rows.map(s => s.second));
  const high = Math.max(1, ...active.rides);
  const range = (start: number) => "Apr " + (day === -1 ? start+"–"+(start+6) : (start+day));
  const values = (r: {first:number;second:number}) => <dl className="rm-numbers">
    <div><dt>{range(13)}</dt><dd>{count(r.first)}</dd></div>
    <div><dt>{range(20)}</dt><dd>{count(r.second)}</dd></div>
    <div><dt>Change</dt><dd style={{color:tint(r.first,r.second)}}>{change(r.first,r.second)}</dd></div>
  </dl>;
  return <section className="rm-panel rm-city" tabIndex={-1} id="subway-map" aria-labelledby="midtown-map-title">
    <div className="rm-kicker">MTA · Manhattan · April 13–26, 2026</div>
    <h2 id="midtown-map-title">Midtown subway entries</h2>
    <p>Compare two weeks or pick the same weekday seven days apart. Tap a station to see its daily counts.</p>
    <div className="rm-switch" role="group" aria-label="Compare matching days">
      {["Week", ...days].map((label,i) => <button key={label} onClick={() => setDay(i-1)}
        aria-pressed={day === i-1}>{label}</button>)}
    </div>
    <div className="rm-split">
      <figure>
        <figcaption className="rm-legend">
          <span style={{color:tint(1,2)}}>↑ More entries</span>
          <span style={{color:tint(2,1)}}>↓ Fewer entries</span>
          <span>Size by {range(20)} entries</span>
        </figcaption>
        <div className="rm-scroll">
          <svg viewBox="0 0 680 510" role="group" aria-label="Midtown subway stations. Choose a station to see entry counts.">
            <defs><pattern id={grid} width="45" height="45" patternUnits="userSpaceOnUse">
              <path d="M45 0H0V45" stroke="#293b43" fill="none"/>
              <circle cx="1" cy="1" r="1" fill="#536266"/>
            </pattern></defs>
            <rect width="680" height="510" fill={"url(#"+grid+")"}/>
            <g aria-hidden="true" textAnchor="middle">
              <text x="37" y="35">N</text>
              <path d="M37 42L29 67L37 62L45 67Z" fill="#a5b6b6"/>
              <path d="M556 469v6h90v-6" fill="none" stroke="#94a8b8" strokeWidth="1.5"/>
              <text x="601" y="463">500 m</text>
            </g>
            {routes.map(([line,color,ids]) => <polyline key={line} aria-hidden="true"
              points={ids.map(id => positions.get(id)).join(" ")} fill="none"
              stroke={color} strokeWidth={ids.includes(active.id)?4:3}
              opacity={ids.includes(active.id)?.9:.48} strokeLinejoin="round" strokeLinecap="round"/>)}
            {result.rows.map(s => {
              const [x,y] = point(s), [name,tx,ty] = labels[s.id];
              const r = Math.max(3,19*Math.sqrt(s.second/peak));
              const text = s.name+", "+count(s.second)+" entries, "+change(s.first,s.second);
              return <g key={s.id} role="button" tabIndex={0} aria-pressed={s.id === active.id}
                aria-label={text} onClick={() => select(s.id)} className="rm-point"
                style={{color:tint(s.first,s.second)}}
                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") {e.preventDefault(); select(s.id);} }}>
                <title>{text}</title>
                <line x1={x} y1={y} x2={tx+(tx>x?-4:4)} y2={ty-4} stroke="#71888a"/>
                <circle cx={x} cy={y} r={Math.max(r+6,16)} fill="transparent"/>
                <circle cx={x} cy={y} r={r+6} fill="none" className="rm-ring"/>
                <circle cx={x} cy={y} r={r+1} fill="#0a161a"/>
                <circle cx={x} cy={y} r={r} fill="currentColor" fillOpacity=".38" stroke="currentColor" strokeWidth="2"/>
                <circle cx={x} cy={y} r="2.5" fill="currentColor"/>
                <text x={tx} y={ty} textAnchor={tx>x?"start":"end"}>{name}</text>
              </g>;
            })}
          </svg>
        </div>
        <div className="rm-routes">{routes.map(([line,color]) => <b key={line} style={{background:color}}>{line}</b>)}
          <span>Selected services · schematic connections</span></div>
      </figure>
      <div className="rm-side">
        <div className="rm-kicker">All 19 complexes</div>
        {values(result)}
        <div className="rm-description">{result.gains} of {result.rows.length} saw more entries.</div>
        <label>Station detail
          <select value={selected} onChange={e => select(e.target.value)}>
            {result.rows.map(s => <option key={s.id} value={s.id}>{shortName(s)}</option>)}
          </select>
        </label>
        <div aria-live="polite"><strong>{active.name}</strong>{values(active)}</div>
        <div className="rm-key"><span>April 13–19</span><span>April 20–26</span></div>
        <div className="rm-week">
          {days.map((d,i) => <button key={d} aria-pressed={day === i} onClick={() => setDay(i===day?-1:i)}
            aria-label={d+", "+count(active.rides[i])+" then "+count(active.rides[i+7])+" entries"}>
            <span>{[i,i+7].map(j => <i key={j} style={{height:active.rides[j]*100/high+"%"}}/>)}</span>{d}
          </button>)}
        </div>
      </div>
    </div>
    <details>
      <summary>Station coverage and source</summary>
      <p>Estimated entries sum fare and payment groups in New York local time. Transfers are excluded. Repeated riders can count more than once. The map covers 19 of 22 Midtown complexes with 24 hourly bins on all 14 days. Missing hours excluded {data.excluded.join(", ")}.</p>
      <p>This two-week snapshot is separate from the 2025 citywide rainfall study below. Entries cannot identify destinations or store sales.</p>
      <a href={data.source} target="_blank" rel="noreferrer">MTA Subway Hourly Ridership</a> · <a href={data.query} target="_blank" rel="noreferrer">Exact query</a>
      <p>Retrieved {data.retrieved.slice(0,10)} · SHA-256 <code>{data.sha256}</code></p>
    </details>
  </section>;
}
