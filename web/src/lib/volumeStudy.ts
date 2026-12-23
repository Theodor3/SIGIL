import type { Tape } from "./equityTape";

export const rules = ["Momentum", "Volume", "Combined", "Basket"] as const;
type Rule = typeof rules[number];
const byName = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;

// Use all 36 symbols in the supplied file. A filtered view must never change the sample.
export function volumeStudy(tape:Tape,feeBp:0|10|25){
  if(tape.rows.length !== 36 || tape.omitted.length) return null;
  const dates=tape.rows[0].bars;
  const count=Math.floor((dates.length-23)/21);
  if(count<1 || tape.rows.some(r=>r.bars.length!==dates.length))return null;
  const windows=Array.from({length:count},(_,i)=>{
    const t=dates.length-2-(count-i)*21;
    const scores=tape.rows.map(({bars,ticker})=>({
      ticker, momentum:bars[t].adj/bars[t-21].adj-1,
      volume:bars[t].volume/(bars.slice(t-20,t).reduce((sum,b)=>sum+b.volume,0)/20),
    }));
    const rank=(key:"momentum"|"volume")=>[...scores].sort((a,b)=>b[key]-a[key]||byName(a.ticker,b.ticker)).map(r=>r.ticker);
    const m=rank("momentum"),v=rank("volume");
    const points=(ticker:string)=>m.indexOf(ticker)+v.indexOf(ticker)+2;
    const picks={
      Momentum:m.slice(0,6), Volume:v.slice(0,6),
      Combined:[...m].sort((a,b)=>points(a)-points(b)||byName(a,b)).slice(0,6),
      Basket:[...m].sort(byName)
    };
    const returns=new Map(tape.rows.map(({ticker,bars})=>[ticker,bars[t+22].adj/bars[t+1].adj-1]));
    const net=(rule:Rule)=>picks[rule].reduce((s,k)=>s+returns.get(k)!,0)/picks[rule].length-feeBp/10000;
    return {date:dates[t].date,entry:dates[t+1].date,exit:dates[t+22].date,picks,net};
  });
  const total=(rule:Rule)=>windows.reduce((value,w)=>value*(1+w.net(rule)),1)-1;
  const beats=(a:Rule,b:Rule)=>windows.filter(w=>w.net(a)>w.net(b)).length;
  return {windows,total,beats};
}
