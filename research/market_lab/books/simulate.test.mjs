import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {build, diagnose, fromFiles, learn, loadings, names, outcome, parseFX,
  signal, simulate, summarize, validate} from "./simulate.mjs";

const dataset=JSON.parse(readFileSync(new URL("../../../web/src/components/Markets/books.json",import.meta.url),"utf8"));
const near=(actual,expected,tol=1e-7)=>assert.ok(Math.abs(actual-expected)<=tol,actual+" vs "+expected);
const dates=[];
for(let t=Date.UTC(2021,0,1);t<=Date.UTC(2025,11,31);t+=86400000) {
  if(![0,6].includes(new Date(t).getUTCDay())) dates.push(new Date(t).toISOString().slice(0,10));
}
const panel=Object.fromEntries(names.map((name,j)=>[name,Object.fromEntries(dates.map((d,i)=>{
  const price=100+Math.sin(i/(1+j))*4+Math.cos((i+1)/(j+2))+0.02*i;
  return [d,[price-0.2,price]];
}))]));
const fx=dates.map((date,i)=>({date,rate:1+0.01*Math.sin(i/40)}));
const calendar=Array.from({length:32},(_,i)=>({date:dates[280+32*i]}));
const tape=simulate(panel,dates,fx,calendar.map(r=>r.date));

test("malformed or missing price and FX observations stop scoring",()=>{
  assert.deepEqual(validate(panel),dates);
  const broken=structuredClone(panel);
  broken.USO[dates[200]][0]=0;
  assert.throws(()=>validate(broken),/invalid open/);
  delete broken.USO[dates[200]];
  assert.throws(()=>validate(broken),/invalid open/);
  assert.throws(()=>parseFX("Date,USD,\n2022-01-01,N/A,"),/Invalid/);
  assert.throws(()=>parseFX("Date,USD,\n2022-01-01,1,\n2022-01-01,1,"),/Duplicate/);
  assert.throws(()=>signal(panel,dates,fx.slice(0,260),280,[]),/stale/);
  assert.throws(()=>simulate(panel,dates,fx,[dates[280],dates[284]]),/overlap/);
  assert.throws(()=>simulate(panel,dates,fx,[dates.at(-6)]),/overlap/);
});

test("the first decision ignores same-day ECB, future prices and outcomes",()=>{
  const original=tape[0];
  const changed=structuredClone(panel);
  const currency=structuredClone(fx);
  for(let i=280;i<dates.length;i++){
    currency[i].rate+=1;
    if(i>280) for(const name of names) changed[name][dates[i]]=[300,200];
  }
  const next=signal(changed,dates,currency,280,tape.slice(1));
  for(const field in next) assert.deepEqual(next[field],original[field]);
  assert.equal(next.fxDate,dates[279]);
  assert.equal(next.learned,0);
  const prior21=names.map(n=>panel[n][dates[280]][1]/panel[n][dates[259]][1]-1);
  assert.equal(next.picks[0],prior21.indexOf(Math.max(...prior21)));
  assert.equal(next.picks[1],prior21.indexOf(Math.min(...prior21)));
  assert.equal(next.picks[2],currency[279].rate>currency[259].rate&&Math.max(...prior21.slice(6))>0?
    (prior21[6]>=prior21[7]?6:7):5);
  assert.equal(next.picks[4],next.picks[0]);
});

test("the next open and fifth subsequent open determine gross outcome, independent of closing prices",()=>{
  assert.equal(tape[0].entry,dates[281]);
  assert.equal(tape[0].exit,dates[286]);
  for(const [j,n] of names.entries()){
    near(tape[0].returns[j],panel[n][dates[286]][0]/panel[n][dates[281]][0]-1);
    near(tape[0].first[j],panel[n][dates[282]][0]/panel[n][dates[281]][0]-1);
  }
});

test("joint commodity coefficients recover a known synthetic relation, excluding the intercept",()=>{
  const x=[.03,.04,.05,.02,.08],y=[.05,.07,-.01,0,-.02];
  const [a,b]=loadings(x,y,x.map((v,i)=>3*v-y[i]/2+.001));
  near(a,3);
  near(b,-.5);
  assert.throws(()=>loadings(x,x,y),/Singular/);
});

