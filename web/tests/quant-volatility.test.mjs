import test from "node:test";
import assert from "node:assert/strict";
import { equityVolatility } from "../src/components/QuantTerminal/volatility.ts";

const dates = Array.from({length:2301}, (_,i) =>
  new Date(Date.UTC(2016,11,22 + i)).toISOString().slice(0,10));
const stock = n => Array.from({length:n}, (_,i) => 90 + .06*i + (3 + 2*Math.cos(i/18))*Math.sin(i/2));
const market = n => Array.from({length:n}, (_,i) => 180 + .02*i + 2*Math.cos(i/6));
const run = (p, spy = market(p.length)) => equityVolatility(dates.slice(0,p.length),p,spy);
const close = (x,y,tol=1e-10) => assert.ok(Math.abs(x-y) <= tol, `${x} differs from ${y}`);
const avg = xs => xs.reduce((a,b) => a+b,0)/xs.length;
const rms = xs => Math.sqrt(252*avg(xs));

test("fixed 70/30 holdout, no overlapping outcomes, no raw arrays", () => {
  const result = run(stock(2301));
  assert.equal(result.trainN,317);
  assert.equal(result.testN,138);
  assert.equal(result.high.n + result.low.n,138);
  assert.equal(result.trainEnd,dates[1606]);
  assert.equal(result.split,dates[1610]);
  assert.equal(result.testEnd,dates[2300]);
  assert.ok(result.trainEnd < result.split);
  assert.equal(run(stock(90)).split, dates[63]);
  const check = value => {
    assert.equal(Array.isArray(value),false);
    if (value && typeof value === "object") Object.values(value).forEach(check);
    if (typeof value === "number") assert.ok(Number.isFinite(value));
  };
  check(result);
  assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
});

test("unseen outcomes cannot change first forecasts, threshold or fitted coefficients", () => {
  const p = stock(300), original = run(p);
  const shock = p.slice();
  for(let i=211;i<=239;i++) shock[i] *= 1 + (i%2 ? .3 : -.2);
  const changed = run(shock);
  assert.equal(changed.threshold,original.threshold);
  for (const m of ["rolling","ewma","har"]) {
    assert.equal(changed.scores[m].firstForecastVol,original.scores[m].firstForecastVol);
    assert.notEqual(changed.scores[m].qlike,original.scores[m].qlike);
  }
  // Same final 21 observations, same frozen HAR fit despite earlier test shocks.
  assert.equal(changed.scores.har.forecastVol,original.scores.har.forecastVol);

  const originShock = p.slice();
  originShock[210] *= 1.4;
  const atStart = run(originShock);
  assert.equal(atStart.scores.har.forecastVol,original.scores.har.forecastVol);
  assert.notEqual(atStart.scores.rolling.firstForecastVol,original.scores.rolling.firstForecastVol);
});

test("incomplete final window can change current estimates but never historical losses", () => {
  const p = stock(100), original = run(p);
  assert.equal(original.testEnd,dates[95]);
  p[99] *= 1.5;
  const changed = run(p);
  for(const m of ["rolling","ewma","har"]) assert.equal(changed.scores[m].qlike,original.scores[m].qlike);
  assert.deepEqual(changed.high,original.high);
  assert.deepEqual(changed.low,original.low);
  assert.notEqual(changed.vol21,original.vol21);
  assert.notEqual(changed.vol63,original.vol63);
});

test("constant squared log returns give calibrated variance, simple five-session returns and daily beta", () => {
  const p = Array.from({length:100},(_,i) => i%2 ? 200 : 100);
  const spy = p.map((_,i) => i%2 ? 125 : 100);
  const out = run(p,spy), annual = Math.log(2)*Math.sqrt(252);
  close(out.vol21,annual);
  close(out.vol63,annual);
  close(out.threshold,annual);
  close(out.correlation,1);
  close(out.beta,1.5/.45);
  for (const s of Object.values(out.scores)) {
    close(s.qlike,0);
    close(s.firstForecastVol,annual);
    close(s.forecastVol,annual);
  }
  // Three +100% and two -50% moves, paired with +25% and -20% SPY.
  assert.equal(out.low.n,5);
  assert.equal(out.high.n,0);
  assert.equal(out.high.absMove,null);
  close(out.low.signedMove,.4);
  close(out.low.absMove,.8);
  close(out.low.upRate,.6);
  close(out.low.spyMove,.07);
  close(out.low.spyAbsMove,.23);
  close(out.low.excess,.33);
  close(out.low.beatSpy,.6);
});

