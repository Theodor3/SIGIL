import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
export const source='https://www.ndbc.noaa.gov/data/realtime2/ship_obs.txt';
export function worldships(text,now=Date.now()){
 if(!/^#SHIP_ID\s+YY\s+MM\s+DD\s+hh\s+LAT\s+LON\b/.test(text))throw Error('Unexpected NOAA ship format');
 const rows=[];
 for(const line of text.split(/\r?\n/)){
   const [id,y,m,d,h,lat,lon]=line.trim().split(/\s+/);
   if(id!=='SHIP')continue;
   const time=Date.parse(y+'-'+m+'-'+d+'T'+h+':00:00Z');
   const x=+lon,a=+lat;
   if(!Number.isFinite(time)||time>now||!Number.isFinite(a+x)||Math.abs(x)>180||Math.abs(a)>90)continue;
   rows.push({time,x:Math.min(179.5,Math.floor(x)+.5),y:Math.min(89.5,Math.floor(a)+.5)});
 }
 if(!rows.length)throw Error('No anonymous ship reports');
 const at=rows.reduce((v,r)=>Math.max(v,r.time),0),bins=new Map();
 let reports=0;
 for(const {time,x,y} of rows){
   if(at-time>=10800000)continue;
   const key=x+','+y,prior=bins.get(key);
   bins.set(key,{x,y,n:(prior?.n??0)+1,time:Math.max(time,prior?.time??0)});
   reports++;
 }
 return {at,reports,cells:Array.from(bins.values()).sort((a,b)=>b.n-a.n||b.time-a.time||a.x-b.x||a.y-b.y),source};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,input,out,mode]=process.argv;
 if(mode==='--fetch'){
   const res=await fetch(source,{signal:AbortSignal.timeout(25000)});
   if(!res.ok)throw Error('NOAA '+res.status);
   fs.writeFileSync(input,await res.text(),{flag:'wx'});
 }
 fs.writeFileSync(out,JSON.stringify(worldships(fs.readFileSync(input,'utf8')))+'\n',{flag:'wx'});
}
