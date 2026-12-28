import { seconds } from './archive.mjs'

export function eligible(m,threshold,date,release,upper){
  if(!m)return 'Unlisted'
  const wording=/^If the upper bound of the target federal funds (?:rate|range)(?: published on the Federal Reserve's official website)? is greater than (?:than )?([0-9.]+)% following the Federal Reserve's ([A-Za-z]+ \d{1,2}, \d{4}) meeting, then the market resolves to Yes\.$/.exec(m.rules_primary)
  if(!wording || Number(wording[1])!==threshold || Date.parse(wording[2]+' UTC')!==Date.parse(date))return 'Rule'
  if(m.market_type!=='binary'||m.strike_type && m.strike_type!=='greater'||m.floor_strike!=null && m.floor_strike!==threshold ||
    !m.close_time.startsWith(date)|| !(seconds(m.close_time)<release && seconds(m.settlement_ts)>=release) ||
    m.status!=='finalized'||Number(m.expiration_value?.replace('%',''))!==upper||
    m.result!==(upper>threshold?'yes':'no')) return 'Mismatch'
  return null
}

export function quote(m,record,cutoff){
  if(!(seconds(m.open_time)<=cutoff && cutoff<seconds(m.close_time)))return {gap:'Closed'}
  if(record?.ticker!==m.ticker || !Array.isArray(record.candlesticks)) throw Error('Missing or mismatched candles '+m.ticker)
  let last=null
  for(const bar of record.candlesticks){
    if(!Number.isSafeInteger(bar.end_period_ts))throw Error('Invalid bar timestamp')
    if(bar.end_period_ts>cutoff)continue
    if(last && last.end_period_ts>=bar.end_period_ts)throw Error('Out of order or duplicate bars')
    last=bar
  }
  if(!last || last.end_period_ts<cutoff-21600 || last.end_period_ts<=seconds(m.open_time))return {gap:'Stale'}
  const bid=last.yes_bid?.close, ask=last.yes_ask?.close
  if(bid==null||ask==null||bid===''||ask==='')return {gap:'One-sided'}
  const lo=Number(bid),hi=Number(ask)
  if(!(lo>=0 && hi<=1 && lo<hi))return {gap:'Invalid'}
  if(lo===0 || hi===1)return {gap:'One-sided'}
  return {p:(lo+hi)/2,bid:lo,ask:hi,width:Math.round(1e4*(hi-lo))/100,ts:last.end_period_ts}
}

export function inspect(plan,event,recordFor,days){
  const {date,release,prior,contracts}=plan
  const cutoff=release-days*86400
  const out=contracts.map(({threshold,market:m})=>{
    const gap=eligible(m,threshold,date,release,event.upper_pct)
    const q=gap ? {gap} : quote(m,recordFor(m.ticker),cutoff)
    return {offset:Math.round(100*(threshold-prior)),...q}
  })
  return {date,cutoff,rows:out}
}

export function directions({date,rows}){
  const down=rows.find(r=>r.offset===-25)?.p,up=rows.find(r=>r.offset===0)?.p
  const cut=down!=null?1-down:null,raise=up??null
  if(cut!=null && raise!=null && cut+raise>1)return {date,cut:null,raise:null}
  return {date,cut,raise}
}

const mean=values=>values.length?values.reduce((s,x)=>s+x,0)/values.length:null
const rounded=v=>v==null?null:Number(v.toFixed(6))
const utc=t=>new Date(t*1000).toISOString().slice(0,16).replace('T',' ')

// Inputs are already in time order. Changes are in basis points.
export function score(plans,events,recordFor){
  const history=[]
  return plans.map((plan,i)=>{
    const event=events[i]
    if(event.date!==plan.date||!Number.isFinite(event.upper_pct))throw Error('Mismatched label')
    const realized=Math.round((event.upper_pct-plan.prior)*100)
    const week=inspect(plan,event,recordFor,7)
    const day=inspect(plan,event,recordFor,1)
    const contracts=plan.contracts.map(({market,threshold},j)=>{
      const {offset}=day.rows[j]
      const hit=Number(realized>offset)
      const past=(1+history.filter(move=>move>offset).length)/(history.length+2)
      const base={hold:(Number(offset<0)-hit)**2,past:(past-hit)**2}
      return {threshold,hit,base,ticker:market?.ticker??null,day:day.rows[j],week:week.rows[j]}
    })
    history.push(realized)
    return {date:plan.date,prior:plan.prior,upper:event.upper_pct,contracts,day:utc(day.cutoff),week:utc(week.cutoff)}
  })
}

const fields=['kalshi','hold','past']
export function averageMeetings(meetings){
  const scored=meetings.filter(m=>m.length>0)
  return Object.fromEntries(fields.map(k=>[k,rounded(mean(scored.map(m=>mean(m.map(c=>c[k])))))]))
}

function view(rows,clock,tight,paired=false){
  const kept=[],lost={}
  let n=0,narrow=0,aligned=0,reliable=0,strong=0
  const valid=q=>!q.gap && (!tight||q.width<=5)
  const meetings=rows.map(r=>{
    const scores=[]
    const bands=r.contracts.map(c=>{
      const q=c[clock]
      const gap=q.gap??(!valid(q)?'Wide':paired && !(valid(c.day)&&valid(c.week))?'Missing pair':null)
      if(gap){lost[gap]=1+(lost[gap]??0);return {gap,band:null,age:null}}
      n++
      if(q.width<=5)narrow++
      const correct=q.p>.5 && c.hit===1 || q.p<.5 && c.hit===0
      if(correct)aligned++
      if(Math.max(q.p,1-q.p)>=.9){
        if(correct)reliable++
        strong++
      }
      scores.push({...c.base,kalshi:(q.p-c.hit)**2})
      return {gap:null,band:Math.floor(q.p*10+1e-10),age:Math.round((Date.parse(r[clock].replace(' ','T')+':00Z')/1000-q.ts)/3600)}
    })
    kept.push(scores)
    return {bands,count:scores.length}
  })
  return {n,narrow,aligned,reliable,strong,lost,used:kept.filter(m=>m.length).length,
    ...averageMeetings(kept),meetings}
}

export function summarize(rows,tight){
  const paired=(clock)=>{
    const {n,used,kalshi}=view(rows,clock,tight,true)
    return {n,used,kalshi}
  }
  return {day:view(rows,'day',tight),week:view(rows,'week',tight),paired:{day:paired('day'),week:paired('week')}}
}

// Sensitivity check after viewing scores. The two most helpful dates are not a new test set.
export function sensitivity(rows){
  const gains=rows.map(r=>{
    const pairs=r.contracts.filter(c=>!c.week.gap&&!c.day.gap)
    return {date:r.date,gain:mean(pairs.map(c=>(c.week.p-c.hit)**2-(c.day.p-c.hit)**2))}
  }).filter(g=>g.gain!=null).sort((a,b)=>b.gain-a.gain)
  const total=gains.reduce((s,g)=>s+g.gain,0)
  const skip=gains.slice(0,2)
  return {dates:skip.map(g=>g.date),share:total>0?rounded(skip.reduce((s,g)=>s+g.gain,0)/total):null,
    lessTwo:rounded(mean(gains.slice(2).map(g=>g.gain))),
    improved:gains.filter(g=>g.gain>1e-10).length, worse:gains.filter(g=>g.gain< -1e-10).length}
}

// Exchange the two forecast clocks for whole meetings. Zeroes contribute
// identical copies to numerator and denominator, so enumerate only non-ties.
export function signFlips(deltas){
  const epsilon=1e-12
  if(!deltas.length || deltas.some(x=>!Number.isFinite(x)))throw Error('Missing meeting gains')
  const nonzero=deltas.filter(x=>Math.abs(x)>epsilon)
  if(nonzero.length>24)throw Error('Too many meetings for exact enumeration')
  const observed=Math.abs(nonzero.reduce((s,x)=>s+x,0))
  let extreme=0
  function count(i,sum){
    if(i===nonzero.length){
      if(Math.abs(sum)>=observed-epsilon)extreme++
      return
    }
    count(i+1,sum+nonzero[i])
    count(i+1,sum-nonzero[i])
  }
  count(0,0)
  return {extreme,permutations:2**nonzero.length,ties:deltas.length-nonzero.length}
}

function ladder(rows,clock){
  let checked=0
  const violations=[]
  for(const m of rows){
    const quotes=m.contracts.filter(c=>!c[clock].gap).sort((a,b)=>a.threshold-b.threshold)
    for(let i=0;i<quotes.length;i++)for(let j=i+1;j<quotes.length;j++){
      const lo=quotes[i],hi=quotes[j]
      checked++
      if(hi[clock].p>lo[clock].p+1e-12){
        violations.push({date:m.date,lower:lo.threshold,higher:hi.threshold})
      }
    }
  }
  return {checked,violations}
}

// Midpoint, same-side and outcome-dependent endpoints of a bounded
// forecast-error comparison. No quote sizes or fills are assumed.
export function robustness(rows,omit){
  const gains=[]
  for(const {date,contracts} of rows){
    const pairs=contracts.filter(c=>!c.week.gap&&!c.day.gap)
    if(!pairs.length)continue
    const side=(a,b)=>mean(pairs.map(c=>(c.week[a]-c.hit)**2-(c.day[b]-c.hit)**2))
    const bound=(a,b)=>mean(pairs.map(c=>
      (c.week[c.hit?b:a]-c.hit)**2-(c.day[c.hit?a:b]-c.hit)**2))
    gains.push({date,n:pairs.length,mid:side('p','p'),bid:side('bid','bid'),ask:side('ask','ask'),
      low:bound('bid','ask'),high:bound('ask','bid')})
  }
  function summary(group){
    if(!group.length)return null
    const avg=key=>rounded(mean(group.map(g=>g[key])))
    return {meetings:group.length,n:group.reduce((s,g)=>s+g.n,0),mid:avg('mid'),
      bid:avg('bid'),ask:avg('ask'),low:avg('low'),high:avg('high'),
      flip:signFlips(group.map(g=>g.mid))}
  }
  return {full:summary(gains),lessTwo:summary(gains.filter(g=>!omit.includes(g.date))),
    week:ladder(rows,'week'),day:ladder(rows,'day')}
}
