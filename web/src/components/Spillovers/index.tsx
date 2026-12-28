import type {ReactNode} from "react";
import { Forecast, Residuals, Tails, Network, Options } from "./charts";
import "./theme.css";

export const series = [
  {id:"MOVE-SIZE-001", label:"Move size", chart:Forecast, title:"Recent moves helped forecast size", status:"Exploratory",
    takeaway:"A simple weighted average and a regression had similar forecast errors for move size. For signed returns, the regression increased forecast error."},
  {id:"OIL-RESIDUALS-001", label:"Oil stocks", chart:Residuals, title:"Exxon and Chevron moved together", status:"Descriptive",
    takeaway:"The same-day link persisted after accounting for the market and other energy stocks. Exxon told us little about Chevron seven sessions later."},
  {id:"PEER-TAIL-001", label:"Shocks", chart:Tails, title:"Big moves followed broad shocks", status:"Sparse evidence",
    takeaway:"The historical jump in risk was large. Once the model knew the stock’s own history and SPY, the shock flag added little."},
  {id:"CUSTOMER-LINKS-001", label:"Supply chain", chart:Network, title:"Customer returns added little", status:"Low coverage",
    takeaway:"We could trace 99 links, but none of the 26 test stocks met the sales coverage threshold. Treat this as a diagnostic."},
  {id:"OPTION-SPREADS-001", label:"Options", chart:Options, title:"Spreads erased six of nine gains", status:"Pricing unresolved",
    takeaway:"Only three straddles had a closing bid above the opening ask. All three came from one issuer. These are quote comparisons."},
].map((s,i)=>({...s,no:i+52,version:"spillovers-"+(i+52)+"-v1"}));
type Entry = typeof series[number];

export function FollowUp({id,link}:{id:string;link?:(item:Entry)=>ReactNode}){
  const current=series.find(s=>s.id===id);
  if(!current)return null;
  const Chart=current.chart;
  return <section className="sp" aria-label={"Study "+current.no+" results"} data-number={current.no}>
    {link&&<nav aria-label="Related market studies">{series.map(link)}</nav>}
    <div className="sp-intro">
      <div className="sp-meta"><span>Study {current.no} &nbsp; / &nbsp; {current.status}</span>
        <span>{current.no===56?"4 events · Apr – May 2025":"690 sessions · May 2023 – Feb 2026"}</span></div>
      <h2>{current.title}</h2>
      <p>{current.takeaway}</p>
    </div>
    <Chart/>
    <footer>{current.no===56?"Quote times unverified. No fills, verified implied volatility or aligned forecasts.":"Historical review of the same period as Study 51. We need new data to confirm any result."}</footer>
  </section>;
}
