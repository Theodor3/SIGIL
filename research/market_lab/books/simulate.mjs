/** Historical, offline simulation only. All internal returns are fractions. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const names = ["COP", "CVX", "OXY", "SLB", "XOM", "SPY", "USO", "UNG"];
export const rules = ["Consensus", "Contrarian", "Macro", "Transmission", "Adaptive"];
const stake = 0.25;
const fees = [0, 10, 25];
const periods = ["Full sample", "2022–23", "2024 onward"];
const labels = ["Costs erased gain","Early gain reversed","Recovered after day one",
  "Gained and beat basket","Beat basket in decline","Gained but trailed","Matched basket","Trailed in decline",
  "Finished flat"];
const splitDate = "2024-01-01";
const mean = a => a.reduce((sum, n) => sum+n, 0)/a.length;
const best = a => a.indexOf(Math.max(...a));
const fixed = (n, d=5) => Number(n.toFixed(d));
const pct = n => fixed(100*n);
const dayOK = d => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0,10)===d;
function requireThat(ok, why) {
  if (!ok) throw new Error(why);
}
const pos = x => Number.isFinite(x) && x>0;

export function parseFX(csv) {
  const [header,...lines] = csv.trim().split(/\r?\n/);
  requireThat(header.startsWith("Date,USD,"), "Expected ECB EUR/USD");
  const quotes = lines.map(line => {
    const [date,rate] = line.split(",");
    requireThat(dayOK(date) && pos(+rate), "Invalid ECB quote");
    return { date, rate:+rate };
  }).sort((a,b) => a.date.localeCompare(b.date));
  requireThat(quotes.every((q,i)=> !i || q.date>quotes[i-1].date), "Duplicate ECB date");
  return quotes;
}

export function validate(panel) {
  const days=Object.keys(panel.SPY).sort();
  requireThat(days.length>137, "Incomplete price history");
  for (let i=0; i<days.length; i++) {
    const d=days[i];
    requireThat(dayOK(d) && ![0,6].includes(new Date(d).getUTCDay()) &&
      (!i || Date.parse(d)-Date.parse(days[i-1])<=5*86400000), "Invalid US trading dates");
  }
  for (const n of names) {
    const series=panel[n];
    requireThat(series && Object.keys(series).length===days.length &&
      days.every(d=>Array.isArray(series[d]) && series[d].length===2 && series[d].every(pos)),
      "Missing or invalid open/close for "+n);
  }
  return days;
}

// Joint regression with intercept by centering every column.
export function loadings(x,y,z) {
  const avg=[x,y,z].map(mean);
  let xx=0,yy=0,xy=0,xz=0,yz=0;
  for (let i=0;i<x.length;i++) {
    const a=x[i]-avg[0], b=y[i]-avg[1], c=z[i]-avg[2];
    xx+=a*a; yy+=b*b; xy+=a*b; xz+=a*c; yz+=b*c;
  }
  const det=xx*yy-xy*xy;
  requireThat(det>1e-12*xx*yy, "Singular commodity exposures");
  return [(xz*yy-yz*xy)/det,(yz*xx-xz*xy)/det];
}

export function learn(history, date) {
  const used=history.filter(row=>row.exit<date).slice(-12);
  const scores=rules.slice(0,4).map((_,j)=>used.length?mean(used.map(w=>w.returns[w.picks[j]])):0);
  return { follows:used.length>=4?best(scores):0, learned:used.length, lastLearned:used.at(-1)?.exit??null };
}

export function signal(panel, days, fx, t, history) {
  const date=days[t];
  requireThat(t>=131 && date, "Insufficient price history");
  const idx=fx.findLastIndex(row=>row.date<date);
  requireThat(idx>=20 && Date.parse(date)-Date.parse(fx[idx].date)<=7*86400000 &&
    Date.parse(fx[idx].date)-Date.parse(fx[idx-20].date)<=40*86400000, "Missing or stale FX history");
  const euro=fx[idx].rate/fx[idx-20].rate-1;
  const change=(i,end,h)=>panel[names[i]][days[end]][1]/panel[names[i]][days[end-h]][1]-1;
  const trend=names.map((_,i)=>change(i,t,21));
  const fund=trend[6]>=trend[7]?6:7;
  const daily=i=>Array.from({length:126},(_,k)=>change(i,t-130+k,1)-change(5,t-130+k,1));
  const oil=daily(6), gas=daily(7);
  const oilMove=change(6,t,5)-change(5,t,5), gasMove=change(7,t,5)-change(5,t,5);
  const betas=names.slice(0,5).map((_,i)=>loadings(oil,gas,daily(i)));
  const forecasts=betas.map(([a,b])=>a*oilMove+b*gasMove);
  const selected=best(forecasts);
  const picks=[best(trend),trend.indexOf(Math.min(...trend)),euro>0&&trend[fund]>0?fund:5,selected];
  const learning=learn(history,date);
  picks.push(picks[learning.follows]);
  return {
    date, picks, ...learning, leader:pct(Math.max(...trend)), laggard:pct(Math.min(...trend)),
    fxDate:fx[idx].date, euro:pct(euro), fund, fundTrend:pct(trend[fund]),
    oil:pct(oilMove), gas:pct(gasMove), oilBeta:fixed(betas[selected][0]),
    gasBeta:fixed(betas[selected][1]), expected:pct(forecasts[selected]),
  };
}

export function outcome(gross,bps) {
  requireThat(Number.isFinite(gross) && gross>-1 && fees.includes(bps),"Invalid gross return or friction");
  const rate=bps/10000;
  const spent=stake/(1+rate);
  const friction=spent*rate*(2+gross);
  return { net:spent*gross-friction, friction };
}

export function diagnose(gross,early,equal,net) {
  if (gross>0 && net<=0) return 0;
  if (net===0) return 8;
  if (early>0 && gross<0) return 1;
  if (early<0 && net>0) return 2;
  if (gross>equal && net>0) return 3;
  if (gross>equal) return 4;
  if (gross===equal) return 6;
  return net>0 ? 5 : 7;
}

function review(rows, bps, j) {
  let equity=10000, peak=10000, draw=0, costs=0, wins=0, ahead=0, erased=0;
  const tape=rows.map(row=>{
    const gross=j===rules.length ? row.equal : row.returns[row.picks[j]];
    const early=j===rules.length ? mean(row.first) : row.first[row.picks[j]];
    const {net,friction}=outcome(gross,bps);
    const cost=friction*equity;
    const pnl=net*equity;
    equity+=pnl;
    peak=Math.max(peak,equity);
    draw=Math.min(draw,equity/peak-1);
    costs+=cost;
    wins+=Number(net>0);
    ahead+=Number(gross>row.equal);
    erased+=Number(gross>0 && net<=0);
    return [fixed(100*net,10), diagnose(gross,early,row.equal,net)];
  });
  return { equity:fixed(equity,2), result:pct(equity/10000-1), draw:pct(draw), costs:fixed(costs,2), wins, ahead, erased, tape };
}

export function simulate(panel, days, fx, schedule) {
  const rows=[];
  for (const date of schedule) {
    const i=days.indexOf(date);
    requireThat(i>=131 && i+6<days.length && (!rows.length || rows.at(-1).exit<=days[i+1]), "Invalid or overlapping round");
    const s=signal(panel,days,fx,i,rows);
    const entry=days[i+1],exit=days[i+6];
    const move=t=>names.map(n=>panel[n][days[t]][0]/panel[n][entry][0]-1);
    const returns=move(i+6), first=move(i+2);
    rows.push({...s,entry,exit,first,returns,equal:mean(returns),alternative:best(returns)});
  }
  return rows;
}

export function summarize(rows) {
  requireThat(rows.length && rows.every(r=>r.date>="2022-01-01"), "No eligible trades");
  const data=rows.map(({first,returns,equal,...r})=>({...r,first:first.map(pct),returns:returns.map(pct),equal:pct(equal)}));
  // Reuse one series of net account returns and diagnoses across all time windows.
  const tests=fees.map(bps=>{
    const books=[...rules,"Equal basket"].map((_,j)=>{
      const {tape,...full}=review(rows,bps,j);
      const summaries=[full,...[false,true].map(late=>{
        const sample=rows.filter(r=>(r.date>=splitDate)===late);
        requireThat(sample.length,"Both periods required");
        const {tape:_,...summary}=review(sample,bps,j);
        return summary;
      })];
      return { summaries, tape };
    });
    return {bps,books};
  });
  // Freeze only the rule identity. Each rule still makes new picks on its own clock.
  // Its 2024-onward account is already in summaries[2] under every fee scenario.
  const frozen={cutoff:splitDate,...learn(rows,splitDate)};
  return {rows:data, tests, frozen};
}

export function timing(schedules) {
  return periods.map((_,p)=>{
    const periodsAtStart=schedules.map(rows=>rows.filter(r=>!p || (r.date>=splitDate)===(p===2)));
    const common=Math.min(...periodsAtStart.map(a=>a.length));
    requireThat(common>0,"Not enough data to compare schedule shifts");
    return {common,offsets:periodsAtStart.map((all,offset)=>{
      const trimmed=all.slice(0,common);
      const scores=fees.map(bps=>{
        const base=review(trimmed,bps,rules.length).result;
        return rules.map((_,j)=>fixed(review(trimmed,bps,j).result-base,4));
      });
      return {offset,start:trimmed[0].date,exit:trimmed.at(-1).exit,scores};
    })};
  });
}

export function build(panel,fx,events,quotes=[]) {
  const days=validate(panel);
  const first=days.findIndex(d=>d>="2022-01-01");
  requireThat(first>=131, "Archive needs warmup");
  const schedules=Array.from({length:5},(_,offset)=>days.filter((_,i)=>
    i>=first && (i-first)%5===offset && i+6<days.length));
  const fed=events.map(r=>r.date);
  requireThat(fed.length===32 && fed.every((date,i)=>date>="2022-01-01" && date<="2025-12-31" &&
    (!i || date>fed[i-1])), "Expected the 32 archived Fed dates");
  const reports=simulate(panel,days,fx,fed);
  // Quotes are annotations added after simulation. No signal or score can read them.
  const seen=new Set();
  for (const q of quotes) {
    const row=reports.find(r=>r.date===q.date);
    requireThat(row && !seen.has(q.date) && [q.cut,q.raise].every(n=>n===null||
      (Number.isFinite(n)&&n>=0&&n<=1)), "Invalid Kalshi context");
    seen.add(q.date);
    row.odds={cut:q.cut,raise:q.raise};
  }
  const normal=schedules.map(dates=>simulate(panel,days,fx,dates));
  return {
    edition:"cross-asset-v1",names,rules,stake,periods,labels,through:days.at(-1),
    weekly:summarize(normal[0]), timing:timing(normal), fed:summarize(reports),
  };
}

export function fromFiles(prices,ecb,meetings,odds) {
  const raw=[prices,ecb,meetings,...(odds?[odds]:[])].map(path=>readFileSync(path));
  const [panel,fx,fed,context]=raw.map(blob=>blob.toString("utf8"));
  return {...build(JSON.parse(panel),parseFX(fx),JSON.parse(fed).events,context?JSON.parse(context):[]),
    hashes:raw.map(b=>createHash("sha256").update(b).digest("hex"))};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [, ,prices,ecb,meetings,out,odds]=process.argv;
  if (!out) throw new Error("Supply ix-long.json ecb.csv fedEvents.json OUTPUT [signals.json]");
  writeFileSync(out,JSON.stringify(fromFiles(prices,ecb,meetings,odds))+"\n",{flag:"wx"});
}
