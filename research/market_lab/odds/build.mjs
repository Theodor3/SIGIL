import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { candleURL, endpoint, loadEvents, sha, targets, seconds } from './archive.mjs'
import { score, summarize, sensitivity, robustness, directions } from './score.mjs'

export async function build(raw){
  const read=name=>readFileSync(join(raw,name))
  const manifest=JSON.parse(read('manifest.json'))
  const receipt={}
  function verify(name,url){
    const value=read(name)
    const hash=sha(value)
    if(manifest[name]?.url!==url || hash!==manifest[name]?.hash) throw Error('Receipt mismatch '+name)
    receipt[name]=hash
    return JSON.parse(value)
  }
  const events=await loadEvents()
  if(events.length!==32 || events[0].date!=='2022-01-26'|| events[31].date!=='2025-12-10')throw Error('Calendar changed')
  const list=verify('list.json',endpoint+'?series_ticker=KXFED&limit=1000')
  const plans=targets(events,list)
  const files=new Map()
  for(const {contracts,release} of plans)for(const {market:m} of contracts){
    if(!m || seconds(m.open_time)>release-86400)continue
    const bars=verify(m.ticker+'.json',candleURL(m.ticker,release))
    if(bars.ticker!==m.ticker || files.has(m.ticker))throw Error('Unexpected candle identity')
    files.set(m.ticker,bars)
  }
  const rows=score(plans,events,t=>files.get(t))
  const stress=sensitivity(rows)
  const summary={
    version:'fed-thresholds-1',archived:manifest['list.json'].received.slice(0,10),
    archiveHash:sha(JSON.stringify(receipt)),eventsHash:sha(JSON.stringify(events)),
    candles:files.size,
    calendar:rows.map(({contracts,...meeting})=>({...meeting,strikes:contracts.map(c=>({threshold:c.threshold,ticker:c.ticker}))})),
    all:summarize(rows,false),stress,robustness:robustness(rows,stress.dates)
  }
  const signals=rows.map(r=>directions({date:r.date,rows:r.contracts.map(c=>c.day)}))
  return {summary,signals}
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [raw,output,privateSignals]=process.argv.slice(2)
  if(!raw || !output || process.argv.length>5)throw Error('Specify archive, new scorecard and optional private signals path')
  if(existsSync(output) || (privateSignals && (existsSync(privateSignals) || resolve(output)===resolve(privateSignals))))
    throw Error('Use distinct, new output files')
  const {summary,signals}=await build(raw)
  for(const clock of ['day','week']){
    const {meetings,...rest}=summary.all[clock]
    console.log(clock,rest)
  }
  console.log(summary.all.paired,summary.stress,summary.robustness)
  writeFileSync(resolve(output),JSON.stringify(summary)+'\n',{flag:'wx'})
  if(privateSignals)writeFileSync(resolve(privateSignals),JSON.stringify(signals),{flag:'wx'})
}