test("independent QLIKE calculation uses five daily squares and normalized EWMA", () => {
  const p = stock(300), result = run(p);
  const squares = p.slice(1).map((x,i) => (Math.log(x)-Math.log(p[i]))**2);
  const ewma = history => {
    const weights = history.map((_,i)=>.94**(history.length-i-1));
    return avg(history.map((v,i)=>v*weights[i]))/avg(weights);
  };
  const losses = {rolling:[],ewma:[]};
  for (let i=210;i+5<p.length;i+=5) {
    const future = avg(squares.slice(i,i+5));
    const predictions = {rolling:avg(squares.slice(i-21,i)),ewma:ewma(squares.slice(0,i))};
    for(const [m,f] of Object.entries(predictions)) {
      losses[m].push(Math.log(f)-Math.log(future)+future/f-1);
      if(i===210) close(result.scores[m].firstForecastVol,Math.sqrt(252*f));
    }
  }
  for(const m of Object.keys(losses)) close(result.scores[m].qlike,avg(losses[m]));
  close(result.vol21,rms(squares.slice(-21)));
  close(result.vol63,rms(squares.slice(-63)));
  close(result.scores.ewma.forecastVol, Math.sqrt(252*ewma(squares)));
});

test("frozen trailing RMS separates high and low windows without using SPY as a predictor", () => {
  const p = stock(300), spy = market(300), result = run(p,spy);
  const vol = t => rms(p.slice(t-20,t+1).map((v,i) => Math.log(v/p[t-21+i])**2));
  const training = [];
  for(let i=21;i+5<210;i+=5) training.push(vol(i));
  training.sort((a,b)=>a-b);
  const threshold = training[(training.length-1)/2];
  close(threshold,result.threshold);
  const high = [], low = [];
  for(let i=210;i+5<300;i+=5) (vol(i)>threshold?high:low).push(i);
  for(const [origins,summary] of [[high,result.high],[low,result.low]]) {
    assert.ok(summary.n>0);
    assert.equal(summary.n,origins.length);
    close(summary.absMove,avg(origins.map(i=>Math.abs(p[i+5]/p[i]-1))));
    close(summary.excess,avg(origins.map(i=>p[i+5]/p[i]-spy[i+5]/spy[i])));
  }
  const own = run(p,p);
  assert.deepEqual(own.scores,result.scores);
  close(own.beta,1);
  close(own.correlation,1);
  close(own.high.excess,0);
  close(own.low.beatSpy,0);
});

test("zero returns, floor and undefined exposures remain explicit", () => {
  const flat = Array(100).fill(100);
  const result = run(flat,flat);
  assert.equal(result.correlation,null);
  assert.equal(result.beta,null);
  assert.equal(result.vol21,0);
  assert.equal(result.low.upRate,0);
  assert.equal(result.low.beatSpy,0);
  assert.equal(result.high.n,0);
  for (const score of Object.values(result.scores)) {
    assert.equal(score.qlike,0);
    assert.equal(score.forecastVol,0);
  }
  const shock = flat.slice();
  shock[95] *= 1.1;
  const ratio = Math.log(1.1)**2/5/1e-12;
  close(run(shock).scores.rolling.qlike, (ratio-Math.log(ratio)-1)/5, 1e-6);
});

test("reject missing or misaligned histories and malformed dates before fitting", () => {
  assert.throws(()=>run(stock(63)),/64/);
  assert.throws(()=>run(stock(100),market(99)),/aligned/);
  const p = stock(100);
  for (const bad of [NaN,0,-1,Infinity]) {
    const malformed = p.slice();
    malformed[22] = bad;
    assert.throws(()=>run(malformed),/positive/);
    assert.throws(()=>run(p,malformed),/positive/);
  }
  for (const date of [dates[0],"2022-02-30","invalid"]) {
    const wrong = dates.slice(0,100);
    wrong[5] = date;
    assert.throws(()=>equityVolatility(wrong,p,p),/dates/);
  }
});
