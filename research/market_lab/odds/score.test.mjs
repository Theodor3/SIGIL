import test from 'node:test'
import assert from 'node:assert/strict'
import { targets, seconds, candleURL, sha } from './archive.mjs'
import { eligible, quote, averageMeetings, score, summarize, directions, sensitivity, signFlips, robustness } from './score.mjs'

const date='2023-03-22'
const release=seconds(date+'T18:00:00Z')
const cutoff=release-86400
const event={date,released_utc:date+'T18:00:00Z',upper_pct:.25}
const m={ticker:'FED-23MAR-T0.25',event_ticker:'FED-23MAR',status:'finalized',result:'no',market_type:'binary',
  floor_strike:.25,strike_type:'greater',expiration_value:'0.25%',open_time:'2023-01-01T14:00:00Z',
  close_time:date+'T17:55:00Z',settlement_ts:date+'T18:12:08Z',
  rules_primary:"If the upper bound of the target federal funds rate is greater than 0.25% following the Federal Reserve's March 22, 2023 meeting, then the market resolves to Yes."}
const candle=(end=0,bid='.10',ask='.14')=>({end_period_ts:cutoff+end,yes_bid:{close:bid},yes_ask:{close:ask}})
const pack=(...candlesticks)=>({ticker:m.ticker,candlesticks})
const plans=targets([event],{markets:[m]})

test('Match exact event and prior-rate grid without using the current outcome',()=>{
  assert.equal(plans[0].contracts[3].market,m)
  assert.deepEqual(plans,targets([{...event,upper_pct:1}],{markets:[m]}))
  assert.throws(()=>targets([event],{markets:[m,m]}))
  assert.throws(()=>targets([event],{markets:[m],cursor:'truncated'}))
  assert.throws(()=>candleURL('../test',release))
  assert.equal(new URL(candleURL(m.ticker,release)).searchParams.get('end_ts'),String(cutoff))
})

test('Check upper-bound rule, exact threshold, close, settlement and strict tie',()=>{
  assert.equal(eligible(m,.25,date,release,.25),null)
  for(const patch of [{result:'yes'},{rules_primary:m.rules_primary.replace('upper bound of the ','')},
    {rules_primary:m.rules_primary.replace('22,','23,')},{strike_type:'greater_or_equal'},
    {expiration_value:'.5%'},{floor_strike:.5},{close_time:date+'T21:00:00Z'}])
    assert.ok(eligible({...m,...patch},.25,date,release,.25))
})

test('Never use a future candle or reach behind a newer one-sided bar',()=>{
  const q=quote(m,pack(candle(-3600),candle(0),candle(3600,'.90','.96')),cutoff)
  assert.equal(q.ts,cutoff)
  assert.ok(Math.abs(q.p-.12)<1e-9)
  assert.equal(q.width,4)
  assert.equal(quote(m,pack(candle(-21601)),cutoff).gap,'Stale')
  assert.equal(quote(m,pack(candle(-21600)),cutoff).ts,cutoff-21600)
  assert.equal(quote(m,pack(candle(-3600),candle(0,'0')),cutoff).gap,'One-sided')
  assert.equal(quote(m,pack(candle(0,null)),cutoff).gap,'One-sided')
  assert.equal(quote(m,pack(candle(0,'.90','.1')),cutoff).gap,'Invalid')
  assert.throws(()=>quote(m,pack(candle(),candle()),cutoff))
  assert.throws(()=>quote(m,{ticker:'other',candlesticks:[]},cutoff))
})

test('Paired horizons use identical evidence. No later bar can be scored at seven days.',()=>{
  const rows=score(plans,[event],()=>pack(candle(-6*86400,'.1','.3'),candle()))
  const v=summarize(rows,false)
  assert.equal(v.day.kalshi,.0144)
  assert.equal(v.day.hold,0)
  assert.equal(v.day.past,.25)
  assert.equal(v.week.kalshi,.04)
  assert.equal(v.paired.week.n,1)
  const tight=summarize(rows,true)
  assert.equal(tight.day.n,1)
  assert.equal(tight.week.n,0)
  assert.equal(tight.week.kalshi,null)
  assert.equal(tight.paired.day.kalshi,null)
  assert.equal(tight.paired.week.n,0)
})

test('Six thresholds from one meeting do not outweigh a second meeting',()=>{
  const q=v=>({kalshi:v,hold:1,past:.25})
  assert.deepEqual(averageMeetings([[q(1)],[],Array(6).fill(q(0))]),{kalshi:.5,hold:1,past:.25})
})

test('A missing threshold remains missing. Discard incoherent direction pairs.',()=>{
  assert.deepEqual(directions({date,rows:[{offset:-25,p:.5}]}),{date,cut:.5,raise:null})
  assert.deepEqual(directions({date,rows:[{offset:-25,p:.3},{offset:0,p:.5}]}),{date,cut:null,raise:null})
})

test('History uses only previous decisions and does not leak the current result',()=>{
  const record=()=>pack(candle())
  const first=score(plans,[event],record)[0].contracts[3]
  const revised=structuredClone(plans)
  Object.assign(revised[0].contracts[3].market,{result:'yes',expiration_value:'.5'})
  const changed=score(revised,[{...event,upper_pct:.5}],record)[0].contracts[3]
  assert.deepEqual(first.day,changed.day)
  assert.equal(first.base.past,.25)
  assert.equal(changed.base.past,.25)
  assert.equal(changed.hit,1)
  assert.equal(first.hit,0)
})

