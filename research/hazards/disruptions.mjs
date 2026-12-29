import fs from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const day=86400000;
const iso=t=>new Date(t).toISOString().slice(0,10);
const stamp=d=>Date.parse(d+'T00:00:00Z');
const round=x=>Math.round(x*1000)/1000;
const mean=a=>a.length?round(a.reduce((x,y)=>x+y,0)/a.length):null;
const crude=[1,3,4,5,6,7,8,15], containers=[1,2,4,5,7,8,11,12,14];
export const assets={
 FRO:['Frontline',crude],DHT:['DHT Holdings',crude],STNG:['Scorpio Tankers',crude],
 ZIM:['ZIM Integrated Shipping',containers],MATX:['Matson',[11,12,13,14]],
 LNG:['Cheniere Energy',[1,2,4,5,6,7]],
 BNO:['Brent oil fund',crude],USO:['US oil fund',crude],
 WEAT:['Wheat fund',[1,2,3,4,8,28]],DBC:['Broad commodities',[1,2,3,4,5,6,7,8,28]],
 XLE:['Energy sector ETF',crude]
};
const source='https://hub.arcgis.com/api/v3/datasets/3da2b9ca97684916b75c4013f95d18ab_0/downloads/data?format=csv&spatialRefId=4326&where=1%3D1';
export function weekly(csv,asOf){
 const [head,...lines]=csv.trim().split(/\r?\n/);
 const keys=['portid','portname','date','n_total'].map(k=>head.split(',').indexOf(k));
 if(keys.includes(-1))throw Error('PortWatch headers');
 const data=new Map();
 for(const line of lines){
   const fields=line.split(',');
   const [id,name,date,n]=keys.map(k=>fields[k]);
   const t=stamp(date.replaceAll('/','-'));
   if(!Number.isFinite(t)||!/^chokepoint\d+$/.test(id)||!/^\d+$/.test(n))throw Error('Bad flow record');
   if(t>stamp(asOf))continue;
   const num=+id.slice(10);
   if(!data.has(num))data.set(num,{name,days:new Map()});
   const rec=data.get(num);
   if(rec.days.has(t)||name!==rec.name)throw Error('Duplicate or renamed route');
   rec.days.set(t,+n);
 }
 const events=[],normal=new Map();
 let end=Infinity;
 for(const [id,{name,days}] of data){
   const max=Math.max(...days.keys());
   end=Math.min(max,end);
   let last=-Infinity,prev=false;
   for(const t of [...days.keys()].sort((a,b)=>a-b)){
     if(new Date(t).getUTCDay()!==0||t<stamp('2022-01-02'))continue;
     const weeks=Array.from({length:9},(_,i)=>Array.from({length:7},(_,j)=>days.get(t-(i*7+j)*day)).reduce((a,b)=>a+b,0));
     if(!weeks.every(Number.isFinite))throw Error('Missing daily observations');
     const week=weeks.shift();
     weeks.sort((a,b)=>a-b);
     const median=(weeks[3]+weeks[4])/2,ratio=week/median;
     const low=median>=50&&ratio<=0.7;
     if(low&&!prev&&t-last>=28*day){
       events.push({route:name,date:iso(t),week,median,dropPct:round((1-ratio)*100)});
       last=t;
     }
     prev=low;
     if(median>=50&&Math.abs(1-ratio)<=0.1){
       if(!normal.has(t))normal.set(t,new Set());
       normal.get(t).add(name);
     }
   }
 }
 return {data,events:events.sort((a,b)=>a.date.localeCompare(b.date)),normal,end:iso(end)};
}
export function evaluate(csv,series,asOf='2026-12-28'){
 const {data,events,normal,end}=weekly(csv,asOf);
 const dates=Object.keys(series.SPY).filter(d=>d<=asOf).sort();
 const enter=t=>dates.findIndex(d=>stamp(d)>t+14*day);
 const episodes=events.filter(e=>Object.values(assets).some(([,ids])=>ids.some(id=>data.get(id).name===e.route)));
 const results=Object.entries(assets).map(([ticker,[label,ids]])=>{
   const routes=ids.map(id=>data.get(id).name);
   const map=new Map();
   for(const e of episodes.filter(e=>routes.includes(e.route))){
      if(!map.has(e.date))map.set(e.date,[]);
      map.get(e.date).push(e.route);
   }
   const prev={5:-Infinity,20:-Infinity};
   const asset=series[ticker],spy=series.SPY;
   function spread(i,h){
     if(i<0||i+h>=dates.length)return null;
     const a=dates[i],b=dates[i+h];
     if(![asset[a],asset[b],spy[a],spy[b]].every(v=>Number.isFinite(v)&&v>0))return null;
     return round(100*(asset[b]/asset[a]-spy[b]/spy[a]));
   }
   const observations=[...map].map(([date,affected])=>{
      const t=stamp(date),i=enter(t);
      // Prefer same season last year. Controls must finish before event entry.
      const control=[...normal.keys()].filter(c=>t-c>=56*day&&t-c<=78*7*day&&affected.every(r=>normal.get(c).has(r))&&enter(c)>=0&&enter(c)+20<i)
        .sort((a,b)=>Math.abs(364*day-(t-a))-Math.abs(364*day-(t-b))||a-b)[0];
      const r={date,routes:affected,entry:dates[i]??null,controlDate:control?iso(control):null,controlEntry:control?dates[enter(control)]:null};
      for(const h of [5,20]){
        const value=spread(i,h);
        const status=value===null?'incomplete':i<prev[h]?'overlap':'ok';
        const excess=status==='ok'?value:null;
        if(status==='ok')prev[h]=i+h;
        const baseline=control&&status==='ok'?spread(enter(control),h):null;
        Object.assign(r,{['status'+h]:status,['exit'+h]:status==='ok'?dates[i+h]:null,['excess'+h]:excess,['control'+h]:baseline,['adjusted'+h]:baseline===null?null:round(excess-baseline)});
      }
      return r;
   });
   const result={ticker,label,routes,events:observations};
   for(const h of [5,20]){
     const x=observations.map(e=>e['excess'+h]).filter(Number.isFinite);
     const y=observations.map(e=>e['adjusted'+h]).filter(Number.isFinite);
     Object.assign(result,{['n'+h]:x.length,['mean'+h]:mean(x),['nMatched'+h]:y.length,['adjusted'+h]:mean(y),['win'+h]:mean(x.map(n=>n>0?100:0))});
   }
   return result;
 });
 return {asOf,flowEnd:end,source,delayDays:14,benchmark:'SPY',signalCount:episodes.length,episodes,results};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [dir,out,mode]=process.argv.slice(2),series={},inputs={};
 const load=async(name,url)=>{
   const file=join(dir,name);
   if(mode==='--fetch'){
     const res=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(90000)});
     if(!res.ok)throw Error(name+' HTTP '+res.status);
     fs.writeFileSync(file,new Uint8Array(await res.arrayBuffer()),{flag:'wx'});
   }
   const raw=fs.readFileSync(file);
   inputs[name]={url,sha256:createHash('sha256').update(raw).digest('hex')};
   return raw.toString();
 };
 const csv=await load('daily.csv',source);
 for(const t of ['SPY',...Object.keys(assets)]){
   const chart=JSON.parse(await load(t+'.json','https://query1.finance.yahoo.com/v8/finance/chart/'+t+'?interval=1d&range=5y')).chart.result[0];
   if(chart.meta.symbol!==t||chart.meta.currency!=='USD')throw Error(t);
   const rows={};
   chart.timestamp.forEach((s,i)=>{
     const d=iso(s*1000),p=chart.indicators.adjclose[0].adjclose[i];
     if(d in rows)throw Error('Duplicate session');
     if(p>0)rows[d]=p;
   });
   series[t]=rows;
 }
 const result=evaluate(csv,series);
 fs.writeFileSync(out,JSON.stringify({...result,inputs})+'\n',{flag:'wx'});
}
