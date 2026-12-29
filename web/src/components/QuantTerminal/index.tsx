import { useEffect, useMemo, useRef, useState } from "react";
import PathsWorker from "./paths.worker?worker&inline";
import { assets } from "./instruments";
import { validateDynamics } from "./validation";
import { combinedShock, initialInput, modelNames, neutral, price, readDaily, type Instrument } from "./scenario";
import type { Model, SimulationInput, SimulationResult } from "./simulation";
import Distribution, { type Run } from "./Distribution";
import OrderBook, { type SweepCost } from "./OrderBook";
import EqtSpreads from "./EqtSpreads";
import Parameters from "./Parameters";
import Validation from "./ValidationPanel";
import StrategyBlend from "./StrategyBlend";
import RankReplay from "./RankingPanel";
import EquityLab from "./EquityLab";
import { downloadJson } from "./download";
import "./terminal.css";
import "./research.css";

const groups = [...new Set(assets.map(a=>a.group))];
const models = Object.keys(modelNames) as Model[];
const endDate = (a:Instrument) => a.dates[a.dates.length-1];

function useSimulation(input: SimulationInput){
  const [run,setRun]=useState<Run|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let worker: Worker|undefined;
    setError("");
    const timer=setTimeout(()=>{
      try {
        worker=new PathsWorker();
        worker.onmessage=({data}:{data:{result?:SimulationResult;error?:string}})=>{
          if(data.result)setRun({input,result:data.result});
          else setError(data.error||"Simulation failed.");
          worker?.terminate();
        };
        worker.onerror=()=>setError("The simulation worker is unavailable. Check your browser’s worker settings.");
        worker.postMessage(input);
      }catch{setError("Cannot start the local simulation worker.")}
    },80);
    return ()=>{clearTimeout(timer);worker?.terminate()};
  },[input]);
  return {run,error,busy:!error&&run?.input!==input};
}

