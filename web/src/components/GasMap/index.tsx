import { Link, useSearchParams } from "react-router-dom";
import { category, dates, deliveries, heating, layers, readWeek, regionOf, regionsUrl,
  sign, sources, states, weekEnds, type Layer } from "./demand";
import { storageRegions, regionSources, storageNotes } from "./storage";
import { producerMatches } from "./producers";
import ProducerStage from "./ProducerStage";
import StateMap from "./StateMap";
import Plot from "../ReplayChart";
import "./gas.css";

const day=(iso:string)=>(iso.slice(5,7)==="02"?"Feb ":"Jan ")+Number(iso.slice(-2));
const period=(end:string)=>"Jan "+(Number(end.slice(-2))-6)+"–"+end.slice(-2);
const difference=(amount:number)=>amount===0?"In line":Math.abs(amount)+" Bcf "+(amount>0?"more":"less");
const areas:Record<string,string>={"FL PNHDL":"Panhandle","FL PENIN":"Peninsula",
  "NRN CALIF":"North","SRN CALIF":"South","W MONTANA":"West","E MONTANA":"East"};
const representative={East:"PA",Midwest:"IL",Mountain:"UT",Pacific:"CA","South Central":"TX"};
type Week=NonNullable<ReturnType<typeof readWeek>>;

function Storage({snap:{s},code,pick}:{snap:Week;code:string;pick:(state:string)=>void}) {
  const draw=-s.national.change;
  const largest=Math.max(...storageRegions.map(r=>-s.regions[r].change));
  const extra=draw+s.normalChange;
  return <section className="gm-card" id="gas-storage">
    <div className="gm-eyebrow">Storage · Reported {day(s.release)}</div>
    <h3>How much was unexpected?</h3>
    <p>The Lower 48 drew <b>{draw} Bcf</b>. The five-year average was {-s.normalChange} Bcf{extra!==0 && <>, a difference of {extra} Bcf</>}.
      {s.expected!==null && s.surprise!==null
        ? <> The pre-report estimate was <b>{-s.expected} Bcf</b>, so the draw came in <b>{s.surprise===0?"in line":difference(-s.surprise)}</b>{s.surprise!==0?" than expected":""}.</>
        : " A dated estimate is unavailable."}</p>
    <p className="gm-note">Estimate · <a href={s.expectationSource} target="_blank" rel="noreferrer">{day(s.expectationDate)} · {s.expectationLabel}</a></p>
    <div className="gm-bars">
      <div><span>Region</span><span>Draw</span><span>Left</span></div>
      {storageRegions.map(name=>{
        const row=s.regions[name];
        return <button key={name} type="button" aria-pressed={regionOf(code)===name}
          title={"View "+representative[name]+" in the "+name+" region"}
          onClick={()=>pick(representative[name])}>
          <span>{name}</span><span><i style={{width:100*(-row.change)/largest+"%"}}/>{-row.change}</span>
          <span>{row.stock}</span>
        </button>;
      })}
    </div>
    <p className="gm-note">Billion cubic feet (Bcf) · {s.national.stock.toLocaleString("en-US")} Bcf left nationally.
      Pick a region to see an example state. The estimate covers the Lower 48.</p>
  </section>;
}

function Reports({week,choose}:{week:string;choose:(date:string)=>void}) {
  return <section className="gm-card gm-reports">
    <div className="gm-eyebrow">Lower 48 · Three reports</div>
    <h3>Which week surprised analysts most?</h3>
    <p>January 24 had the largest draw. January 17 missed its estimate by the most.
      Select a week to update the map and charts.</p>
    <div className="gm-table" role="region" aria-label="Weekly US comparison" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Week ending</th><th scope="col">Gas-weighted HDD</th>
          <th scope="col">5-year draw</th><th scope="col">Estimate</th>
          <th scope="col">Actual draw</th><th scope="col">Surprise</th></tr></thead>
        <tbody>{weekEnds.map(date=>{
          const reading=readWeek(date);
          if (!reading) return <tr key={date}><th scope="row">{day(date)}</th><td colSpan={5}>Unavailable</td></tr>;
          const {gas,s}=reading;
          return <tr key={date} className={week===date?"gm-current":""}>
            <th scope="row"><button type="button" aria-pressed={week===date}
              onClick={()=>choose(date)}>{day(date)}</button></th>
            <td>{gas.actual}</td><td>{-s.normalChange} Bcf</td>
            <td>{s.expected===null?"Unavailable":-s.expected+" Bcf"}</td><td>{-s.national.change} Bcf</td>
            <td>{s.surprise===null?"Unavailable":difference(-s.surprise)}</td></tr>;
        })}</tbody>
      </table>
    </div>
    <p className="gm-note">Estimates come from separate publications and can differ from other surveys.
      For January 17 we use the midpoint of a 240–244 Bcf range. The five-year draw is a historical reference.</p>
  </section>;
}

