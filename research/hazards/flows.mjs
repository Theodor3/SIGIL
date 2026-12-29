import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const ids=['3da2b9ca97684916b75c4013f95d18ab','fa9a5800b0ee4855af8b2944ab1e07af'];
const sources=ids.map(id=>'https://hub.arcgis.com/api/v3/datasets/'+id+'_0/downloads/data?format=csv&spatialRefId=4326&where=1%3D1');
const day=86400000;
const utc=d=>Date.parse(d+'T00:00:00Z');
const iso=t=>new Date(t).toISOString().slice(0,10);
function parse(raw,keys){
 const [header,...lines]=raw.trim().split(/\r?\n/);
 const cols=header.split(',');
 const indexes=keys.map(k=>cols.indexOf(k));
 if(indexes.includes(-1))throw Error('Unexpected PortWatch headers');
 return lines.map(line=>{
   // Only the leading unquoted columns are consumed. Reject a format change.
   const fields=line.split(',',Math.max(...indexes)+1);
   if(fields.some(s=>s.includes('"')))throw Error('Changed CSV quoting');
   return indexes.map(i=>fields[i]);
 });
}
export function aggregate(daily,locations,asOf){
 const sites=new Map();
 for(const [id,name,x,y] of parse(locations,['portid','portname','X','Y'])){
   if(!id||!name||!x||!y||sites.has(id)||!(Math.abs(+x)<=180&&Math.abs(+y)<=90))throw Error('Invalid site');
   sites.set(id,{id,name,x:+x,y:+y,days:new Map()});
 }
 const limit=utc(asOf);
 if(!Number.isFinite(limit))throw Error('Expected ISO as-of date');
 let last=-Infinity;
 for(const [id,date,total,tankers,containers] of parse(daily,['portid','date','n_total','n_tanker','n_container'])){
   const t=utc(date.replaceAll('/','-'));
   if(!Number.isFinite(t)||!sites.has(id))throw Error('Unexpected transit record');
   if(t>limit)continue;
   const counts=sites.get(id).days;
   if(counts.has(t))throw Error('Duplicate site/date');
   counts.set(t,[total,tankers,containers]);
   last=Math.max(last,t);
 }
 if(!Number.isFinite(last))throw Error('No observations');
 const rows=Array.from(sites.values(),({days,...record})=>{
   let current=0,prior=0,tankers=0,containers=0;
   for(let i=0;i<14;i++){
     const values=days.get(last-day*i);
     if(!values||!values.every(v=>/^\d+$/.test(v)))throw Error('Incomplete 14-day panel');
     const [n,t,c]=values.map(Number);
     if(t+c>n)throw Error('Invalid vessel counts');
     if(i<7){current+=n;tankers+=t;containers+=c;}else prior+=n;
   }
   return {...record,current,prior,changePct:prior?+((current/prior-1)*100).toFixed(2):null,tankers,containers};
 }).sort((a,b)=>b.current-a.current);
 return {source:'IMF PortWatch · AIS-derived vessel transits',url:'https://portwatch.imf.org/',terms:'https://www.imf.org/external/terms.htm',asOf,end:iso(last),lagDays:(limit-last)/day,rows};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [dir,out,asOf,mode]=process.argv.slice(2);
 if(!dir||!out||!asOf)throw Error('node flows.mjs RAW_DIR NEW_OUTPUT YYYY-MM-DD [--fetch]');
 const raw=[];
 for(const [i,url] of sources.entries()){
   const file=path.join(dir,ids[i]+'.csv');
   if(mode==='--fetch'){
     const response=await fetch(url,{signal:AbortSignal.timeout(90000)});
     if(!response.ok)throw Error('PortWatch HTTP '+response.status);
     fs.writeFileSync(file,new Uint8Array(await response.arrayBuffer()),{flag:'wx'});
   }
   raw.push(fs.readFileSync(file));
 }
 const result=aggregate(raw[0].toString(),raw[1].toString(),asOf);
 result.inputs=raw.map((bytes,i)=>({url:sources[i],sha256:createHash('sha256').update(bytes).digest('hex')}));
 fs.writeFileSync(out,JSON.stringify(result)+'\n',{flag:'wx'});
}
