import type { StockIdea } from "./stockIdeas";

// The rule inputs deliberately omit outcomes and retrospective comparisons.
export function plantingSignal(r:{predicted:number; benchmark:number}) {
  return r.predicted-r.benchmark;
}
export function policySignal(action:string) {
  switch(action) {
    case "raise": return 1;
    case "cut": return -1;
    case "hold": return 0;
    default: return null;
  }
}
export function weatherAdjustment(r:{with_precip:number;calendar_only:number}) {
  return r.with_precip-r.calendar_only;
}
export function errorReduction(rows:{model:number;baseline:number;actual:number}[]) {
  if(!rows.length || rows.some(r=>![r.model,r.baseline,r.actual].every(Number.isFinite))) return null;
  const mae=(key:"model"|"baseline")=>rows.reduce((n,r)=>n+Math.abs(r[key]-r.actual),0)/rows.length;
  const baseline=mae("baseline"), model=mae("model");
  return {model,baseline,percent:baseline>0?100*(baseline-model)/baseline:null};
}

// Exclude the selected name. Never recompute on a shortlist or a filtered display.
export function sectorSpread(stock:StockIdea, universe:StockIdea[], expected:number|undefined) {
  const valid=(r:StockIdea)=>Number.isFinite(r.final_score) &&
    (r.gate_flags?.signal_evidence ?? Object.values(r.signal_scores ?? {}).some(Number.isFinite));
  const sector=stock.sector?.trim();
  if(!sector || !valid(stock) || universe.length!==expected ||
      new Set(universe.map(r=>r.ticker)).size!==expected ||
      !universe.some(r=>r.ticker===stock.ticker && r.final_score===stock.final_score && r.sector===stock.sector && valid(r))) return null;
  const peerScores=universe.filter(r=>r.sector?.trim()===sector && r.ticker!==stock.ticker && valid(r))
    .map(r=>r.final_score!).sort((a,b)=>a-b);
  const n=peerScores.length;
  if(n<3) return null;
  const median=(peerScores[Math.floor(n/2)]+peerScores[Math.floor((n-1)/2)])/2;
  return {n,median:100*median,gap:100*(stock.final_score!-median)};
}
