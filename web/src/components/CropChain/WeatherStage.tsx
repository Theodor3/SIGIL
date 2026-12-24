import { useState } from "react";
import { grid, summarize, weatherWeeks } from "./weather";

const monthDay=(iso:string)=>new Date(iso.slice(0,10)+"T00:00Z").toLocaleDateString("en-US",
  {month:"short",day:"numeric",timeZone:"UTC"});
const delta=(n:number)=>(n>0?"+":"")+n;
const project=([lon,lat]:number[])=>[(lon+96.9)*50,(43.7-lat)*67];
const outline="M"+grid.outline.map(point=>project(point).map(n=>n.toFixed(1)).join(",")).join(" ")+"Z";
const centers=grid.centers.map(project);

export default function WeatherStage({week="2024-05-12"}:{week?:string}) {
  const [rain,setRain]=useState(true);
  const w=weatherWeeks.find(row=>row.week===week);
  if (!w) return <p role="status">No matching Iowa forecast and crop reports for this week.</p>;
  const forecast=rain?w.rain:w.heat;
  const counts=summarize(forecast.labels);
  const up=rain?"Wetter":"Warmer", down=rain?"Drier":"Cooler";
  const high=rain?"#80dff8":"#ffb47f", low=rain?"#ffb47f":"#80dff8";
  const diff=w.days-w.priorDays;
  return <div>
    <h3>What did Iowa’s farmers face?</h3>
    <p>On {monthDay(w.issue)}, NOAA issued an 8–14 day outlook for {w.label}. The USDA reported
      the week’s field conditions on {monthDay(w.report)}.</p>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(min(100%, 275px), 1fr))",alignItems:"center",gap:"1.25rem"}}>
      <figure style={{margin:0,minWidth:0}}>
        <div className="cc-controls" role="group" aria-label="Iowa outlook layer">
          <button type="button" aria-pressed={rain} onClick={()=>setRain(true)}>Precipitation</button>
          <button type="button" aria-pressed={!rain} onClick={()=>setRain(false)}>Temperature</button>
        </div>
        <svg viewBox="0 0 352 238" role="img" style={{display:"block",width:"100%",maxWidth:390,margin:"auto"}}
          aria-label={`Iowa ${forecast.variable} outlook for ${w.label}. ${counts.above} above, ${counts.normal} near and ${counts.below} below normal out of 65 locations.`}>
          <path d={outline} fill="#13292c" stroke="#628685" strokeWidth="1.25"/>
          {centers.map(([x,y],i)=>{
            const level=forecast.labels[i];
            return level===0 ? <circle key={i} cx={x} cy={y} r="4" stroke="#a8c3c1" fill="none" strokeWidth="1.6"/>
              : <path key={i} d="M0,-6.4 L6,4.7 H-6 Z" transform={`translate(${x},${y}) rotate(${level>0?0:180})`}
                fill={level>0?high:low}/>;
          })}
        </svg>
        <figcaption style={{display:"flex",flexWrap:"wrap",justifyContent:"center",gap:".3rem 1rem",fontSize:13}}>
          <span style={{color:high}}>▲ {up} {counts.above}</span>
          <span>○ Near normal {counts.normal}</span>
          <span style={{color:low}}>▼ {down} {counts.below}</span>
        </figcaption>
      </figure>
      <div>
        <p className="cc-note">Each symbol shows the favored category at one of 65 grid points.
          The count measures locations. It gives no rainfall amount or share of corn acres.</p>
        <dl className="cc-stats">
          <div><dt>Suitable for fieldwork</dt><dd>{w.days.toFixed(1)} days</dd></div>
          <div><dt>Surplus topsoil moisture</dt><dd>{w.actual.surplus}%</dd></div>
          <div><dt>Iowa corn planted</dt><dd>{w.statePlanted}%</dd></div>
        </dl>
        <p>Farmers had <strong>{Math.abs(diff).toFixed(1)} {diff>0?"more":"fewer"} suitable days</strong> than
          the {w.priorDays.toFixed(1)} days recorded in the last report dated before the Friday cutoff.
          Iowa corn planting rose from {w.stateBefore}% to {w.statePlanted}% during the target week.</p>
      </div>
    </div>
    <details>
      <summary>Compare Iowa’s nine crop districts</summary>
      <p className="cc-note">USDA survey results for {w.label}. The change in corn planted is measured in percentage points.
        The state survey covers all fieldwork. Districts and NOAA grid points use different boundaries.</p>
      <div className="cc-table" tabIndex={0} role="region" aria-label="Iowa crop districts">
        <table>
          <thead><tr><th scope="col">District</th><th scope="col">Suitable days</th>
            <th scope="col">Surplus topsoil moisture</th><th scope="col">Corn planted</th><th scope="col">Weekly change</th></tr></thead>
          <tbody>{w.districts.map(d=><tr key={d.name}><th scope="row">{d.name}</th>
            <td>{d.days.toFixed(1)}</td><td>{d.surplus}%</td><td>{d.planted}%</td><td>{delta(d.gain)} pp</td></tr>)}</tbody>
        </table>
      </div>
    </details>
    <details>
      <summary>Forecast dates, evidence and limits</summary>
      <p>The Friday cutoff was {monthDay(w.cutoff)}, 2024 at 21:00 UTC. The fieldwork baseline repeats the
        {" "}<a href={w.prior.url}>USDA report dated {monthDay(w.prior.report)}</a>.
        The reports dated <a href={w.before.url}>{monthDay(w.before.report)}</a> and
        {" "}<a href={w.actual.url}>{monthDay(w.report)}</a> supplied both planting levels after the cutoff.</p>
      <p>These two previously inspected weeks illustrate timing. The original public release times and initial
        data versions remain unverified. No model predicted fieldwork days from weather, and these cases
        cannot establish a weather effect.</p>
      <p>NOAA Climate Prediction Center archives for {monthDay(w.issue)}, 2024 (ZIP) ·
        {" "}<a href={w.rain.url}>Precipitation</a> · <a href={w.heat.url}>Temperature</a>.
        Grid centers are half a degree apart within a generalized
        {" "}<a href="https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/64?f=pjson">Census Iowa boundary</a>.</p>
    </details>
  </div>;
}