test('Concentration removes entire meetings, including their nested thresholds',()=>{
  const row=(date,p,n)=>({date,contracts:Array(n).fill({week:{p},day:{p:0},hit:0})})
  const s=sensitivity([row('a',.8,1),row('b',.4,5),row('c',.5,1),row('d',0,1)])
  assert.deepEqual(s.dates,['a','c'])
  assert.equal(s.lessTwo,.08)
  assert.equal(s.improved,3)
})

test('Two-sided reference flips entire meetings, removes exact ties and includes equality',()=>{
  assert.deepEqual(signFlips([.1,.2,0,.3]),{extreme:2,permutations:8,ties:1})
  assert.deepEqual(signFlips([.2,-.2]),{extreme:4,permutations:4,ties:0})
  assert.deepEqual(signFlips([0,0]),{extreme:1,permutations:1,ties:2})
  assert.deepEqual(signFlips([3,2,-1]),{extreme:4,permutations:8,ties:0})
  for(const values of [[],[NaN],[Infinity],Array(25).fill(1)])assert.throws(()=>signFlips(values))
})

test('Quote bounds follow the resolution. Weight thresholds inside meetings first.',()=>{
  const lo={bid:.2,ask:.4,p:.3},hi={bid:.5,ask:.7,p:.6}
  const a={week:lo,day:hi,threshold:1,hit:1},b={week:hi,day:lo,threshold:2,hit:0}
  const unpaired={week:hi,day:{gap:'Stale'},threshold:0,hit:1}
  const check=robustness([{date:'a',contracts:[b,a,unpaired]},{date:'b',contracts:[a]}],['b'])
  assert.deepEqual(check.full,{meetings:2,n:3,mid:.315,bid:.345,ask:.285,low:.105,high:.525,
    flip:{extreme:2,permutations:4,ties:0}})
  assert.deepEqual(check.lessTwo,{meetings:1,n:2,mid:.3,bid:.3,ask:.3,low:.1,high:.5,
    flip:{extreme:2,permutations:2,ties:0}})
  assert.deepEqual(check.week,{checked:3,violations:[{date:'a',lower:1,higher:2}]})
  assert.deepEqual(check.day,{checked:1,violations:[]})
  assert.equal(robustness([{date:'a',contracts:[unpaired]}],[]).full,null)
})

test('Published study reconciles every gap, threshold and paired score count',async()=>{
  const {readFile}=await import('node:fs/promises')
  const d=JSON.parse(await readFile(new URL('../../../web/src/components/Markets/odds.json',import.meta.url)))
  assert.equal(d.calendar.length,32)
  for(const clock of ['day','week']){
    const group=d.all[clock]
    assert.equal(group.meetings.filter(m=>m.count>0).length,group.used)
    assert.equal(group.meetings.flatMap(m=>m.bands).filter(r=>r.band!=null).length,group.n)
    assert.equal(group.n+Object.values(group.lost).reduce((a,b)=>a+b,0),32*6)
    assert.ok(group.meetings.every(m=>m.bands.every(r=>r.gap!=null || (r.age>=0&&r.age<=6))))
    assert.equal(group.narrow,group.n)
  }
  const matched=d.all.day.meetings.map((m,i)=>m.bands.filter((b,j)=>b.band!=null&&d.all.week.meetings[i].bands[j].band!=null))
  for(const clock of ['day','week']){
    assert.equal(matched.filter(m=>m.length).length,d.all.paired[clock].used)
    assert.equal(matched.flat().length,d.all.paired[clock].n)
    assert.equal(d.robustness[clock].checked,d.all[clock].meetings.reduce((n,m)=>n+m.count*(m.count-1)/2,0))
  }
  const {full,lessTwo}=d.robustness
  assert.equal(full.meetings,d.all.paired.day.used)
  assert.equal(full.n,d.all.paired.day.n)
  assert.ok(Math.abs(full.mid-(d.all.paired.week.kalshi-d.all.paired.day.kalshi))<.000002)
  assert.equal(lessTwo.mid,d.stress.lessTwo)
  assert.equal(lessTwo.meetings,full.meetings-d.stress.dates.length)
  for(const g of [full,lessTwo]){
    assert.equal(g.flip.permutations,2**(g.meetings-g.flip.ties))
    assert.ok([g.bid,g.ask,g.mid].every(v=>v>=g.low&&v<=g.high))
  }
})

if(process.env.SIGIL_ODDS_ARCHIVE)test('Offline archive and all supplied receipt hashes reproduce the published scorecard',async()=>{
  const {build}=await import('./build.mjs')
  const {readFile}=await import('node:fs/promises')
  const current=await readFile(new URL('../../../web/src/components/Markets/odds.json',import.meta.url),'utf8')
  const {summary,signals}=await build(process.env.SIGIL_ODDS_ARCHIVE)
  assert.equal(JSON.stringify(summary)+'\n',current)
  assert.equal(signals.length,32)
  assert.equal(signals.filter(row=>row.cut!=null||row.raise!=null).length,15)
  assert.equal(sha(JSON.stringify(signals)),'a1f21f2fdddd56c54dfdfe395f6f28868d9dd05fa4f9a85aac3c0a68f13aedbf')
})
