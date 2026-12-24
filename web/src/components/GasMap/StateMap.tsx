import { useState } from "react";
import { descriptions, layers, legend, mapValue, states, type Layer, type readWeek } from "./demand";

type Props = {
  active: typeof states[number];
  pick: (code:string)=>void;
  layer: Layer;
  change: (layer:Layer)=>void;
  snap: NonNullable<ReturnType<typeof readWeek>>;
};

// Interior labels in the shared planting map's projection. Use the selector for small states.
const labels:Record<string,[number,number]> = {
  AL:[504,473],AZ:[-52,395],AR:[382,425],CA:[-192,263],CO:[106,289],FL:[620,558],
  GA:[580,470],ID:[-40,126],IL:[444,276],IN:[505,281],IA:[357,228],KS:[254,319],
  KY:[537,345],LA:[381,519],ME:[821,88],MI:[524,171],MN:[342,117],MS:[441,479],
  MO:[377,326],MT:[64,54],NE:[235,235],NV:[-112,220],NM:[70,403],NY:[708,165],
  NC:[667,386],ND:[231,75],OH:[574,268],OK:[265,403],OR:[-154,99],PA:[674,233],
  SC:[629,428],SD:[228,156],TN:[515,393],TX:[218,509],UT:[-15,260],VA:[667,324],
  WA:[-133,5],WV:[615,311],WI:[427,157],WY:[84,177]
};
const dark = new Set(["#454fa8","#377fbd","#237b77","#165556","#6556af","#493285","#374954"]);
const units={heating:"HDD difference",deliveries:"Bcf · January",forecast:"Outlook",storage:"Bcf drawn",producers:"Q1 footprint"};

export default function StateMap({active,pick,layer,change,snap}:Props) {
  const [hover,setHover] = useState<typeof active|null>(null);
  const current=hover??active;
  const colors=legend[layer];
  return <section className="gm-geo" aria-label="Map of the Lower 48">
    <div className="gm-controls" role="group" aria-label="Map layer">
      { (["forecast","heating","deliveries","storage","producers"] as Layer[]).map(key=>
        <button key={key} type="button" aria-pressed={layer===key} onClick={()=>change(key)}>{layers[key]}</button>) }
    </div>
    <div className="gm-readout"><b>{current.state}</b><span>{mapValue(current.code,layer,snap)[1]}</span></div>
    <svg className="gm-us" viewBox="-275 -70 1155 780" role="group"
      aria-label={layers[layer]+" by state"} onPointerLeave={()=>setHover(null)} onBlur={()=>setHover(null)}>
      {states.map(st=>{
        const [idx,value]=mapValue(st.code,layer,snap);
        return <path key={st.code} role="button" tabIndex={st===active?0:-1}
          aria-pressed={st===active} aria-label={st.state} aria-description={value}
          d={st.path} fill={colors[idx][1]}
          onPointerEnter={e=>{if(e.pointerType==="mouse")setHover(st)}} onPointerLeave={()=>setHover(null)}
          onFocus={()=>setHover(st)} onClick={()=>{setHover(null);pick(st.code)}}
          onKeyDown={event=>{
            if (event.key==="Enter" || event.key===" ") {
              event.preventDefault();
              pick(st.code);
            } else if (["ArrowRight","ArrowLeft","ArrowUp","ArrowDown"].includes(event.key)) {
              event.preventDefault();
              const direction=event.key==="ArrowRight" || event.key==="ArrowDown"?1:-1;
              const i=(states.indexOf(st)+direction+states.length)%states.length;
              event.currentTarget.parentElement?.querySelectorAll<SVGPathElement>("path[role=button]")[i]?.focus();
            }
          }}>
          <title>{st.state} · {value}</title>
        </path>;
      })}
      <path className="gm-selection" aria-hidden="true" d={active.path} fill="none" pointerEvents="none"/>
      {states.map(({code})=>{
        const xy=labels[code];
        if (!xy) return null;
        const color=colors[mapValue(code,layer,snap)[0]][1];
        return <text key={code} aria-hidden="true" x={xy[0]} y={xy[1]} textAnchor="middle"
          dominantBaseline="central" fill={dark.has(color)?"#fff":"#0c2430"}>{code}</text>;
      })}
    </svg>
    <div className="gm-legend"><b>{units[layer]}</b>
      {colors.map(([label,color])=><span key={label}><i style={{background:color}}/>{label}</span>)}
    </div>
    <p className="gm-note">{descriptions[layer]}</p>
  </section>;
}
