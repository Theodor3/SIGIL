// Independent check of the released data artifacts. No network, app imports or trading.
// Usage: node audit.mjs [raw-data-root] [web/src/data] [audit-output-folder]
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const here=dirname(fileURLToPath(import.meta.url))
const [raw=join(here,'../work'), app=join(here,'../sigil/web/src/data'), dest=here]=process.argv.slice(2)
const read=(...p)=>readFileSync(join(...p)), json=(...p)=>JSON.parse(read(...p))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const iso=d=>new Date(d).toISOString().slice(0,10)
const day=(d,n)=>iso(Date.parse(d)+86400000*n), dow=d=>new Date(d).getUTCDay()
const year=d=>Number(d.slice(0,4)), dist=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/86400000
const fn=(x,n=5)=>+x.toFixed(n)
const replay=json(app,'cornReplay.json'), market=json(app,'crossMarket.json')
const {rows}=replay, years=[...new Set(rows.map(r=>year(r.week)))]

// Read the header, the column years and the aggregate independently of the Python parser.
const reports=new Map(), excluded=[], files=readdirSync(join(raw,'usda')).filter(f=>f.endsWith('.txt'))
assert.equal(files.length, Object.keys(replay.receipts).length)
for(const file of files){
  const issue=file.slice(0,10), bytes=read(raw,'usda',file), receipt=json(raw,'usda',file+'.receipt')
  assert.deepEqual(receipt,replay.receipts[issue])
  assert.equal(receipt.sha256,digest(bytes))
  assert.equal(new URL(receipt.url).hostname,'esmis.nal.usda.gov')
  const lines=bytes.toString('latin1').split(/\r?\n/).map(s=>s.trim())
  const idx=lines.findIndex(s=>/^Corn Planted\s*-\s*Selected States$/i.test(s))
  if(idx===-1){excluded.push(issue);continue}
  const dates=lines.slice(idx,idx+14).find(s=>s.startsWith('State ')).split(':').slice(1)
  const ys=lines.slice(idx,idx+14).find(s=>/^:\s*20\d\d\s*:/.test(s)).split(':').slice(1)
  assert.deepEqual(ys.slice(0,3).map(Number),[year(issue)-1,year(issue),year(issue)])
  const [prior,week]=[1,2].map(i=>iso(dates[i].trim()+' '+ys[i].trim()+' UTC'))
  assert.equal(day(prior,7),week)
  assert.equal(dow(week),0)
  assert.ok(issue>week && issue<=day(week,4),issue)
  assert.equal(iso(lines.find(s=>s.startsWith('Released ')).split(', by')[0].slice(9)+' UTC'),issue)
  const data=lines.slice(idx,idx+39).filter(s=>/^[\w ]+\.+:/.test(s))
  assert.equal(data.length,19,issue)
  assert.match(data[18],/^18 States /)
  const fields=data[18].split(':')[1].trim().split(/\s+/)
  assert.equal(fields.length,4)
  const pct=s=>s==='-'?0:s==='(NA)'?null:Number(s)
  const current=pct(fields[2]), prev=pct(fields[1])
  assert.ok(Number.isInteger(current)&&current>=0&&current<=100)
  assert.ok(!reports.has(week),issue)
  reports.set(week,{issue,week,current,prev,url:receipt.url})
}
assert.deepEqual(excluded.sort(),replay.excludedFiles.map(r=>r[0]).sort())
assert.equal(reports.size,replay.summary.editions)
const pairs=[...reports.values()].flatMap(r=>{
  const next=reports.get(day(r.week,7))
  return next?[{...r,next,gain:next.current-r.current}]:[]
})
const median=arr=>{
  const a=[...arr].sort((x,y)=>x-y)
  return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2
}
function forecast(pair,dropYear=null){
  const matches=[]
  for(let y=year(pair.week)-5;y<year(pair.week);y++){
    if(y===dropYear)continue
    const ref=y+pair.week.slice(4), gap=r=>dist(ref,r.week)
    const candidates=pairs.filter(c=>year(c.week)===y&&gap(c)<=14)
    if(!candidates.length)continue
    assert.ok(candidates.every(c=>c.next.issue<pair.issue))
    const d=r=>Math.abs(r.current-pair.current)
    const season=(a,b)=>gap(a)-gap(b)||a.week.localeCompare(b.week)
    const cal=candidates.sort(season)[0]
    const prog=candidates.sort((a,b)=>d(a)-d(b)||season(a,b))[0]
    matches.push([prog.week,prog.gain,cal.week,cal.gain])
  }
  if(matches.length<3)return null
  const add=k=>Math.min(100,pair.current+Math.max(0,median(matches.map(m=>m[k]))))
  return {week:pair.week,predicted:add(1),benchmark:add(3),actual:pair.next.current,comparisons:matches}
}
const test=pairs.filter(c=>year(c.week)>=2017).sort((a,b)=>a.week.localeCompare(b.week))
assert.deepEqual(test.filter(c=>forecast(c)).map(c=>c.week),rows.map(r=>r.week))
for(const row of rows){
  const r=test.find(c=>c.week===row.week)
  const expected={...forecast(r),current:r.current,prior:r.prev,asOf:r.issue,sourceUrl:r.url,
    targetWeek:r.next.week,targetAsOf:r.next.issue,targetUrl:r.next.url,
    revision:r.next.prev!==null&&r.next.prev!==r.current}
  for(const k of Object.keys(expected))assert.deepEqual(row[k],expected[k],row.week+' '+k)
}
function score(a){
  const err=key=>a.reduce((s,r)=>s+Math.abs(r[key]-r.actual),0)/a.length
  const mae=err('predicted'), benchmarkMae=err('benchmark')
  return {n:a.length,mae:fn(mae),benchmarkMae:fn(benchmarkMae),gain:fn(benchmarkMae-mae)}
}
const all=score(rows)
assert.equal(all.mae,replay.summary.mae)
assert.equal(all.benchmarkMae,replay.summary.benchmarkMae)
const seasons=years.map(y=>({
  year:y,...score(rows.filter(r=>year(r.week)===y)),
  omit:score(rows.filter(r=>year(r.week)!==y)),
  omitAndRefit:score(test.filter(r=>year(r.week)!==y).map(r=>forecast(r,y)).filter(Boolean))
}))

