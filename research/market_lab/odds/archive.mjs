// Explicit, public historical GETs only. The web app never imports this file.
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

export const endpoint='https://external-api.kalshi.com/trade-api/v2/historical/markets'
export const timestamps=[7,1]
export const sha=raw=>createHash('sha256').update(raw).digest('hex')
export const seconds=iso=>Date.parse(iso)/1000
const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC']
export const loadEvents=async()=>JSON.parse(await readFile(new URL('../../../web/src/data/fedEvents.json',import.meta.url))).events

export function targets(events, list){
  if (list.cursor || !Array.isArray(list.markets)) throw Error('Incomplete archive listing')
  return events.map(({date,released_utc}, index)=>{
    const event='FED-'+date.slice(2,4)+months[Number(date.slice(5,7))-1]
    // The Fed set the target to 0–0.25% in March 2020 and maintained it through December 2021.
    const prior=index ? events[index-1].upper_pct : 0.25
    const release=seconds(released_utc)
    if (!Number.isInteger(release)||!released_utc.startsWith(date)||index && date<=events[index-1].date) throw Error('Invalid release clock')
    const rows=list.markets.filter(m=>m.event_ticker===event)
    const contracts=Array.from({length:6},(_,i)=>{
      const threshold=prior+(i-3)*.25
      const found=rows.filter(m=>m.ticker.startsWith(event+'-T') && Number(m.ticker.split('-T')[1])===threshold)
      if (found.length>1) throw Error('Duplicate threshold')
      return {threshold,market:found[0]}
    })
    return {date,release,prior,contracts}
  })
}

export const candleURL=(ticker,release)=>{
  if(!/^FED-\d{2}[A-Z]{3}-T\d+(?:\.\d+)?$/.test(ticker)) throw Error('Unrecognized contract')
  return endpoint+'/'+ticker+'/candlesticks?start_ts='+(release-7*86400-6*3600)+'&end_ts='+(release-86400)+'&period_interval=60'
}
export async function collect(dir){
  await mkdir(dir,{recursive:true})
  const manifest={}
  async function grab(name,url){
    try{
      const path=join(dir,name),raw=await readFile(path)
      manifest[name]={url,received:(await stat(path)).mtime.toISOString(),date:null,hash:sha(raw),resumed:true}
      return JSON.parse(raw)
    }catch(err){if(err.code!=='ENOENT') throw err}
    let res
    for(let attempt=0;attempt<5;attempt++){
      res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(18000)})
      if(res.status!==429 && res.status<500) break
      const delay=Math.max(Number(res.headers.get('retry-after'))||0,10*2**attempt)
      console.log('Backoff',delay,name)
      await sleep(delay*1000)
    }
    if(!res.ok) throw Error('Kalshi HTTP '+res.status+' '+name)
    const raw=Buffer.from(await res.arrayBuffer())
    const data=JSON.parse(raw)
    await writeFile(join(dir,name),raw,{flag:'wx'})
    manifest[name]={url,received:new Date().toISOString(),date:res.headers.get('date'),hash:sha(raw)}
    await sleep(880)
    return data
  }
  const listing=await grab('list.json',endpoint+'?series_ticker=KXFED&limit=1000')
  for(const priority of [true,false])for(const {release,contracts,date,prior} of targets(await loadEvents(),listing)){
    for(const {market:m,threshold} of contracts){
      if((threshold===prior || threshold===prior-.25)!==priority)continue
      if(m && seconds(m.open_time)<=release-86400) await grab(m.ticker+'.json',candleURL(m.ticker,release))
    }
    console.log(date,Object.keys(manifest).length)
  }
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'})
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(!process.argv[2] || process.argv.length!==3) throw Error('Specify a new private directory')
  await collect(process.argv[2])
}
