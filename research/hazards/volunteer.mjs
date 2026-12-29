import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
export const source='https://openwaters.io/ais/#license';
export const license='https://opendatacommons.org/licenses/odbl/1-0/';
export function aggregate(records,at){
 const unique=new Map();
 for(const {x,y,asOf,p} of records){
   if(!['station','udp','peer','mmsi'].includes(p.source)||p.kind!=='vessel'||!p.mmsi)continue;
   if(!Number.isFinite(x+y)||Math.abs(x)>180||Math.abs(y)>90||!Number.isFinite(p.position_age_s)||p.position_age_s<0)continue;
   const time=asOf-1000*p.position_age_s;
   if(!Number.isFinite(time)||time>at||at-time>1800000||time<=(unique.get(p.mmsi)?.time??0))continue;
   unique.set(p.mmsi,{x:Math.min(179.5,Math.floor(x)+.5),y:Math.min(89.5,Math.floor(y)+.5),time});
 }
 const bins=new Map();
 for(const {x,y,time} of unique.values()){
   const key=x+','+y,prior=bins.get(key);
   bins.set(key,{x,y,n:(prior?.n??0)+1,time:Math.max(time,prior?.time??0)});
 }
 if(!bins.size)throw Error('Empty AIS volunteer sample');
 return {at,reports:unique.size,cells:Array.from(bins.values()).sort((a,b)=>b.n-a.n||b.time-a.time),source,license,attribution:'Contains information from the Open Waters AIS volunteer database, available under ODbL 1.0. Filtered, deduplicated and aggregated into one-degree cells from low-zoom tiles. Approximate position times.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 // For a manually requested noncommercial archive only. Install @mapbox/vector-tile@3 and pbf@5 in an isolated collector folder.
 const {VectorTile}=await import('@mapbox/vector-tile'),{PbfReader}=await import('pbf');
 const [, ,out,dir]=process.argv,records=[],times=[];
 for(let x=0;x<4;x++)for(let y=0;y<4;y++){
   let bytes,asOf;
   if(dir){
     bytes=fs.readFileSync(dir+'/'+x+'-'+y+'.pbf');
     asOf=Date.parse(fs.readFileSync(dir+'/'+x+'-'+y+'.headers','utf8').match(/^date: (.+)$/gmi).at(-1).slice(6));
   }else{
     const res=await fetch('https://ais.openwaters.io/v1/vessels/tiles/2/'+x+'/'+y+'?max_age=30m',{signal:AbortSignal.timeout(25000)});
     if(!res.ok)throw Error('AIS '+res.status);
     asOf=Date.parse(res.headers.get('date'));
     bytes=new Uint8Array(await res.arrayBuffer());
   }
   times.push(asOf);
   const layer=new VectorTile(new PbfReader(bytes)).layers.vessels;
   for(let i=0;i<(layer?.length??0);i++){
     const f=layer.feature(i),[lon,lat]=f.toGeoJSON(x,y,2).geometry.coordinates;
     records.push({x:lon,y:lat,asOf,p:f.properties});
   }
 }
 if(Math.max(...times)-Math.min(...times)>180000)throw Error('Tiles out of sync');
 fs.writeFileSync(out,JSON.stringify(aggregate(records,Math.max(...times)))+'\n',{flag:'wx'});
}
