import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
// node prices.mjs <input directory of TICKER.json charts> <output directory> [--fetch]
// Vendor terms apply. Keep raw quotes private.
const [raw,out,mode]=process.argv.slice(2);
const dt=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const series={},manifest={};
for(const symbol of 'SPY XLU CEG SO DUK PEG NEE ETR D PNW XEL AEP DTE AEE PCG'.split(' ')){
 const file=path.join(raw,symbol+'.json');
 const url='https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+'?interval=1d&range=5y';
 if(mode==='--fetch'){
   const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(60000)});
   if(!r.ok)throw Error(symbol+' '+r.status);
   fs.writeFileSync(file,await r.text(),{flag:'wx'});
 }
 const bytes=fs.readFileSync(file);
 const chart=JSON.parse(bytes).chart.result[0];
 const prices=chart.indicators.adjclose[0].adjclose;
 if(chart.meta.symbol!==symbol||chart.meta.currency!=='USD'||prices.length!==chart.timestamp.length)throw Error(symbol);
 const records={};
 chart.timestamp.forEach((t,i)=>{
   const key=dt.format(new Date(t*1000));
   if(key<'2022-01-01'||key>'2026-12-28'||!(prices[i]>0))return;
   if(key in records)throw Error('duplicate '+symbol+' '+key);
   records[key]=prices[i];
 });
 series[symbol]=records;
 const sessions=Object.keys(records);
 manifest[symbol]={url,sha256:createHash('sha256').update(bytes).digest('hex'),first:sessions[0],last:sessions.at(-1),count:sessions.length};
 console.log(symbol,sessions[0],sessions.at(-1),sessions.length);
}
fs.writeFileSync(path.join(out,'prices.json'),JSON.stringify(series));
fs.writeFileSync(path.join(out,'price-manifest.json'),JSON.stringify(manifest,null,2));