test("adaptive uses up to twelve completed outcomes and excludes exit day and future",()=>{
  const history=dates.slice(0,18).map((d,i)=>({
    exit:d,returns:[i<4?1:0,i===16?40:0,.1,i===17?90:0],picks:[0,1,2,3]
  }));
  assert.equal(learn(history,dates[3]).follows,0);
  assert.equal(learn(history,dates[4]).follows,0);
  assert.deepEqual(learn(history,dates[16]),{follows:2,learned:12,lastLearned:dates[15]});
  assert.equal(learn(history,dates[17]).follows,1);
  const successive=simulate(panel,dates,fx,[280,285,290,295,300,305].map(i=>dates[i]));
  assert.deepEqual(successive.map(row=>row.learned),[0,0,1,2,3,4]);
});

test("costs are levied on both sides with different sale notional, 75% untouched",()=>{
  for(const v of [-.9,0,.8])for(const bps of [0,10,25]){
    const b=10000,price=23.5,f=bps/10000;
    const units=2500/(price*(1+f)),gross=units*price*(1+v);
    const actual=outcome(v,bps);
    near(7500+gross*(1-f),b*(1+actual.net));
    near(f*(price*units+gross),b*actual.friction);
  }
  assert.equal(dataset.labels[diagnose(.001,.001,-.1,outcome(.001,10).net)],"Costs erased gain");
  assert.throws(()=>outcome(-1,10),/Invalid/);
});

test("adding a quote never changes any simulation or fills missing probabilities",()=>{
  const plain=build(panel,fx,calendar,[]);
  const quote={date:calendar[0].date,raise:null,cut:.25};
  const feed=build(panel,fx,calendar,[quote]);
  assert.deepEqual(feed.fed.tests,plain.fed.tests);
  assert.deepEqual(feed.weekly,plain.weekly);
  assert.deepEqual(feed.fed.rows[0].odds,{cut:.25,raise:null});
  assert.throws(()=>build(panel,fx,calendar,[quote,quote]),/Invalid Kalshi/);
  assert.throws(()=>build(panel,fx,calendar,[{...quote,cut:2}]),/Invalid Kalshi/);
  assert.throws(()=>build(panel,fx,calendar.slice(1)),/32 archived/);
});

test("split-period accounting resets capital and keeps earlier learned information",()=>{
  const summary=summarize(tape);
  for(const scenario of summary.tests)for(const b of scenario.books){
    const [full,early,late]=b.summaries;
    near((1+early.result/100)*(1+late.result/100),1+full.result/100,1e-6);
  }
  assert.equal(summary.rows.find(r=>r.date>"2024").learned,12);
});

test("reconcile the entire shipped replay from rounded gross moves and an independent cash ledger",()=>{
  assert.equal(dataset.weekly.rows.length,249);
  assert.equal(dataset.fed.rows.length,32);
  for(const sample of [dataset.weekly,dataset.fed]){
    for(const [i,r] of sample.rows.entries()){
      assert.ok(r.fxDate<r.date && r.date<r.entry && r.entry<r.exit && r.exit<=dataset.through);
      assert.ok(!i || sample.rows[i-1].exit<=r.entry);
      assert.ok(!r.lastLearned || r.lastLearned<r.date);
      assert.equal(r.picks[4],r.picks[r.follows]);
      near(r.equal,r.returns.reduce((v,n)=>v+n/8,0),.000011);
    }
    for(const t of sample.tests)for(const [j,b] of t.books.entries())for(let p=0;p<3;p++){
      let balance=10000,peak=10000,dd=0,cost=0,hits=0,wins=0,erased=0;
      for(const [i,r] of sample.rows.entries()){
        if(p>0 && (r.date>="2024-01-01")!==(p===2))continue;
        const gross=j===5?r.equal:r.returns[r.picks[j]];
        const fee=t.bps/10000;
        const cash=balance*.75;
        const paid=(balance-cash)/(1+fee);
        const sale=paid*(1+gross/100);
        cost+=(paid+sale)*fee;
        const next=cash+sale*(1-fee);
        near(b.tape[i][0],100*(next/balance-1),.000002);
        assert.ok(dataset.labels[b.tape[i][1]]);
        hits+=Number(gross>r.equal);
        wins+=Number(next>balance);
        erased+=Number(next<=balance&&gross>0);
        balance=next;
        peak=Math.max(peak,balance);
        dd=Math.min(dd,balance/peak-1);
      }
      const summary=b.summaries[p];
      near(summary.equity,balance,.02);
      near(summary.costs,cost,.02);
      near(summary.draw,dd*100,.0001);
      assert.equal(summary.ahead,hits);
      assert.equal(summary.wins,wins);
      assert.equal(summary.erased,erased);
    }
  }
});

