import { useState } from "react";
import { drivers, neutral, pct, signed, type Driver } from "./scenario";
import type { SimulationInput } from "./simulation";
import type { DynamicsValidation } from "./validation";

type Props = {
  input: SimulationInput;
  patch:(changes:Partial<SimulationInput>)=>void;
  estimates:DynamicsValidation;
  deltas:Driver[];
  update:(next:Driver[])=>void;
  direct:number;
  setDirect:(n:number)=>void;
  gas:boolean;
};

function Slider({label,value,change,min,max,step=1,unit=""}:{
  label:string;value:number;change:(n:number)=>void;min:number;max:number;step?:number;unit?:string
}){
  return <label className="qt-slider">
    <span className="qt-row">{label}<b>{+value.toFixed(3)}{unit}</b></span>
    <input aria-label={label} type="range" min={min} max={max} step={step} value={value}
      aria-valuetext={+value.toFixed(3)+unit} onChange={e=>change(+e.target.value)}/>
  </label>;
}

export default function Parameters({input:p,patch,estimates,deltas,update,direct,setDirect,gas}:Props){
  const [tab,setTab]=useState("Model inputs");
  const descriptions = {
    gbm:"Geometric Brownian motion uses constant volatility and independent log increments.",
    ou:"Log price reverts to an equilibrium with an exact Ornstein–Uhlenbeck transition. This model ignores drift.",
    heston:"Heston allows volatility to move with price. Variance uses daily full-truncation Euler steps.",
    merton:"Merton adds Poisson jumps with Gaussian log sizes. Compensation preserves expected growth before catalysts.",
  };
  const hasShock=p.logShock!==0;
  return <section className="qt-panel qt-settings" aria-label="Parameters">
    <div className="qt-row">
      <div className="qt-switch">{["Model inputs","Catalysts"].map(t=>
        <button type="button" key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
      {hasShock&&<span className="qt-warning">Day {p.shockStep} · {signed(Math.expm1(p.logShock)*100,2)}% shock</span>}
    </div>
    {tab==="Model inputs"?<>
      <div className="qt-params">
        <Slider label="Annual volatility" value={p.vol*100} unit="%" min={0} max={Math.max(120,Math.ceil(p.vol*100))}
          step={.1} change={n=>patch({vol:n/100})}/>
        {p.model==="ou"?<Slider label="Equilibrium" value={100*(p.meanLevel/p.spot-1)} unit="% vs start" min={-50} max={50}
          change={n=>patch({meanLevel:p.spot*(1+n/100)})}/>:
          <Slider label="Annual drift" value={p.drift*100} unit="%" min={-80} max={80} change={n=>patch({drift:n/100})}/>}
        <Slider label="Target" unit="% vs start" value={100*(p.target/p.spot-1)} min={-20} max={60} step={.5}
          change={n=>patch({target:p.spot*(1+n/100)})}/>
        <Slider label="Barrier" unit="% vs start" value={100*(p.barrier/p.spot-1)} min={-60} max={0} step={.5}
          change={n=>patch({barrier:p.spot*(1+n/100)})}/>
        <Slider label="Round-trip cost" unit=" bp" value={p.costBps} min={0} max={Math.max(200,p.costBps)}
          change={costBps=>patch({costBps})}/>
        {p.model==="ou"||p.model==="heston"?<Slider label="Reversion / year" value={p.kappa} min={0} max={30}
          step={.25} change={kappa=>patch({kappa})}/>:null}
        {p.model==="heston"&&<>
          <Slider label="Long-run volatility" value={100*p.longVol} min={0} max={Math.max(120,Math.ceil(p.longVol*100))} unit="%" change={n=>patch({longVol:n/100})}/>
          <Slider label="Vol of variance" value={p.volOfVol} min={0} max={2} step={.05} change={volOfVol=>patch({volOfVol})}/>
          <Slider label="Shock correlation" value={p.rho} min={-1} max={1} step={.05} change={rho=>patch({rho})}/>
        </>}
        {p.model==="merton"&&<>
          <Slider label="Jumps / year" value={p.jumpRate} min={0} max={24} step={.5} change={jumpRate=>patch({jumpRate})}/>
          <Slider label="Mean log jump" value={100*p.jumpMean} min={-30} max={30} unit="%" change={n=>patch({jumpMean:n/100})}/>
          <Slider label="Log jump deviation" value={100*p.jumpVol} min={0} max={40} unit="%" change={n=>patch({jumpVol:n/100})}/>
        </>}
      </div>
      <p>{descriptions[p.model]}</p>
      {estimates.vol63!==null?<div className="qt-calibrate">
        <span>{estimates.regime} volatility</span>
        {([["63 sessions",estimates.vol63],["EWMA",estimates.ewmaVol]] as const).map(([title,v])=>
          v!==null&&<button type="button" key={title} disabled={v>3} onClick={()=>patch({vol:v})}>Use {title} · {pct(v)}</button>)}
      </div>:<p className="qt-warning">The EQT scenario starts at the April 22 close. Starting volatility of 42% is illustrative.</p>}
    </>:<>
      <div className="qt-params">
        <Slider label="Shock session" value={p.shockStep} min={1} max={p.sessions} change={shockStep=>patch({shockStep})}/>
        <Slider label="Direct log shock" value={direct} min={-25} max={25} unit="%" change={setDirect}/>
      </div>
      {gas&&<><h3>Gas producer sensitivities</h3>
        <p>Set the surprise on the left and its assumed log-price effect per unit on the right. Effects add on the chosen day. Correlated drivers can double count the same news.</p>
        {drivers.map((driver,i)=>{
          const d=deltas[i];
          const change=(patch:Partial<Driver>)=>update(deltas.map((entry,j)=>j===i?{...entry,...patch}:entry));
          return <div className="qt-params" key={driver.name}>
            <Slider label={driver.name} value={d.value} min={driver.min} max={driver.max} step={driver.step}
              unit={driver.unit} change={value=>change({value})}/>
            <Slider label={"Effect per "+driver.scale+driver.unit} value={d.beta} min={-4} max={4} step={.25} unit="%" change={beta=>change({beta})}/>
          </div>;
        })}</>}
      <div className="qt-row"><p>Assumed price effect · {signed(Math.expm1(p.logShock)*100,2)}%</p>
        <button type="button" onClick={()=>{update(neutral());setDirect(0)}}>Clear shocks</button></div>
    </>}
  </section>;
}
