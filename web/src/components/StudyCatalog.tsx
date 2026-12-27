import { Link, useSearchParams } from "react-router-dom";
import { studyStatus, type Study } from "../lib/studies";
import { directory, filterDirectory } from "../lib/studyDirectory";
import { useResearchVotes } from "./ResearchVotes";
import "./StudyCatalog.css";

const formats = ["All","Map","Replay","Tool","Report","Study","Idea"];
const labels = ["All","Maps","Replays","Tools","Reports","Studies","Ideas"];
export default function StudyCatalog({ studies, reviewedOn, refresh, refreshing, offline }: {
  offline?: boolean;
  studies: Study[]; reviewedOn?: string; refresh: () => void; refreshing: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const { votes,saved,toggle }=useResearchVotes();
  const items=directory(studies,offline);
  const query=params.get("q")??"", status=params.get("status")||"all", order=params.get("sort")||"featured";
  const kind=params.get("kind")||"All", mine=params.get("votes")==="mine";
  const statuses = [...new Set(studies.map(study => study.status))].sort();
  const rows=filterDirectory(items,params,votes);
  const voted=items.filter(i=>votes.has(i.key)).length;
  function update(fields:Record<string,string>) {
    const next=new URLSearchParams(params);
    Object.entries(fields).forEach(([key,val])=>val?next.set(key,val):next.delete(key));
    setParams(next,{replace:true});
  }
  const clear=()=>update({q:"",status:"",kind:"",votes:""});
  const suffix=params.size?"?"+params.toString():"";
  return <section className="study-catalog directory" aria-label="Research directory">
    <div className="study-controls">
      <label>Find a study<input type="search" value={query} onChange={e=>update({q:e.target.value})}
        placeholder="Fed decisions, subway, IBM, weather…" /></label>
      <label>Status<select aria-label="Status" value={status} onChange={e=>update({status:e.target.value==="all"?"":e.target.value,kind:""})}>
        <option value="all">All statuses</option>
        {status!=="all"&&!statuses.includes(status)&&<option value={status}>{studyStatus(status)} (not in this publication)</option>}
        {statuses.map(value=><option key={value} value={value}>{studyStatus(value)}</option>)}
      </select></label>
      <label>Sort<select aria-label="Sort" value={order} onChange={e=>update({sort:e.target.value==="featured"?"":e.target.value})}>
        <option value="featured">Featured</option><option value="votes">Votes first</option>
        <option value="registered">Newest studies</option><option value="title">Title A to Z</option>
        <option value="kind">Format</option>
      </select></label>
    </div>
    <div className="di-filters" role="group" aria-label="Research format">
      {formats.map((key,index)=><button key={key} aria-pressed={kind===key && !mine} onClick={()=>update({kind:index?key:"",status:"",votes:""})}>
        {labels[index]} <span>{index?items.filter(i=>i.kind===key).length:items.length}</span>
      </button>)}
      <button aria-pressed={mine} onClick={()=>update({votes:mine?"":"mine",status:"",kind:"",q:""})}>My votes <span>{voted}</span></button>
    </div>
    <div className="di-info">
      <p>{saved ? "Vote for what to research next. Your picks stay in this browser and never change scores." : "Browser storage unavailable. Votes last only until you leave this page."}</p>
      <button onClick={refresh} disabled={refreshing}>Refresh publication</button>
    </div>
    <div className="di-counter">
      <span role="status">{rows.length} of {items.length} entries · {reviewedOn?studies.length+" published studies reviewed "+reviewedOn:"Showing built-in tools and reports only"}</span>
      {(query||status!=="all"||kind!=="All"||mine)&&<button onClick={clear}>Clear filters</button>}
    </div>
    {status!=="all"&&<p className="research-caption">Evidence status applies to registered studies only. Clear filters to include maps, tools and replays.</p>}
    {!rows.length ? <div className="research-panel"><h3>{mine?"No votes to show":"No studies match these filters"}</h3>
      <p>{mine?"Choose All and vote for a study to keep it here.":"Try a company, study ID or a shorter search."}</p></div>
    : <ol className="di-list">{rows.map(item=>{
      const selected=votes.has(item.key);
      const r=item.record;
      const url=item.url+(r?suffix:"");
      return <li key={item.key} data-format={item.kind}>
        <div className="di-type">{item.kind}{r&&<small>{r.ticker}</small>}</div>
        <div className="di-main">
          <h3>{item.external?<a href={url}>{item.title} ↗</a>:<Link to={url}>{item.title}</Link>}</h3>
          <p>{item.text}</p>
          {r&&<details><summary>Evidence and next step</summary>
            <p>{r.id} · {r.sourceSamples} samples · {r.findings.length} findings</p>
            <p>{r.nextAction}</p><Link to={url}>Read evidence and limitations</Link>
          </details>}
        </div>
        <div className="di-status">{item.status}{r&&<small>Registered <time dateTime={r.createdAt}>{r.createdAt.slice(0,10)}</time></small>}</div>
        <button className="di-vote" aria-label={(selected?"Remove vote for ":"Vote for ")+item.title} aria-pressed={selected}
          onClick={()=>toggle(item.key)}>{selected?"✓ Voted":"+ Vote"}</button>
      </li>;
    })}</ol>}
  </section>;
}