test("a flat account without friction is not a decline",()=>{
  assert.equal(dataset.labels[diagnose(0,.01,.04,0)],"Finished flat");
  const i=dataset.weekly.rows.findIndex(row=>row.date==="2025-01-14");
  const [net,reason]=dataset.weekly.tests[0].books[0].tape[i];
  assert.equal(net,0);
  assert.equal(dataset.labels[reason],"Finished flat");
  assert.ok(dataset.weekly.tests[1].books[0].tape[i][0]<0);
});

test("fixed comparison locks the last eligible 2023 selector, disregarding later exits",()=>{
  for(const [sample,rule,through,advantage] of [
    [dataset.weekly,2,"2023-12-22",6.41751],
    [dataset.fed,3,"2023-12-21",-.07648],
  ]){
    const {cutoff}=sample.frozen;
    assert.deepEqual(sample.frozen,{cutoff:"2024-01-01",follows:rule,learned:12,lastLearned:through});
    const polluted=sample.rows.map(r=>r.exit<cutoff?r:{...r,returns:Array(names.length).fill(0).map((_,i)=>i*9999)});
    assert.equal(learn(polluted,cutoff).follows,rule);
    const history=sample.rows.filter(r=>r.exit<cutoff).slice(-12);
    const means=[0,1,2,3].map(j=>history.reduce((s,r)=>s+r.returns[r.picks[j]]/12,0));
    assert.equal(means.indexOf(Math.max(...means)),rule);
    for(const {bps,books} of sample.tests){
      const fixed=books[rule].summaries[2].result;
      const adaptive=books[4].summaries[2].result;
      const later=sample.rows.findIndex(r=>r.date>=cutoff);
      const net=books[rule].tape.slice(later).reduce((cash,[ret])=>cash*(1+ret/100),100)-100;
      near(fixed,net,.000006);
      if(bps===10) near(adaptive-fixed,advantage);
    }
  }
});

test("timing shifts trim every schedule to the same count and reproduce the main schedule with its final round omitted",()=>{
  const {offsets,common}=dataset.timing[0];
  assert.equal(common,248);
  assert.equal(offsets.length,5);
  assert.deepEqual(offsets.map(t=>t.start),[3,4,5,6,7].map(i=>"2022-01-0"+i));
  assert.equal(offsets[0].exit,dataset.weekly.rows[common-1].exit);
  for(const [i,t] of dataset.weekly.tests.entries()){
    const growth=t.books.map(book=>book.tape.slice(0,common).reduce((x,[ret])=>x*(1+ret/100),100));
    offsets[0].scores[i].forEach((v,j)=>near(v,growth[j]-growth[5],.000061));
  }
});

if(process.env.SIGIL_BOOK_INPUT) test("regenerate the shipped archive from private local inputs",()=>{
  const dir=process.env.SIGIL_BOOK_INPUT;
  const actual=fromFiles(dir+"/ix-long.json",dir+"/ecb.csv",dir+"/fedEvents.json",dir+"/signals.json");
  assert.deepEqual(JSON.parse(JSON.stringify(actual)),dataset);
});
