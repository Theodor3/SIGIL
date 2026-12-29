// node maps.mjs <raw folder> <output folder> [--fetch] • use an empty raw folder
import fs from 'node:fs';
import Papa from 'papaparse';
import {km} from './build.mjs';
const [, ,raw,out,mode]=process.argv;
const regions=['40_-74','41_-87','26_-80','32_-97','33_-84','34_-118','25_55','1_104'];
const fire='MODIS_C6_1_Global_24h';
const urls={land:'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson',
  airports:'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv',
  [fire]:'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/'+fire+'.csv'};
for(const r of regions) urls['box'+r]='https://api.adsb.lol/v2/lat/'+r.replace('_','/lon/')+'/dist/250';
if(mode==='--fetch')for(const [name,url] of Object.entries(urls)){
  const res=await fetch(url,{signal:AbortSignal.timeout(60000)});
  if(!res.ok)throw Error(name+' '+res.status);
  fs.writeFileSync(raw+'/'+name,new Uint8Array(await res.arrayBuffer()),{flag:'wx'});
}
const read=n=>fs.readFileSync(raw+'/'+n,'utf8');
const rows=n=>Papa.parse(read(n),{header:true,skipEmptyLines:true}).data;
const save=(name,data)=>fs.writeFileSync(out+'/'+name+'.json',JSON.stringify(data)+'\n',{flag:'wx'});
const land=JSON.parse(read('land')).features.map(f=>f.geometry.coordinates.map(ring=>'M'+ring.map(([x,y])=>Math.round(x*10)+','+Math.round(-y*10)).join(' ')+'Z').join('')).join('');
const grid=new Map(),days=[];
for(const r of rows(fire)){
  if(!r.acq_date||!Number.isFinite(+r.longitude+ +r.latitude))throw Error('Invalid FIRMS record');
  const id=[Math.floor(+r.longitude/2)*2+1,Math.floor(+r.latitude/2)*2+1].join(',');
  grid.set(id,(grid.get(id)||0)+1);
  days.push(r.acq_date);
}
days.sort();
const cells=Array.from(grid,([key,n])=>[...key.split(',').map(Number),n]).sort((a,b)=>b[2]-a[2]);
if(!cells.length||!land)throw Error('Missing map');
save('thermal',{land,cells,dates:[days[0],days.at(-1)],source:urls[fire]});
const airfields=rows('airports').filter(a=>['medium_airport','large_airport'].includes(a.type));
const models=new Set('CL30 CL35 CL60 GL5T GL7T GLEX GLF4 GLF5 GLF6 GLF650 GLF7 FA50 F900 FA7X FA8X F2TH C25A C25B C25C C510 C525 C550 C560 C56X C650 C680 C68A C700 C750 E50P E55P E545 E550 E35L LJ31 LJ35 LJ40 LJ45 LJ60 LJ75 PC24 H25B BE40 HDJT'.split(' '));
const seen=new Set(),jets=[],times=[];
for(const region of regions){
 const {ac,now}=JSON.parse(read('box'+region));
 if(!Number.isFinite(now)||now<1e12)throw Error('Expected ADS-B epoch milliseconds');
 times.push(now);
 for(const a of ac){
   if(!models.has(a.t)||!(a.alt_baro>0)||!Number.isFinite(a.lon+a.lat)||!(a.seen_pos<=60)||seen.has(a.hex))continue;
   seen.add(a.hex);
   const pos=[a.lon,a.lat];
   const nearest=airfields.map(f=>({name:f.name,code:f.ident,km:km(pos,[+f.longitude_deg,+f.latitude_deg])})).sort((a,b)=>a.km-b.km)[0];
   jets.push({x:+a.lon.toFixed(2),y:+a.lat.toFixed(2),type:a.t,track:a.track??null,airport:nearest.code,field:nearest.name,distance:Math.round(nearest.km),time:now-Math.round(a.seen_pos*1000)});
 }
}
if(Math.max(...times)-Math.min(...times)>600000)throw Error('Inconsistent sampling times');
save('aviation',{jets,regions,at:Math.max(...times),license:'ADS-B observations from ADSB.lol (ODbL 1.0), enriched with OurAirports public domain'});
