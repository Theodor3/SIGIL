import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

export const endpoint='https://meri.digitraffic.fi/api/ais/v1/';
export function marine(locations,vessels){
 const at=Date.parse(locations.dataUpdatedTime);
 if(!Number.isFinite(at)||!Array.isArray(locations.features)||!Array.isArray(vessels))throw Error('Bad AIS snapshot');
 const classes=new Map([[60,'Passenger'],[70,'Cargo'],[80,'Tanker']]);
 const types=new Map(vessels.map(v=>[v.mmsi,classes.get(v.shipType)]));
 const seen=new Map();
 for(const f of locations.features){
   const {mmsi,cog,sog,timestampExternal:time}=f.properties||{};
   const [lon,lat]=f.geometry?.coordinates||[],type=types.get(mmsi);
   if(!type||!Number.isFinite(lon)||!Number.isFinite(lat)||lon<15||lon>33||lat<54||lat>67)continue;
   if(!Number.isFinite(time)||time>at||at-time>900000||time<=(seen.get(mmsi)?.time??0))continue;
   seen.set(mmsi,{x:+lon.toFixed(3),y:+lat.toFixed(3),type,
     speed:Number.isFinite(sog)&&sog>=0&&sog<102.3?sog:null,
     track:Number.isFinite(cog)&&cog>=0&&cog<360?cog:null,time});
 }
 const ships=Array.from(seen.values()).sort((a,b)=>b.time-a.time);
 if(!ships.length)throw Error('No recent commercial AIS positions');
 return {at,ships,source:'Fintraffic / digitraffic.fi, filtered and rounded',license:'https://creativecommons.org/licenses/by/4.0/'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [, ,dir,out,mode]=process.argv;
 for(const name of ['locations','vessels'])if(mode==='--fetch'){
   const response=await fetch(endpoint+name,{headers:{'Accept-Encoding':'gzip','Digitraffic-User':'Sigil/1.0'},signal:AbortSignal.timeout(25000)});
   if(!response.ok)throw Error(name+' '+response.status);
   fs.writeFileSync(dir+'/'+name,await response.text(),{flag:'wx'});
 }
 const read=name=>JSON.parse(fs.readFileSync(dir+'/'+name));
 fs.writeFileSync(out,JSON.stringify(marine(read('locations'),read('vessels')))+'\n',{flag:'wx'});
}
