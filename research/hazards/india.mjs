import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// Source: Indian CEA hydro performance reports, Annex 5.1, NHPC (>=24 hours).
// WRI row suffix, unit, MW, local IST start and end, reported hours, category, printed page.
// Site positions are broad project references, not exact turbine locations.
const events=[
[22,3,60,"2024-05-15T18:45","2024-05-22T23:59",173.25,"Vibration",137],
[74,1,180,"2024-07-17T00:00","2024-07-18T23:59",48,"Generator",137],
[74,3,180,"2024-08-11T02:24","2024-08-12T17:03",38.65,"Relay",137],
[303,3,15,"2024-07-28T20:37","2024-07-30T21:41",49.07,"Cooling",138],
[326,2,130,"2024-08-31T19:02","2024-09-26T17:47",622.75,"Stator",138],
[386,2,115,"2024-05-27T11:12","2024-05-29T10:30",47.3,"Other",139],
[386,2,115,"2024-05-29T10:30","2024-05-30T11:59",25.48,"Rotor",139],
[386,6,115,"2024-05-25T13:42","2024-05-29T11:48",94.1,"Transformer",139],
[400,2,40,"2024-07-09T18:00","2024-07-10T23:59",30,"Needle",139],
[486,2,120,"2024-07-26T12:41","2024-07-27T23:59",35.32,"Generator",139],
[486,4,120,"2024-10-16T00:00","2024-10-18T17:21",65.35,"Turbine",139],
[448,3,33,"2025-01-29T15:28","2025-02-10T18:40",291.2,"Electrical",145],
[449,3,40,"2024-08-14T14:25","2024-08-15T23:04",32.65,"Surge arrester",145],
[234,3,35,"2025-02-18T17:00","2025-02-21T23:59",79,"Vibration",145],
[22,1,60,"2025-09-07T12:36","2025-09-10T20:25",79.82,"Transformer",139],
[74,1,180,"2025-08-26T18:37","2025-08-27T22:03",27.43,"Turbine pit flooding",140],
[530,1,110,"2025-10-08T04:50","2025-10-12T23:59",115.16,"Rotor",140],
[530,2,110,"2025-05-29T22:51","2025-05-30T23:59",25.14,"Reservoir",140],
[530,3,110,"2025-05-29T22:38","2025-05-30T23:59",25.36,"Reservoir",140],
[530,3,110,"2025-11-22T17:37","2025-11-23T18:25",24.81,"Needle",140],
[0,1,200,"2025-05-27T17:13","2025-05-28T17:33",24.33,"Rotor",140],
[0,3,200,"2025-12-30T17:30","2025-12-31T17:42",24.2,"Deflector",140],
[0,4,200,"2025-08-17T08:38","2025-08-18T19:41",35.05,"Transformer",140],
[326,1,130,"2025-11-14T06:30","2025-11-15T10:00",27.5,"Inlet valve",140],
[326,3,130,"2025-10-22T18:30","2025-10-24T18:52",48.37,"Inlet valve",140],
[326,4,130,"2025-06-19T23:25","2025-07-02T13:12",301.78,"Bearing",140],
[386,4,115,"2025-07-15T11:17","2025-07-28T18:05",318.8,"Busbar",141],
[442,2,31.4,"2025-04-07T08:49","2025-04-08T23:14",38.42,"Controls",142],
[486,2,120,"2025-05-13T16:15","2025-05-15T16:03",47.8,"Rotor",142],
[487,3,60,"2025-04-26T09:31","2025-04-27T16:30",30.98,"Other",142],
[487,4,60,"2025-04-26T09:15","2025-04-27T18:24",33.15,"Other",142],
[448,1,33,"2025-04-13T14:01","2025-04-15T16:59",50.97,"Other",149],
[448,1,33,"2025-04-16T13:00","2025-04-17T16:29",27.48,"Other",149],
[448,1,33,"2025-04-17T19:04","2025-04-20T08:32",61.47,"Other",149],
[448,2,33,"2025-07-22T10:26","2025-07-24T14:36",52.17,"Shaft seal",149],
[234,3,35,"2025-04-01T00:00","2025-04-25T19:19",595.32,"Bearing",150]
];
const facilities = {
  0:['Parbati II',77.3275,31.7835],22:['Baira Siul',76.1418,32.8063],
  74:['Chamera I',75.9857,32.5966],234:['Loktak',93.6696,24.587],
  303:['Nimoo Bazgo',77.1842,34.2154],326:['Parbati III',77.2576,31.7398],
  386:['Salal',74.8097,33.142],400:['Sewa II',75.8215,32.6762],
  442:['Tanakpur',80.0946,29.0057],448:['Teesta Low Dam III',88.443,27.0017],
  449:['Teesta Low Dam IV',88.4562,26.9279],486:['Uri I',74.1857,34.1442],
  487:['Uri II',74.0318,34.0921],530:['Kishanganga',74.7514,34.649]
};
const reports=['download-pdf/en/3f3c54e8-8db8-4bcb-b2d6-1f3f7aea6141','view-pdf/en/ee36c5ac-8397-47be-a997-914c121fbfc4'];
const exDates=['2024-08-12','2025-02-13','2025-08-14','2026-02-10'];
const round=x=>+x.toFixed(3);
export function calculate(csv){
  const [header,...rows]=csv.trim().split(/\r?\n/).map(l=>l.split(','));
  if(header.join(',')!=='date,nhpc_open,nhpc_close,nhpc_yahoo_check,nifty_open,nifty_close,nifty_yahoo_check')throw Error('Unexpected input columns');
  if(rows.some((r,i)=>r.length!==7||(i&&rows[i-1][0]>=r[0])))throw Error('Require unique ascending paired sessions');
  const ledger=new Map();
  for(const [code,unit,mw,start,returned,hours,cause,page] of events){
    const date=start.slice(0,10), [plant,x,y]=facilities[code],id=code?'IND'+String(code).padStart(7,'0'):'GEM:Parbati-II';
    if(!ledger.has(date))ledger.set(date,{date,plant,id,pos:[x,y],issuer:'NHPC',type:'Forced',units:[],
      siteSource:code?'https://github.com/wri/global-power-plant-database':'https://www.gem.wiki/Parbati-II_hydroelectric_plant',
      source:'https://www.cea.nic.in/api/dashboardReports/'+reports[Number(date>='2025-04-01')]+'#page='+page,page});
    const group=ledger.get(date);
    if(group.id!==id||group.units.some(u=>u.unit===unit))throw Error('Unexpected same-day overlap');
    group.units.push({unit,mw,start,returned,hours,cause});
  }
  const episodes=[...ledger.values()].sort((a,b)=>a.date.localeCompare(b.date));
  for(const e of episodes){
    const i=rows.findLastIndex(r=>r[0]<=e.date),base=rows[i];
    if(!base||Date.parse(e.date)-Date.parse(base[0])>5*86400000)throw Error('No baseline for '+e.date);
    e.base=base[0];
    e.note=e.units.map(u=>'U'+u.unit+' · '+u.mw+' MW · '+u.cause+' · '+u.start.slice(11)+' IST · '+u.hours+' h').join(' / ')+'. CEA Annex 5.1, printed p. '+e.page+'.';
    if(e.date==='2025-08-26'||e.date==='2025-10-08')e.note+=' Concurrent Chamera I planned maintenance.';
    if(e.date.endsWith('04-01'))e.note+=' Fiscal boundary, start may be censored.';
    e.windows=[1,5,20].map(n=>{
      const end=rows[i+n];
      if(![base,end].every(r=>r&&r[2]>0&&r[5]>0&&[r[3],r[6]].every(c=>['match','missing'].includes(c))))return null;
      const stock=100*(end[2]/base[2]-1),index=100*(end[5]/base[5]-1);
      return {through:end[0],stock:round(stock),index:round(index),excess:round(stock-index),
        verified:[base,end].every(r=>r[3]==='match'&&r[6]==='match'),
        exDividend:exDates.some(d=>base[0]<d&&d<=end[0]),
        overlap:episodes.some(o=>o!==e&&o.date>e.date&&o.date<=end[0])};
    });
  }
  return episodes;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(calculate(readFileSync(process.argv[2],'utf8')),null,2));
