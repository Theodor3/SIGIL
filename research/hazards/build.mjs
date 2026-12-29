import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import Papa from 'papaparse';

const sources={
  'quake.json':'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson',
  'nasa.json':'https://eonet.gsfc.nasa.gov/api/v3/events?status=open',
  'plants.csv':'https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv'
};
const hour=3600000;
const rad=Math.PI/180;
export function km([x,y],[a,b]){
  const h=Math.sin((y-b)*rad/2)**2+Math.cos(y*rad)*Math.cos(b*rad)*Math.sin((x-a)*rad/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}
const hash=b=>createHash('sha256').update(b).digest('hex');
function point([x,y]){
  if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>180||Math.abs(y)>90)throw Error('Invalid coordinates');
  return [x,y];
}
export function build(dir){
  const raw={},inputs={};
  for(const [name,url] of Object.entries(sources)){
    const data=readFileSync(join(dir,name));
    inputs[name]={url,sha256:hash(data)};
    raw[name]=data.toString();
  }
  const q=JSON.parse(raw['quake.json']), end=q.metadata.generated;
  if(!Number.isFinite(end)||q.metadata.count!==q.features.length)throw Error('Incomplete quake feed');
  const inside=t=>t<=end&&t>=end-168*hour;
  const events=[];
  for(const f of q.features){
    const p=f.properties;
    if(p.type==='earthquake'&&p.mag>=5&&inside(p.time))
      events.push({id:f.id,title:'M'+p.mag+' · '+p.place,time:p.time,pos:point(f.geometry.coordinates),kind:'quake',updated:p.updated});
  }
  let latest=0;
  for(const e of JSON.parse(raw['nasa.json']).events){
    const g=e.geometry.filter(x=>x.type==='Point').sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))[0];
    if(!g)continue;
    const time=Date.parse(g.date);
    if(!Number.isFinite(time))throw Error('Invalid NASA date');
    if(time<=end)latest=Math.max(latest,time);
    if(inside(time)&&e.categories.some(c=>['wildfires','volcanoes','severeStorms'].includes(c.id)))
      events.push({id:e.id,title:e.title,time,pos:point(g.coordinates),kind:'nasa',updated:null});
  }
  const csv=Papa.parse(raw['plants.csv'],{header:true,skipEmptyLines:true});
  if(csv.errors.length||!csv.data.length||new Set(csv.data.map(r=>r.gppd_idnr)).size!==csv.data.length)throw Error('Invalid plant inventory');
  const hits=[];
  for(const r of csv.data){
    if(!r.latitude||!r.longitude||!r.gppd_idnr)throw Error('Missing plant fields');
    const pos=point([+r.longitude,+r.latitude]);
    for(const e of events){
      if(Math.abs(pos[1]-e.pos[1])>0.46)continue;
      const distance=km(e.pos,pos);
      if(distance<=50)hits.push({event:e.id,id:r.gppd_idnr,name:r.name,country:r.country,fuel:r.primary_fuel,distance,pos,outage:null,tradable:false});
    }
  }
  return {end,latest:latest||null,inputs,assets:csv.data.length,events,hits:hits.sort((a,b)=>a.distance-b.distance)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [, ,dir,out,mode]=process.argv;
  if(!dir||!out)throw Error('Expected input folder and new output path');
  if(mode==='--fetch'){
    mkdirSync(dir);
    const log={};
    for(const [name,url] of Object.entries(sources)){
      const res=await fetch(url,{signal:AbortSignal.timeout(90000)});
      if(!res.ok)throw Error(name+' '+res.status);
      const bytes=new Uint8Array(await res.arrayBuffer());
      log[name]={received:new Date().toISOString(),url,sha256:hash(bytes)};
      writeFileSync(join(dir,name),bytes,{flag:'wx'});
    }
    writeFileSync(join(dir,'receipt.json'),JSON.stringify(log,null,2),{flag:'wx'});
  }
  writeFileSync(out,JSON.stringify(build(dir),null,2)+'\n',{flag:'wx'});
}
