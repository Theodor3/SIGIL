export type Snapshot = {
  accession:string; reportDate:string; availableAt:string; sha256:string;
  positions:number; equityClasses:number; weightPct:number;
};
export type Change = {
  name:string; ticker:string|null; oldPct:number|null; newPct:number|null;
  deltaPp:number; status:'added'|'removed'|'retained';
};
export type Panel = {
  schema:string; seriesId:string; fundName:string; asOf:string;
  snapshots:Snapshot[]; changes:Change[];
};

function validTime(t:string) {
  return typeof t==='string' && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(t) && Number.isFinite(Date.parse(t));
}
function validDay(d:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
}
function text(s:string) {return typeof s==='string' && !!s.trim() && s.length<600;}
function weight(n:number|null) {return n===null || (Number.isFinite(n) && n>0);}
function same(a:number,b:number) {return Math.abs(a-b)<1e-6;}

export function parsePanel(input:unknown): Panel {
  const p=input as Panel;
  if (!p || p.schema!=='sigil.nport.v1' || !text(p.fundName) || !/^S\d{9}$/.test(p.seriesId)
      || !validTime(p.asOf) || !Array.isArray(p.snapshots) || p.snapshots.length!==2
      || !Array.isArray(p.changes) || !p.changes.length || p.changes.length>50000)
    throw Error('Expected a Sigil N-PORT comparison.');
  const [old,recent]=p.snapshots;
  for (const s of p.snapshots) {
    if (!validDay(s.reportDate) || !validTime(s.availableAt) || Date.parse(s.availableAt)>Date.parse(p.asOf)
        || Date.parse(s.availableAt)<Date.parse(s.reportDate) || !/^[\da-f]{64}$/.test(s.sha256)
        || !/^\d{10}-\d{2}-\d{6}$/.test(s.accession) || !Number.isSafeInteger(s.positions)
        || !Number.isSafeInteger(s.equityClasses) || s.equityClasses<=0 || s.positions<s.equityClasses || !Number.isFinite(s.weightPct))
      throw Error('Missing or inconsistent disclosure metadata.');
  }
  if (old.reportDate>=recent.reportDate || old.accession===recent.accession || old.sha256===recent.sha256)
    throw Error('Select two distinct reports in chronological order.');
  for(const c of p.changes) {
    if (!text(c.name) || (c.ticker!==null && !text(c.ticker)) || !weight(c.oldPct) || !weight(c.newPct)
        || (c.oldPct===null && c.newPct===null) || !Number.isFinite(c.deltaPp)
        || !same(c.deltaPp,(c.newPct??0)-(c.oldPct??0))
        || c.status!==(c.oldPct===null?'added':c.newPct===null?'removed':'retained'))
      throw Error('A share class does not match its reported weights.');
  }
  for(const [i,k] of (['oldPct','newPct'] as const).entries()) {
    const values=p.changes.map(c=>c[k]).filter((n):n is number=>n!==null);
    if (values.length!==p.snapshots[i].equityClasses || !same(values.reduce((a,b)=>a+b,0),p.snapshots[i].weightPct))
      throw Error('Holdings totals differ from their reports.');
  }
  return p;
}
