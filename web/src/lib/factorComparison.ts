export type EquityPoint = {date: string; strategy: number; benchmark: number};
export type Factor = {id:string; name:string; category:string; authors:string; year:number; returns:(number|null)[]};
export type FactorPanel = {model:string; dates:string[]; factors:Factor[]};
export type Mode = 'trend' | 'fixed' | 'gap';
export type Month = {date:string; trend:number; fixed:number; gap:number};
export type Match = {factor:Factor; r:number|null; points:{date:string; value:number; reference:number}[]};
export const minMonths = 24;

function month(day:string) {
  const stamp = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(+stamp) || stamp.toISOString().slice(0,10) !== day) throw Error('Invalid session date');
  return stamp.getUTCFullYear() * 12 + stamp.getUTCMonth();
}

export function monthlyReturns(equity: readonly EquityPoint[]): Month[] {
  const months:Month[] = [];
  let prev:EquityPoint|undefined;
  for (let i=0; i<equity.length; i++) {
    const row=equity[i], next=equity[i+1];
    const m=month(row.date);
    if (![row.strategy,row.benchmark].every(v=>Number.isFinite(v) && v>0) || (next && next.date<=row.date))
      throw Error('Wealth values must be positive and dates strictly increasing.');
    if (!next || month(next.date)===m) continue;
    if (month(next.date)!==m+1) { prev=undefined; continue; }
    if (prev && month(prev.date)===m-1) {
      const trend=100*(row.strategy/prev.strategy-1), fixed=100*(row.benchmark/prev.benchmark-1);
      months.push({date:row.date,trend,fixed,gap:trend-fixed});
    }
    prev=row;
  }
  return months;
}

export function correlation(rows:Match['points']) {
  if (rows.length<minMonths) return null;
  const x=rows.reduce((s,p)=>s+p.value,0)/rows.length;
  const y=rows.reduce((s,p)=>s+p.reference,0)/rows.length;
  let xx=0,yy=0,xy=0;
  for (const p of rows) {
    const a=p.value-x,b=p.reference-y;
    xx+=a*a; yy+=b*b; xy+=a*b;
  }
  const r=xy/Math.sqrt(xx*yy);
  return Number.isFinite(r) ? Math.min(1,Math.max(-1,r)) : null;
}

export function compareFactors(data:FactorPanel, version:string, equity:readonly EquityPoint[], mode:Mode) {
  if (version!==data.model) throw Error('The strategy changed. Rebuild the factor panel.');
  const all=monthlyReturns(equity);
  const months=new Map(all.map(row=>[row.date,row[mode]]));
  const dates=data.dates;
  if (!dates.length || dates.some((d,i)=>i>0 && month(d)!==month(dates[i-1])+1))
    throw Error('Factor calendar is incomplete.');
  const eligible=all.filter(row=>row.date>=dates[0] && row.date<=dates[dates.length-1]).length;
  const matches=data.factors.map(factor=>{
    if(factor.returns.length!==dates.length) throw Error('Unexpected factor history length.');
    const points:Match['points']=[];
    for (const [i,reference] of factor.returns.entries()) {
      if(reference===null) continue;
      if(!Number.isFinite(reference)) throw Error('Invalid factor return.');
      const value=months.get(dates[i]);
      if(value!==undefined) points.push({date:dates[i],value,reference});
    }
    return {factor,points,r:correlation(points)};
  });
  matches.sort((a,b)=>(b.r===null?-1:Math.abs(b.r))-(a.r===null?-1:Math.abs(a.r))||a.factor.id.localeCompare(b.factor.id));
  return {matches,eligible};
}