function Method({snap:{w,s},credits}:{snap:Week;credits:string}) {
  const link=(url:string,name:string)=><a href={url} target="_blank" rel="noreferrer">{name}</a>;
  return <details className="gm-card">
    <summary>Data sources, dates and limitations</summary>
    <p><b>Forecast</b> · {link(w.source,"NOAA 8–14 day bulletin")} issued {day(w.issued)}, 2025 at 3 pm ET for {period(w.week)}.
      Categories show the favored temperature range relative to 1991–2020. NOAA rated confidence in the overall
      outlook {w.confidence} out of 5. That rating gives no probability for an individual state.</p>
    <p><b>Heating need</b> · {link("https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/cdus/degree_days/","NOAA degree days")}.
      We sum daily values Saturday through Friday. For each day we compare 2025 with the same date in 2015–24.
      The shorter baseline and weighting differ from the outlook, so this comparison cannot score the forecast.
      State values use population weights. The Lower 48 uses utility gas customers.</p>
    <details><summary>Daily weather files · 2015–2025</summary>
      {sources.filter(f=>f.url.includes("StatesCONUS")).map(f=>{
        const year=f.url.split("/").slice(-2)[0];
        const utility=sources.find(g=>g.url.includes("/"+year+"/UtilityGas."))!;
        return <p key={year}>{year} · {link(f.url,"States")} · {link(utility.url,"Utility gas")}</p>;
      })}
    </details>
    <p><b>Gas use</b> · EIA Natural Gas Monthly, November 2026 issue, January 2025 column.
      We added {link("https://www.eia.gov/naturalgas/monthly/pdf/table_14.pdf","residential")} and{" "}
      {link("https://www.eia.gov/naturalgas/monthly/pdf/table_15.pdf","commercial")} deliveries, then divided million cubic feet by 1,000.
      The linked tables roll forward. These revised volumes include other uses such as cooking and exclude industrial and power generation demand.</p>
    <p><b>Storage</b> · EIA {link(s.source,"Lower 48 stocks")} and {link(regionsUrl,"regional definitions")}.
      {storageRegions.map(r=><span key={r}> {link(regionSources[r],r)}.</span>)} The draw is the week-to-week decrease in working gas.
      Friday morning inventories and full-day weather windows have different cutoffs. Rounding can make regional totals differ.
      Stock changes include supply, other uses and possible {link(storageNotes,"reclassifications")}.</p>
    <p><b>Surprise</b> · {link(s.expectationSource,"Estimate")} on {day(s.expectationDate)},
      {" "}{link(s.releaseSource,"release coverage")} for {day(s.release)} and {link(s.normalSource,"five-year comparison")}.
      Sources differ across weeks. January 17 uses the midpoint of a published range. Dates come from publications.
      Historical records can change and we cannot verify when a trader first saw them.</p>
    <p>Company releases and filings appear above. Footprints show production locations. The map does not track individual shipments.
      {" "}<a href={credits} download="map-credits.txt">Map credits</a></p>
  </details>;
}