function Desk({asset,choose}:{asset:Instrument;choose:(s:Instrument)=>void}){
  const desk=useRef<HTMLDivElement>(null);
  const [base,setBase]=useState(()=>initialInput(asset));
  const [deltas,update]=useState(neutral);
  const [direct,setDirect]=useState(0);
  const [pin,setPin]=useState<Run|null>(null);
  const [copy,setCopy]=useState<SweepCost|null>(null);
  const [expired,setExpired]=useState(false);
  const costNote=copy?"Copied "+copy.bps+" bp · "+copy.source+" · event "+copy.event+" · "+copy.size+" shares":
    expired?"Quote changed. Restored "+base.costBps+" bp manual cost.":"";
  const input=useMemo(()=>({...base,costBps:copy?.bps??base.costBps,logShock:combinedShock(deltas,direct)}),[base,copy,deltas,direct]);
  const {run,busy,error}=useSimulation(input);
  const estimates=useMemo(()=>validateDynamics(asset.dates,asset.closes,input.sessions,input.costBps),
    [asset,input.sessions,input.costBps]);
  function patch(changes:Partial<SimulationInput>){
    if(changes.costBps!==undefined){setCopy(null);setExpired(false)}
    if(changes.sessions!==undefined){
      setPin(null);changes.shockStep=Math.min(input.shockStep,changes.sessions);
    }
    setBase(prev=>({...prev,...changes}));
  }
  function reset(){
    setBase(initialInput(asset));update(neutral());setDirect(0);setPin(null);setCopy(null);setExpired(false);
  }
  function exportRun() {
    if(!run||busy||error)return;
    downloadJson("sigil-quant-run.json", {
      schema:"sigil.quant.v1",savedAt:new Date().toISOString(),paperOnly:true,
      instrument:{id:asset.id,source:asset.source,through:endDate(asset),observations:asset.dates.length,indexed:!!asset.indexed},
      units:"252 sessions/year, decimal returns, log shock, round-trip cost in bp of spot",
      estimates:{vol63:estimates.vol63,ewmaVol:estimates.ewmaVol,regime:estimates.regime},
      directLogPercent:direct,gasAssumptions:asset.id==="EQT"?deltas:undefined,copiedCost:copy,
      run,pin,
    });
  }
  const jump=(selector:string)=>{
    const section=desk.current?.querySelector<HTMLElement>(selector);
    if(section){section.tabIndex=-1;section.focus({preventScroll:true});section.scrollIntoView({block:"start"})}
  };
  return <div ref={desk}>
    <div className="qt-jump" role="group" aria-label="Terminal sections">
      <button type="button" onClick={()=>jump(".qt-dist")}>Simulation</button>
      <button type="button" onClick={()=>jump(".qt-equities")}>Equities &amp; volatility</button>
      <button type="button" onClick={()=>jump(".qt-settings")}>Inputs &amp; catalysts</button>
      <button type="button" onClick={()=>jump(".qt-book")}>Order book</button>
      <button type="button" onClick={()=>jump(".qt-pressure-study")}>Pressure study</button>
      {asset.id==="EQT"&&<button type="button" onClick={()=>jump(".qt-eqt")}>EQT option spreads</button>}
      <button type="button" onClick={()=>jump(".qv")}>Walk-forward scores</button>
      <button type="button" onClick={()=>jump(".qt-challenge")}>Model comparison</button>
      <button type="button" onClick={()=>jump(".qt-blend")}>Strategy mix</button>
      <button type="button" onClick={()=>jump(".qt-rank-replay")}>Saved rankings</button>
    </div>
    <div className="qt-toolbar">
      <div className="qt-switch" role="group" aria-label="Stochastic model">{models.map(m=>
        <button type="button" key={m} aria-pressed={input.model===m} onClick={()=>patch({model:m})}>{modelNames[m]}</button>
      )}</div>
      <label><span>Horizon</span><select aria-label="Horizon" value={input.sessions}
        onChange={e=>patch({sessions:+e.target.value})}>{[5,10,20,30,60].map(n=><option key={n} value={n}>{n} sessions</option>)}</select></label>
      <label><span>Paths</span><select aria-label="Simulation paths" value={input.paths}
        onChange={e=>patch({paths:+e.target.value})}><option value={10000}>10,000</option><option value={100000}>100,000</option></select></label>
      <button type="button" title="Change random seed" onClick={()=>patch({seed:(input.seed+1)>>>0})}>Seed {input.seed} ↻</button>
      <button type="button" onClick={reset}>Reset</button>
      <button type="button" className="qt-export" disabled={busy||!!error} onClick={exportRun}>Export JSON ↓</button>
    </div>
    <div className="qt-grid">
      <div className="qt-left">
        <section className="qt-panel qt-dist" aria-label="Stochastic dynamics" aria-busy={busy}>
          <div className="qt-row">
            <h2>Stochastic dynamics</h2>
            <button type="button" disabled={busy||!!error} onClick={()=>setPin(pin?null:run)}>{pin?"Unpin run":"Pin to compare"}</button>
          </div>
          <div className="qt-status" role="status">
            {error?<span role="alert">{error}</span>:busy?(run?"Recalculating · previous run shown":"Simulating…"):input.sessions+" sessions · "+modelNames[input.model]+" · "+(input.vol*100).toFixed(1)+"% annual vol"}
            {estimates.vol63===null||estimates.vol63>3?<span className="qt-warning"> · Assumed volatility</span>:null}
            {copy&&<span> · Copied cost</span>}
          </div>
          {run&&!error?<div className={busy?"qt-busy":""}><Distribution run={run} pin={pin} indexed={!!asset.indexed}/></div>:
            !error&&<div className="qt-loading"/>}
        </section>
        <Parameters {...{input,patch,estimates,deltas,update,direct,setDirect}} gas={asset.id==="EQT"}/>
      </div>
      <OrderBook spot={asset.indexed?100:input.spot} note={costNote}
        expire={()=>{if(copy){setCopy(null);setExpired(true)}}}
        apply={cost=>{setCopy(cost);setExpired(false)}}/>
    </div>
    <EquityLab asset={asset} choose={choose} applyVol={vol=>{
      patch({sessions:5,vol,longVol:vol});jump(".qt-dist");
    }}/>
    {asset.id==="EQT"&&<EqtSpreads/>}
    <Validation asset={asset} sessions={input.sessions} costBps={input.costBps}/>
    <StrategyBlend/>
    <RankReplay/>
  </div>;
}

