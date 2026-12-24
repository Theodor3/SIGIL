import { Link, useSearchParams } from "react-router-dom";
import { defaultWeek, matchCase, stages, type Stage } from "./chain";
import { weatherWeeks } from "./weather";
import { marketEvents } from "./market";
import WeatherStage from "./WeatherStage";
import MarketStage from "./MarketStage";
import CompanyStage from "./CompanyStage";
import "./chain.css";

const shortDate = (iso:string) => new Date(iso.slice(0,10)+"T00:00Z").toLocaleDateString("en-US",
  {month:"short",day:"numeric",timeZone:"UTC"});
const signed = (n:number, digits=0) => (n>0?"+":"")+n.toFixed(digits);
const names = {weather:"Iowa weather", market:"Planting & prices", companies:"Company costs"};
const labels = {weather:"Iowa · NOAA and USDA", market:"18 states · USDA and CORN", companies:"Independent scenario · FY2023 filings"};

function PlantingBars({week}:{week:string}) {
  const match = matchCase(week);
  if (!match) return null;
  const {weather:w,event:e}=match;
  return <div className="cc-progress">
    <h3>How much of the crop was in the ground?</h3>
    <p>Share of corn acres planted through {shortDate(week)}. The striped part shows the latest week’s progress.</p>
    {([["Iowa",w.stateBefore,w.statePlanted],["18 states",w.nationalBefore,w.nationalPlanted]] as const)
      .map(([label,prior,current])=><div key={label} className="cc-bar">
        <span>{label}</span>
        <span className="cc-track" aria-hidden="true">
          <span style={{width:prior+"%"}}/><span style={{width:(current-prior)+"%"}}/>
        </span>
        <b>{prior}% → {current}%</b>
      </div>)}
    <p className="cc-note">The 18-state total includes Iowa. Sigil’s forecast of {e.predicted}% covers the 18 states together.</p>
  </div>;
}

export default function CornChain() {
  const [params,setParams]=useSearchParams();
  const week=params.get("week")??defaultWeek;
  const stage=stages.find(s=>s===params.get("stage"))??"weather";
  const select=(key:"week"|"stage",value:string)=>{
    const next=new URLSearchParams(params);
    next.set(key,value);
    setParams(next,{replace:true,preventScrollReset:true});
  };
  const match=matchCase(week);
  const back=<Link to="/experiments">← All studies</Link>;
  if (!match) return <section className="cc">{back}
    <h1>From Iowa weather to feed costs</h1>
    <p role="status">No exact match for this week across the Iowa observations, USDA release and fund dates.</p>
    <div className="cc-controls">{weatherWeeks.filter(w=>matchCase(w.week)).map(w=>
      <button key={w.week} onClick={()=>select("week",w.week)}>{w.label}</button>)}</div>
  </section>;
  const {weather:w,event:e}=match;
  const detail:Record<Stage,[string,string]>={
    weather:[w.days.toFixed(1)+" days","Suitable for fieldwork"],
    market:[signed(e.surprise)+" pp","Planted vs forecast"],
    companies:["3 filings","Test a feed price change"]
  };
  return <article className="cc">
    <header>
      <div className="cc-meta">{back}<span>Historical study · May 2024</span></div>
      <h1>From Iowa weather to feed costs</h1>
      <p className="cc-intro">Did wet weather slow planting? Did the corn fund rise when farmers fell behind?
        Explore two Iowa weeks, then check the market pattern across {marketEvents.length} reports.</p>
    </header>
    <div className="cc-week cc-controls" role="group" aria-label="Planting week in May 2024">
      <span>Week in the field</span>
      {weatherWeeks.map(row=><button type="button" key={row.week} aria-pressed={row.week===week}
        onClick={()=>select("week",row.week)}>{row.label.split(",")[0]}</button>)}
    </div>
    <section className="cc-hero" aria-label="Selected week">
      <ol className="cc-timeline" aria-label="Observation and report dates">
        <li><time dateTime={w.issue}>{shortDate(w.issue)}</time><span>Iowa outlook</span><b>{w.outlook}</b></li>
        <li><time dateTime={w.week}>{shortDate(w.week)}</time><span>Week ending</span><b>{w.statePlanted}% planted in Iowa</b></li>
        <li><time dateTime={w.report}>{shortDate(w.report)}</time><span>USDA report</span><b>{e.actual}% in 18 states</b></li>
        <li><time dateTime={e.entry}>{shortDate(e.entry)}–{e.exit.slice(-2)}</time><span>CORN fund · gross</span>
          <b className={e.CORN<0?"cc-loss":"cc-gain"}>{signed(e.CORN/100,2)}%</b></li>
      </ol>
      <p aria-live="polite" className="cc-readout">The 18-state report came in <strong>{Math.abs(e.surprise)} percentage points {e.slow?"below":"above"}</strong> Sigil’s forecast.
        {" "}{e.slow?"The rule entered at the next close.":"The rule stayed in cash."} The fund {e.CORN<0?"fell":"rose"} over the next three sessions after that close.</p>
    </section>
    <div role="group" aria-label="Inspect evidence" className="cc-switch">
      {stages.map((key,i)=><button key={key} type="button" onClick={()=>select("stage",key)}
        aria-pressed={stage===key} aria-label={names[key]} aria-controls={"cc-"+key}>
        <span className="cc-part"><span>0{i+1}</span> {names[key]}</span>
        <b>{detail[key][0]}</b><span>{detail[key][1]}</span>
      </button>)}
    </div>
    <p className="cc-note">The dates line up, but Iowa weather alone cannot explain national planting or fund returns.
      The company calculator uses separate price assumptions.</p>
    {stages.map(key=><section className="cc-section" key={key} id={"cc-"+key} hidden={key!==stage} aria-label={names[key]}>
      <h2>{labels[key]}</h2>
      {key==="weather" ? <><WeatherStage week={week}/><PlantingBars week={week} /></> :
        key==="market" ? <MarketStage week={week}/> : <CompanyStage/>}
    </section>)}
    <aside className="cc-limit">
      <h2>Where the evidence stops</h2>
      <p>Original publication times are unverified. These two weeks were already examined. This replay cannot establish a prediction someone could have made at the time. It leaves stock scores and trading unchanged.</p>
      <details>
        <summary>What would make weather useful?</summary>
        <p>Freeze the Friday forecast before each growing week and save when each input first arrived. Predict Iowa fieldwork days using prior reports and seasonal averages, then add the weather outlook. Compare the two forecasts on the same weeks in unseen years.</p>
        <p>Keep the simpler forecast if the new one fails to reduce average absolute error across seasons. A company test also needs local purchase prices, hedges, selling prices and dated stock returns.</p>
      </details>
      <nav aria-label="Related research">
        <Link to="/experiments/CROP-SPATIAL-ALIGNMENT-001?focus=planting-map">18-state planting map</Link>
        <Link to="/experiments/replay/corn">Corn replay</Link>
        <Link to="/experiments/research-signals">Research signals</Link>
      </nav>
    </aside>
  </article>;
}
