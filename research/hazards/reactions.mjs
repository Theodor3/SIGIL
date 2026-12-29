import fs from 'node:fs';
import Papa from 'papaparse';
import {pathToFileURL} from 'node:url';
const cea='https://www.cea.nic.in/api/dashboardReports/view-pdf/en/ee36c5ac-8397-47be-a997-914c121fbfc4';
const older='https://www.cea.nic.in/api/dashboardReports/download-pdf/en/c59af474-c485-41e1-8d86-b2860956221c#page=131';
const notice='https://nsearchives.nseindia.com/corporate/NHPC_07012019141654_Shutdown_Chamera_III_NHPC_090.pdf';
const cases=[
 ['2012-08-20','Chamera II + III','Forced','Grouped multi-unit outages, including spillway work. Another unit went offline Aug 17. Aug 31 ex-dividend in 20-session window.',older],
 ['2012-10-03','Chamera III','Forced','77 MW unit 1 governor system fault. Intraday start unknown. Back Oct 8.',older],
 ['2019-01-06','Chamera III','Repair','231 MW shutdown for switchgear repairs. NSE notice Jan 7, one day after start. Jan 14 was a target only.',notice],
 ['2025-08-26','Chamera I','Forced','180 MW unit 1 flooded at 18:37 IST. Back Aug 27 at 22:03 before trading resumed. Unit 2 planned work and other outages overlap.',cea+'#page=140'],
 ['2025-10-08','Chamera I','Planned','180 MW unit 3 annual maintenance until Dec 2. Chamera III maintenance overlaps.',cea+'#page=127'],
 ['2025-12-22','Chamera I','Planned','180 MW unit 2 annual maintenance until Jan 9. Other units entered maintenance in January.',cea+'#page=127'],
 ['2026-01-20','Chamera III','Planned','77 MW unit 3 butterfly valve work until Feb 4. Feb 10 ex-dividend in 20-session window.',cea+'#page=127'],
 ['2026-12-24','Chamera cluster','Quake only','USGS 16:23 UTC, after close. No confirmed outage. Latest NHPC close lacks second-source verification.','https://earthquake.usgs.gov/earthquakes/eventpage/us7000u8c3']
];
export function replay(rows){
 const valid=r=>r&&r.nhpc_close>0&&r.nifty_close>0&&[r.nhpc_yahoo_check,r.nifty_yahoo_check].every(c=>['match','missing'].includes(c));
 if(rows.some((r,i)=>i&&r.date<=rows[i-1].date))throw Error('Sessions must be unique and sorted');
 return cases.map(([date,plant,type,note,source])=>{
   const start=rows.findLastIndex(r=>r.date<=date);
   if(start<0||Date.parse(date)-Date.parse(rows[start].date)>5*86400000)throw Error('Baseline absent '+date);
   const base=rows[start];
   const windows=[1,5,20].map(n=>{
     const end=rows[start+n];
     if(!valid(base)||!valid(end))return null;
     const stock=100*(end.nhpc_close/base.nhpc_close-1);
     const index=100*(end.nifty_close/base.nifty_close-1);
     const round=x=>+x.toFixed(3);
     return {through:end.date,stock:round(stock),index:round(index),excess:round(stock-index),verified:[base,end].every(r=>r.nhpc_yahoo_check==='match'&&r.nifty_yahoo_check==='match')};
   });
   return {date,base:base.date,plant,type,note,source,windows};
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const rows=process.argv.slice(2).flatMap(file=>Papa.parse(fs.readFileSync(file,'utf8'),{header:true,skipEmptyLines:true}).data);
 console.log(JSON.stringify(replay(rows),null,2));
}
