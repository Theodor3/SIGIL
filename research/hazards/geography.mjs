import fs from 'node:fs';
import Papa from 'papaparse';
const [raw,out]=process.argv.slice(2);
const features=n=>JSON.parse(fs.readFileSync(raw+'/'+n+'.json')).features;
const save=(n,v)=>fs.writeFileSync(out+'/'+n+'.json',JSON.stringify(v)+'\n');
const labels=features('populated_places_simple').map(f=>f.properties).sort((a,b)=>b.pop_max-a.pop_max)
 .map(p=>({name:p.name,x:+p.longitude.toFixed(3),y:+p.latitude.toFixed(3),rank:p.pop_max}));
save('cities',labels);
function path(n){
 const bytes=[];
 function add(value){
  let n=value<0?-2*value-1:2*value;
  while(n>=128){bytes.push((n&127)|128);n>>>=7}
  bytes.push(n);
 }
 function line(ring){
   if(Array.isArray(ring[0][0]))return ring.forEach(line);
   let a=0,b=0;
   add(ring.length);
   for(const [x,y] of ring){
     const u=Math.round(x*1000),v=Math.round(-y*1000);
     add(u-a);add(v-b);a=u;b=v;
   }
 }
 for(const f of features(n))line(f.geometry.coordinates);
 return Buffer.from(bytes).toString('base64');
}
for(const name of ['land','admin_0_boundary_lines_land','lakes']){
 const d=path(name);
 save(name,d);
}
const ports=Papa.parse(fs.readFileSync(raw+'/ports.csv','utf8'),{header:true,skipEmptyLines:true}).data
 .filter(r=>r.portid.startsWith('port')&&r.X&&r.Y&&r.vessel_count_total)
 .map(r=>({id:r.portid,name:r.portname,country:r.ISO3,x:+Number(r.X).toFixed(3),y:+Number(r.Y).toFixed(3),calls:+r.vessel_count_total,sector:r.industry_top1}))
 .sort((a,b)=>b.calls-a.calls);
save('ports',ports);