export default function QuantTerminal({initialId}:{initialId?:string}){
  const [asset,setAsset]=useState(()=>assets.find(a=>a.id===initialId)??assets[0]);
  const [local,setLocal]=useState<Instrument|null>(null);
  const [error,setError]=useState("");
  const [fileVersion,setFileVersion]=useState(0);
  const upload=useRef(0);
  async function load(file:File){
    const id=++upload.current;
    try{
      if(file.size>1_000_000)throw Error("Use at most 1 MB of daily closes.");
      const data=readDaily(await file.text());
      if(id!==upload.current)return;
      setFileVersion(id);setLocal(data);setAsset(data);setError("");
    }catch(e){if(id===upload.current)setError(e instanceof Error?e.message:"Cannot read file.")}
  }
  return <div className="qt">
    <div className="qt-row qt-title">
      <div><div className="qt-label">Sigil &nbsp; / &nbsp; Paper research</div><h1>Quant terminal</h1></div>
      <div className="qt-title-controls">
        <select aria-label="Instrument" value={asset.id} onChange={e=>{
          upload.current++;
          setAsset(assets.find(a=>a.id===e.target.value)??local??assets[0]);setError("");
        }}>
          {local&&<option value="local">Imported closes</option>}
          {groups.map(group=><optgroup key={group} label={group}>{assets.filter(a=>a.group===group).map(a=>
            <option key={a.id} value={a.id}>{a.ticker} · {a.name}{a.indexed?" (index)":""}</option>)}</optgroup>)}
        </select>
        <strong>{price(asset.closes[asset.closes.length-1],asset.indexed)}{asset.indexed?" pts":""}</strong>
      </div>
    </div>
    <div className="qt-row qt-source"><span>{asset.source} · {endDate(asset)} · {asset.indexed?"Index units":"USD"} · No live feed</span>
      <details><summary>Import closes</summary>
        <p>Use a local CSV with <code>date,close</code>, ascending YYYY-MM-DD dates and 64–10,000 USD closes. Each row counts as a session. Changing instrument resets the workspace.</p>
        <input type="file" aria-label="Import closes" accept=".csv,text/csv" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void load(file);
        }}/>
        {error&&<p role="alert">{error} Current instrument retained.</p>}
      </details>
    </div>
    <Desk key={asset.id+":"+fileVersion} asset={asset} choose={item=>{
      upload.current++;setAsset(item);setError("");
      requestAnimationFrame(()=>document.querySelector(".qt-equities")?.scrollIntoView({block:"start"}));
    }}/>
    <details className="qt-about"><summary>Assumptions &amp; sources</summary>
      <p>Research behind the tests includes <a href="https://arxiv.org/abs/1011.6402">Cont, Kukanov and Stoikov on order flow</a>, <a href="https://arxiv.org/abs/1512.03492">Gould and Bonart on queue imbalance</a>, and <a href="https://stat.uw.edu/research/tech-reports/strictly-proper-scoring-rules-prediction-and-estimation-revised">Gneiting and Raftery on scoring forecasts</a>. The strategy comparison explores a question raised by <a href="https://www.nber.org/papers/w22208">Moreira and Muir</a> and <a href="https://doi.org/10.1016/j.jfineco.2020.04.015">Cederburg and colleagues</a>. Does adjusting exposure to volatility still help using only past observations? Sigil uses its own rules and samples throughout.</p>
      <p>Paths start at the last observation and use 252 sessions per year. Profit means a terminal price above the starting price plus a single round-trip cost on that price. A target is tested at expiry only. A barrier includes the starting price and every simulated close. Each band is a pointwise percentile range. The ten traces are individual paths.</p>
      <p>When available, the starting volatility is the sample standard deviation of 63 log returns, annualized. An estimate above 300% falls back to 42%. Drift starts at zero. All other parameters and sensitivities are illustrative. Historical validation evaluates only its named baselines. The synthetic book is independent of the paths. Indexed series use a separate $100 example book.</p>
      <p>The EQT catalyst uses the April 22, 2025 close extracted from <a href="https://www.dolthub.com/repositories/post-no-preference/stocks">post-no-preference/stocks</a> at revision 6stha3m82670t8k9rgu5uovt06vc36gc, reformatted under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Equity and ETF histories use Yahoo adjusted closes. Other market series use Sigil's IEX, ECB or Yahoo snapshot normalized to 100. Adjusted data can be revised.</p>
    </details>
  </div>;
}
