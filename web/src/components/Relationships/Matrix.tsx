import { useState } from "react";
import type { Panel, Stats } from "../../lib/relationshipMath";
import { caption, day, fmt, strength } from "./display";
import type { Measure } from "./display";

function tile(v:number|null,scale:number) {
  if(v===null)return {background:"#212739",color:"#9ba9bd"};
  const intensity=Math.min(1,Math.abs(v)/scale);
  const target=v>=0?[92,224,197]:[254,146,121];
  const rgb=[28,39,55].map((c,i)=>Math.round(c+(target[i]-c)*intensity));
  return {background:"rgb("+rgb.join(",")+")",color:intensity>(v>=0?.53:.62)?"#081722":"#eef5ff"};
}

export function Matrix({ panel, grid, a, b, end, measure, select }: {
  panel:Panel; grid:Stats[][]; a:number; b:number; end:number; measure:Measure;
  select:(a:number,b:number)=>void
}) {
  const [full,setFull]=useState(false);
  const [peek,setPeek]=useState<[number,number] | null>(null);
  const {symbols}=panel;
  const all=symbols.map((_,i)=>i);
  const peers=all.filter(i=>i!==a&&i!==b).sort((i,j)=>strength(grid[a][j])-strength(grid[a][i]));
  const visible=full?all:[a,b,...peers].slice(0,6);
  const scale=measure==="r" ? 1 : Math.max(1e-12,...visible.flatMap(i=>visible.map(j=>Math.abs(grid[i][j].cov??0))));
  const [c,d]=peek??[a,b];
  const stats=grid[c][d];
  const weighted=grid.flat().reduce((acc,v)=>acc+(v.cov??NaN),0)/symbols.length**2;
  const vol=Math.sqrt(Math.max(0,weighted));
  return <section className={"rel-card rel-matrix"+(full?" rel-full":"")} aria-label="Same-session matrix">
    <div className="rel-heading"><h2>{caption(measure)} matrix</h2>
      {symbols.length>6 && <button className="rel-link" onClick={()=>{setPeek(null);setFull(!full)}}>{full?"Collapse":"All "+symbols.length+" × "+symbols.length+" ↗"}</button>}
    </div>
    <div className="rel-note">{grid[a][b].n} sessions through {day(panel.dates[end-1])}</div>
    <div className="rel-heatwrap" onPointerLeave={()=>setPeek(null)}>
      <table className="rel-heat" aria-label={caption(measure)+" by ticker"}>
        <thead><tr><th scope="col" aria-label="Ticker"/>{visible.map(i=><th key={i} scope="col">{symbols[i]}</th>)}</tr></thead>
        <tbody>{visible.map(i=><tr key={i}><th scope="row">{symbols[i]}</th>
          {visible.map(j=>{
            const v=grid[i][j][measure], label=symbols[i]+" / "+symbols[j]+" "+caption(measure).toLowerCase()+" "+fmt(v);
            const picked=i===a&&j===b || i===b&&j===a;
            return <td key={j}><button style={tile(v,scale)} aria-label={label} aria-pressed={picked} disabled={i===j}
              onFocus={()=>setPeek([i,j])} onBlur={()=>setPeek(null)}
              onPointerEnter={()=>setPeek([i,j])} onClick={()=>{setPeek(null);select(i,j)}}>
              {v===null?"—":measure==="r"?v.toFixed(2).replace(/^(-?)0\./,"$1."):Math.abs(v)<.005&&v!==0?"≈0":v.toFixed(2)}
            </button></td>;
          })}</tr>)}</tbody>
      </table>
    </div>
    <div className="rel-heatkey"><span>{fmt(-scale,2)}</span><i/><span>{fmt(scale,2)}</span></div>
    <div className="rel-detail"><b>{symbols[c]} / {symbols[d]}</b><span>r {fmt(stats.r)}</span><span>Cov {fmt(stats.cov)} pp²</span></div>
    <div className="rel-note">{!full&&symbols.length>6?"Pair + closest peers by |r|. ":""}Select a cell to inspect a pair.
      {Number.isFinite(vol)&&<> Equal weight across all {symbols.length} tickers had <b>{vol.toFixed(2)}%</b> daily volatility.</>}</div>
  </section>;
}