export default function GasMap({credits="/research/corn-planting/licenses.txt"}:{credits?:string}) {
  const [params,setParams]=useSearchParams();
  const active=states.find(st=>st.code===params.get("state"))??states.find(st=>st.code==="PA")!;
  const week=weekEnds.find(date=>date===params.get("week"))??weekEnds[1];
  const key=params.get("layer")??"";
  const layer:Layer=Object.prototype.hasOwnProperty.call(layers,key)?key as Layer:"heating";
  const ticker=params.get("ticker")??"";
  function update(values:Record<string,string>) {
    const keep=ticker && (!values.state || values.state===active.code);
    setParams({week,state:active.code,layer,...(keep?{ticker}:{}),...values},{replace:true,preventScrollReset:true});
  }
  const snap=readWeek(week);
  if (!snap) return <article className="gm"><Link to="/experiments">All studies</Link>
    <h1>Natural gas map</h1><p>Incomplete records for {period(week)}. The comparison is unavailable.</p></article>;
  const {w,s,gas}=snap;
  const {code,state}=active;
  const h=heating(code,week)!, d=deliveries(code)!;
  const region=regionOf(code)!, draw=-s.regions[region].change;
  const tickers=producerMatches(code).map(p=>p.ticker);
  const end=dates.indexOf(week)+1;
  const pick=(state:string)=>update({state});
  return <article className="gm">
    <div className="gm-eyebrow"><Link to="/experiments">← All studies</Link> · January 2025 · Retrospective</div>
    <div className="gm-top">
      <h1>Natural gas map</h1>
      <div className="gm-controls" role="group" aria-label="Weather and storage week">
        {weekEnds.map(date=><button type="button" key={date} aria-pressed={week===date}
          onClick={()=>update({week:date})}>{period(date)}</button>)}
      </div>
    </div>
    <p className="gm-intro">Pick a state to compare the forecast with heating demand, gas drawn from storage and producer earnings.</p>
    <dl className="gm-stats gm-national" aria-label="Lower 48 weekly readings" aria-live="polite">
      <div><dt>Lower 48 heating</dt><dd>{gas.actual} HDD</dd><dt>Gas customers · avg {gas.typical}</dt></div>
      <div><dt>Expected draw</dt><dd>{s.expected!==null?-s.expected+" Bcf":"Unavailable"}</dd>
        <dt>{day(s.expectationDate)} · {week===weekEnds[0]?"Range midpoint":"Estimate"}</dt></div>
      <div><dt>Actual draw</dt><dd>{-s.national.change} Bcf</dd><dt>{day(s.release)} · EIA report</dt></div>
      <div><dt>Storage surprise</dt><dd>{s.surprise!==null?difference(-s.surprise):"Unavailable"}</dd><dt>vs expected draw</dt></div>
    </dl>
    <div className="gm-stage gm-card">
      <StateMap active={active} pick={pick} layer={layer} change={layer=>update({layer})} snap={snap}/>
      <section className="gm-state" aria-label="State details">
        <label className="gm-eyebrow" htmlFor="gas-place">Selected state</label>
        <select id="gas-place" value={code} onChange={e=>pick(e.target.value)}>
          {states.map(st=><option key={st.code} value={st.code}>{st.state}</option>)}
        </select>
        <ol>
          <li className={layer==="forecast"?"gm-lit":""}><small>{day(w.issued)} · NOAA forecast</small>
            <b>{category[w.states[code]]}</b>
            <span>{w.states[code]==="mixed"?w.regions[code].map(r=>(areas[r.name]??r.name)+" "+category[r.temperature].toLowerCase()).join(" · ")
              :"Temperatures for "+period(week)}</span></li>
          <li className={layer==="heating"?"gm-lit":""}><small>{period(week)} · Heating need</small>
            <b>{h.actual} HDD</b><span>{sign(h.gap,1)} vs {h.typical} ten-year average</span></li>
          <li className={layer==="deliveries"?"gm-lit":""}><small>Full January · Gas delivered</small>
            <b>{d.total.toFixed(1)} Bcf</b><span>{d.residential.toFixed(1)} residential · {d.commercial.toFixed(1)} commercial</span></li>
          <li className={layer==="storage"?"gm-lit":""}><small>{day(s.release)} · {region} storage</small>
            <b>{draw} Bcf drawn</b><span>Entire region · week ending {day(week)}</span></li>
          <li className={layer==="producers"?"gm-lit":""}><small>Q1 2025 · Producer earnings</small>
            <a href="#gas-earnings" onClick={e=>{
              e.preventDefault();
              document.getElementById("gas-earnings")?.focus();
            }}>{tickers.length?tickers.join(" + "):"Compare four producers"} ↓</a>
            <span>{tickers.length?"Operations in "+state:"No local match in this sample"}</span></li>
        </ol>
        {tickers.length>0 && <div className="gm-replay">{tickers.map(t=>
          <Link key={t} to={`/experiments/catalyst?state=${code}&ticker=${t}&week=${week}`}>Compare {t} scenarios →</Link>
        )}</div>}
      </section>
    </div>
    <div className="gm-pair">
      <section className="gm-card">
        <div className="gm-eyebrow">{state} · {period(week)}</div>
        <h3>How much heat was needed?</h3>
        <p>A day averaging 45°F adds 20 heating degree days (HDD), the gap below 65°F.
          More HDD usually means more heating. Actual gas use also depends on fuel choice and efficiency.</p>
        <Plot key={code+week} dates={dates.slice(end-7,end).map(day)}
          series={[{name:code+" 2025",values:h.series.slice(end-7,end)},
            {name:"2015–24 mean",values:h.reference.slice(end-7,end)}]}
          unit=" HDD" description={state+" daily heating degree days for "+period(week)}/>
      </section>
      <Storage snap={snap} code={code} pick={state=>update({state,layer:"storage"})}/>
    </div>
    <Reports week={week} choose={date=>update({week:date})}/>
    <section id="gas-earnings" className="gm-card" tabIndex={-1}>
      <div className="gm-eyebrow">{state} · Quarterly results</div>
      <ProducerStage state={code} region={region} ticker={ticker} week={week} onSelect={ticker=>update({ticker})}/>
    </section>
    <Method snap={snap} credits={credits}/>
    <p className="gm-note">Historical research only. This replay does not change rankings or trigger trades.</p>
  </article>;
}
