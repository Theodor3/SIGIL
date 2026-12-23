import type { Panel, Change } from '../components/ResearchDesk/holdings.ts';
import type { Report } from '../components/OptionScenarios/report';
import type { StateExposure } from '../components/PlantingMap/stateExposure';
import type { FactorPanel } from './factorComparison';

type Dataset = 'factors' | 'holdings' | 'options' | 'sites';
type DeskRow = Record<string, string | number | null>;
export type DeskArgs = [kind:Dataset, title:string, description:string, rows:DeskRow[]];

export function deskJSON([kind,title,description,rows]:DeskArgs) {
  if(!rows.length) throw Error('The selected table is empty.');
  return JSON.stringify({schema:'sigil.desk.v1',kind,title,description,rows});
}

export function holdingsTable(data:Panel, visible:Change[]=data.changes):DeskArgs {
  const [old,recent]=data.snapshots;
  return ['holdings',data.fundName,
    old.reportDate+' to '+recent.reportDate+' · cutoff '+data.asOf+'. Positive common shares only. Weights are percentages of fund NAV.',
    visible.map(c=>({Issuer:c.name,Ticker:c.ticker,Status:c.status,PriorPct:c.oldPct,CurrentPct:c.newPct,
      ChangePp:c.deltaPp,AbsolutePp:Math.abs(c.deltaPp),PriorReport:old.reportDate,CurrentReport:recent.reportDate,
      PriorAvailable:old.availableAt,CurrentAvailable:recent.availableAt,AsOf:data.asOf}))];
}

export function optionsTable(r:Report,names:Record<string,string>):DeskArgs {
  return ['options',r.label,'Hypothetical '+r.engine+' · '+r.dates+' · gross USD, before fees. '+r.description,
    r.cells.flatMap(c=>Object.entries(c.positions).map(([k,p])=>({
      Position:names[k], SpotUSD:c.spot, IVPct:c.vol, EntryUSD:r.base[k].mark, ExitUSD:p.mark,
      ChangeUSD:p.pnl, Delta:p.greeks?.delta??null, Gamma:p.greeks?.gamma??null, Theta:p.greeks?.theta??null,
      Vega:p.greeks?.vega??null, Rho:p.greeks?.rho??null
    })))];
}

export function historyTable(panel:FactorPanel & {release:string}):DeskArgs {
  return ['factors','Monthly factor returns · OSAP '+panel.release,
    'Chen and Zimmermann, Open Source Cross-Sectional Asset Pricing, CC BY 4.0. Processed with DuckDB. Monthly long-short returns in percent. Null means unavailable.',
    panel.factors.flatMap(f=>panel.dates.map((date,i)=>({
      Month:date.slice(0,7),Category:f.category,Factor:f.id,Name:f.name,ReturnPct:f.returns[i]
    })))];
}

export function sitesTable(data:StateExposure,report:{observation:string; rows:readonly {state:string;gap:number}[]},
  places:{code:string;state:string}[]):DeskArgs {
  const codes=new Map(places.map(s=>[s.state,s.code]));
  return ['sites','Corn planting · '+report.observation,
    'Sites as of '+data.asOf+'. '+data.matchedCount+' of '+data.inputCount+' matched, '+data.outsideCount+
    ' outside, '+data.ambiguousCount+' ambiguous. Share is the fraction of matched sites. Gap is in percentage points vs. 2019-23.',
    report.rows.map(({state,gap})=>{
      const code=codes.get(state)!;
      const count=data.byCode.get(code)??0;
      return {State:state,Code:code,GapPp:gap,Sites:count,Share:data.matchedCount?count/data.matchedCount:0};
    })];
}