// Independent local session calendar restricted to the evaluated spring windows.
const goodFriday=['2017-04-14','2018-03-30','2019-04-19','2020-04-10','2021-04-02',
                  '2022-04-15','2023-04-07','2024-03-29','2025-04-18','2026-04-03']
const memorial=y=>{let d=y+'-05-31';while(dow(d)!==1)d=day(d,-1);return d}
const closures=new Set([...goodFriday,...years.map(memorial),'2022-06-20','2023-06-19',
                        '2024-06-19','2025-06-19','2026-06-19'])
const nextSession=d=>{
  assert.ok(year(d)>=2017&&year(d)<=2026&&d.slice(5)>='04-01'&&d.slice(5)<'06-25')
  do{d=day(d,1)}while([0,6].includes(dow(d))||closures.has(d))
  return d
}
const et=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',dateStyle:'short'})
const bars={}
for(const sym of ['CORN','DBA','SPY']){
  const file=sym+'.json', b=read(raw,'feeds',file)
  assert.equal(digest(b),market.sources[file].hash)
  const panel=JSON.parse(b).chart.result[0]
  assert.equal(panel.meta.symbol,sym)
  assert.equal(panel.meta.currency,'USD')
  const vals=panel.indicators.adjclose[0].adjclose
  assert.equal(vals.length,panel.timestamp.length)
  bars[sym]=new Map(panel.timestamp.map((t,i)=>[et.format(new Date(t*1000)),vals[i]]))
  assert.equal(bars[sym].size,vals.length)
}
assert.equal(market.cropEvents.length,rows.length)
assert.deepEqual(market.skips,[])
const tuesday=[]
for(const [i,r] of rows.entries()){
  const e=market.cropEvents[i]
  const release=day(r.targetWeek,day(r.targetWeek,1)===memorial(year(r.targetWeek))?2:1)
  const entry=nextSession(release),exit=nextSession(nextSession(nextSession(entry)))
  assert.equal(release,r.targetAsOf)
  assert.equal(e.release,release)
  assert.equal(e.slow,r.actual<r.predicted)
  assert.equal(e.surprise,r.actual-r.predicted)
  assert.equal(e.entry,entry)
  assert.equal(e.exit,exit)
  if(i)assert.ok(market.cropEvents[i-1].exit<=entry)
  if(dow(release)===2)tuesday.push(release)
  for(const [sym,v] of Object.entries(bars)){
    assert.ok(v.get(entry)>0&&v.get(exit)>0)
    assert.ok(Math.abs(1e4*(v.get(exit)/v.get(entry)-1)-e[sym])<=0.0000051)
  }
}
function compound(events,cost){
  const trades=events.filter(e=>e.slow)
  const wealth=trades.reduce((v,e)=>v*(bars.CORN.get(e.exit)/bars.CORN.get(e.entry)-cost/1e4),1)
  return {trades:trades.length,totalPct:fn((wealth-1)*100,3)}
}
const fees=[0,10,25].map(bp=>({bp,...compound(market.cropEvents,bp)}))
for(const result of fees.slice(1)){
  const expected=market.cropResults[result.bp]['Slow weeks']
  assert.equal(expected.trades,result.trades)
  assert.equal(expected.totalPct,result.totalPct)
}
const audit={
  archiveFiles:files.length,editions:reports.size,excluded:excluded.length,
  forecasts:all.n,comparisonPairs:rows.reduce((s,r)=>s+r.comparisons.length,0),
  releaseCalendar:{delayedForMemorialDay:tuesday,matched:rows.length},
  overall:all,early:score(rows.filter(r=>year(r.week)<2023)),latest:score(rows.filter(r=>year(r.week)>=2023)),
  seasonsWon:seasons.filter(s=>s.gain>0).length,seasons,
  slowWeeksCORN:fees,
  scope:'Errors in percentage points. Positive gain favors the model. Omit removes one scoring year. OmitAndRefit also removes that year from subsequent comparisons, retaining the original five-year horizon and three-season minimum. No prospective or intraday availability claim.'
}
writeFileSync(join(dest,'sensitivity.json'),JSON.stringify(audit,null,2)+'\n')
console.log(JSON.stringify(audit))
