import {useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {FollowUp,series} from "../src/components/Spillovers";
import records from "local:records";

function Page({index,print}:{index:number;print:boolean}){
  const current=series[index];
  const study=records.find((r:{id:string})=>r.id===current.id);
  const nav=(n:number)=>"#"+series[n].no;
  return <article className="sp-page">
    <div className="sp-mast"><span>SIGIL &nbsp; / &nbsp; Market relationships</span><span>Studies 52–56 &nbsp; · &nbsp; 27 Dec 2026</span></div>
    <h1>{study.title}</h1>
    {!print&&<nav className="sp-tabs" aria-label="Market studies">{series.map((s,i)=>
      <a href={nav(i)} key={s.id} aria-current={i===index?"page":undefined}>{s.no} {s.label}</a>
    )}</nav>}
    <FollowUp id={current.id} key={current.id}/>
    {print?<div className="sp-print-note"><b>Next test</b> {study.nextAction}</div>:<>
      <details key={current.id+"-notes"} className="sp-source">
        <summary>Method, evidence and next test</summary>
        <article><p><b>{study.hypothesis}</b></p>
          {study.findings.map((entry:{id:string;summary:string})=><p key={entry.id}>{entry.summary}</p>)}
          <p><b>Next test</b> {study.nextAction}</p>
          <p>{study.id} · {study.hypothesisVersion} · {current.no===56?"DoltHub daily archives":"Yahoo Finance adjusted close archive"}</p>
        </article>
      </details>
      <div className="sp-continue">{index>0?<a href={nav(index-1)}>← {series[index-1].label}</a>:<span/>}
        {index<series.length-1?<a href={nav(index+1)}>Next · {series[index+1].label} →</a>:<a href={nav(0)}>Back to Study 52 ↑</a>}
      </div>
    </>}
  </article>;
}
function Reader(){
  const [hash,setHash]=useState(location.hash);
  const index=Math.max(0,series.findIndex(s=>"#"+s.no===hash));
  useEffect(()=>{
    const change=()=>{setHash(location.hash);window.scrollTo(0,0)};
    window.addEventListener("hashchange",change);
    return ()=>window.removeEventListener("hashchange",change);
  },[]);
  return <main className="sp-reader">{hash==="#print"?series.map((item,i)=><Page key={item.id} print index={i}/>):<Page key={hash} print={false} index={index}/>}</main>;
}
createRoot(document.getElementById("root")!).render(<Reader/>);
