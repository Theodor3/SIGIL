import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const evidence=JSON.parse(fs.readFileSync(new URL('./owner-evidence.json',import.meta.url)));
const iso=s=>s.replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
const date=(d,n)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10);
const normal=s=>s.replaceAll('.','').replace(/ Nuclear$| Nuclear Facility$| Nuclear Plant$| Station$/,'');
const horizons=[1,5,20];
const round=n=>Math.round(n*1000)/1000+0;
export function starts(data){
 const days=new Map(data.filter(([,n])=>Number.isFinite(n)).map(([s,n])=>[iso(s),n]));
 const result=[];
 for(const [d,v] of days){
   if(v!==100||d<'2022-01-01'||d>'2026-12-28'||!(days.get(date(d,-1))<100))continue;
   let n=1;
   while(n<60&&days.get(date(d,n))===100)n++;
   result.push({date:d,days:n,partial:!(days.get(date(d,n))<100)});
 }
 return result;
}
export function window(prices,ticker,dates,i,n){
 const end=dates[i+n];
 if(i<0||!end)return null;
 const [stock,index,spy]=[ticker,'XLU','SPY'].map(t=>{
   const v=prices[t],a=v?.[dates[i]],b=v?.[end];
   return a>0&&b>0?100*(b/a-1):NaN;
 });
 if(![stock,index,spy].every(Number.isFinite))return null;
 return {through:end,stock:round(stock),index:round(index),excess:round(stock-index),spy:round(spy)};
}
export function build(bytes,prices){
 const events=new Map(),units=[],dates=Object.keys(prices.SPY).sort();
 const expected=evidence.records.filter(r=>r.operator);
 for(const line of bytes.toString().split('\n')){
   if(!line.startsWith('{"series_id":"NUC_STATUS.OUT_PCT.'))continue;
   const {series_id,name,data,lat,lon}=JSON.parse(line);
   const id=series_id.split('.')[2],plant=name.split(' at ')[1]?.split(',')[0];
   if(!plant||!id.includes('-'))continue;
   const owner=expected.find(r=>normal(r.plant)===normal(plant)&&r.unit===Number(id.split('-')[1]));
   if(!owner)continue;
   const {ticker,pct}=owner;
   units.push({id,name:plant+' #'+owner.unit,plant,ticker,pos:[+lon,+lat],owner:owner.owner,pct});
   for(const s of starts(data)){
     if(ticker==='CEG'&&s.date<'2022-02-02'||id==='649-3'&&s.date<'2023-08-01'||id==='649-4'&&s.date<'2024-04-30')continue;
     const i=dates.findLastIndex(d=>d<=s.date);
     if(i<0||dates[i]<date(s.date,-5))continue;
     const base=dates[i],k=ticker+' '+base;
     if(!events.has(k))events.set(k,{ticker,date:s.date,base,units:[],windows:horizons.map(n=>window(prices,ticker,dates,i,n)),reports:[]});
     const group=events.get(k);
     if(s.date<group.date)group.date=s.date;
     group.units.push(id);
     group.reports.push({id,...s});
   }
 }
 if(units.length!==expected.length||new Set(units.map(x=>x.id)).size!==expected.length)throw Error('Check plant aliases: '+expected.filter(r=>!units.some(u=>normal(u.plant)===normal(r.plant)&&u.name.endsWith('#'+r.unit))).map(r=>r.plant));
 const rows=[...events.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.ticker.localeCompare(b.ticker));
 const summary=horizons.map((n,i)=>{
   const obs=rows.map(e=>e.windows[i]).filter(Boolean),xs=obs.map(w=>w.excess).sort((a,b)=>a-b);
   return {sessions:n,count:xs.length,mean:round(xs.reduce((a,b)=>a+b,0)/xs.length),under:xs.filter(x=>x<0).length,median:round((xs[Math.floor(xs.length/2)]+xs[Math.floor((xs.length-1)/2)])/2)};
 });
 return {source:'https://www.eia.gov/opendata/bulk/NUC_STATUS.zip',sha256:createHash('sha256').update(bytes).digest('hex'),ownership:evidence.source,released:evidence.released,summary,units,events:rows};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,path,prices,out]=process.argv;
 const sample=build(fs.readFileSync(path),JSON.parse(fs.readFileSync(prices)));
 fs.writeFileSync(out,JSON.stringify(sample)+'\n',{flag:'wx'});
 console.log(sample.summary,sample.units.length,sample.events.length);
}
