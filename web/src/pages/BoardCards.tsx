import { useState } from "react";

const kinds: Record<string,string> = {
  work:"Work", research:"Research", help:"Help wanted", theo:"Theo’s desk",
  decision:"Decision log", wishlist:"Wishlist", parking:"Parking lot"
};
export type Card = {
  id:string; title:string; status:string; owner?:string|null; scope:string|string[];
  updated_at?:string; note?:string|null; kind?:string; revision?:number; stuck?:boolean;
  history?:{actor:string; at:string; action:string; note:string}[];
};
export const headers = {"X-Sigil-Board":"1"};
const actions:Record<string,string> = {
  take:"Take", update:"Update", block:"Block", fail:"Log failure", resolve:"Change approach",
  handoff:"Hand off", done:"Close"
};
type Props={tasks:Card[]; archive:Card[]; live:boolean; refresh:()=>void};
export default function BoardCards({tasks,archive,live,refresh}:Props){
  const [tab,setTab]=useState("open");
  const [term,setTerm]=useState("");
  const [actor,setActor]=useState("");
  const [kind,setKind]=useState("work");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [edit,setEdit]=useState<Card>();
  const [cmd,setCmd]=useState("");
  const open=tasks.filter(t=>t.status!=="done");
  const buckets:Record<string,Card[]>={open,blocked:open.filter(t=>t.status==="blocked")};
  for(const k of Object.keys(kinds))buckets[k]=tasks.filter(t=>(t.kind||"work")===k);
  buckets.closed=tasks.filter(t=>t.status==="done");
  buckets.archive=archive;
  const rows=buckets[tab].filter(t=>[t.id,t.title,t.owner,t.note,t.scope].join(" ").toLowerCase().includes(term.toLowerCase()));
  async function send(body:Record<string,unknown>){
    if(!live||busy)return;
    setBusy(true);setNotice("");
    try{
      const r=await fetch("/api/dev-board",{method:"POST",headers:{...headers,"Content-Type":"application/json"},
        body:JSON.stringify({...body,owner:actor.trim()})});
      const result=await r.json();
      if(!r.ok)throw Error(typeof result.detail==="string"?result.detail:"Could not save. Check the fields and session.");
      setNotice("Saved · "+result.id);setEdit(undefined);setCmd("");refresh();
      if(!edit)setTab(result.kind);
    }catch(e){setNotice(e instanceof Error?e.message:"Could not save");}
    finally{setBusy(false)}
  }
  return <div className="db-panel">
    <header><h2>Assignments & requests</h2>
      {live&&<button onClick={()=>{setEdit(undefined);setCmd("queue");setNotice("")}}>+ New card</button>}
    </header>
    <p>Updates come from agents. A claim reserves files on this board only. Two reported failures flag a task for help.</p>
    <div role="status" aria-live="polite">
      {buckets.blocked.length>0&&<button className="db-rejected" onClick={()=>{setTab("blocked");setTerm("")}}>
        {buckets.blocked.length} blocked · {buckets.blocked[0].title} · {buckets.blocked[0].note}
      </button>}
    </div>
    <div className="db-controls">
      {Object.entries({open:"Open",blocked:"Blocked",...kinds,closed:"Closed",archive:"Legacy archive"}).map(([k,name])=>
        <button key={k} aria-pressed={k===tab} onClick={()=>{setTab(k);setTerm("")}}>{name} · {buckets[k].length}</button>)}
      <input aria-label="Search tasks" placeholder="Owner, path or task" value={term} onChange={e=>setTerm(e.target.value)}/>
    </div>
    {cmd&&live&&<form className="db-detail" key={edit?.id||"new"} onSubmit={e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      const note=String(form.get("note")||"");
      void send(edit?{id:edit.id,revision:edit.revision,cmd,note}:
        {cmd,kind,title:form.get("title"),scope:String(form.get("scope")||"").split(",").map(x=>x.trim()).filter(Boolean),note});
    }}>
      <h3>{edit?actions[cmd]+" · "+edit.title:"New card"}</h3>
      <div className="db-controls">
        <input required maxLength={80} aria-label="Session owner" placeholder="Your session name" value={actor} onChange={e=>setActor(e.target.value)}/>
        {!edit&&<>
          <select aria-label="Category" value={kind} onChange={e=>setKind(e.target.value)}>
            {Object.entries(kinds).map(([k,name])=><option key={k} value={k}>{name}</option>)}
          </select>
          <select aria-label="Assignment" value={cmd} onChange={e=>setCmd(e.target.value)}>
            <option value="queue">Queue</option><option value="claim">Claim now</option>
          </select>
          <input name="title" aria-label="Title" required maxLength={180} placeholder="Title"/>
          <input name="scope" aria-label="Paths" required={kind==="work"} placeholder="Repository paths, comma separated"/>
        </>}
      </div>
      <p>{edit?.note||(!edit&&kind==="research"?"Include rule, data vintage, split and costs.":"Record the decision, blocker, evidence or next step.")}</p>
      <div className="db-controls">
        <input name="note" aria-label="Note" placeholder="Note" maxLength={2000} required={edit?cmd!=="take":kind==="research"}/>
        <button disabled={busy}>Save</button><button type="button" onClick={()=>setCmd("")}>Cancel</button>
      </div>
    </form>}
    <p role="status">{notice}</p>
    {tab==="archive"&&<p>Read-only history from .swarm/board.json. Dates reflect the archive update. Old assignments reserve no files.</p>}
    {!rows.length&&<p>No matching cards here.</p>}
    {rows.map(t=><article key={t.id}>
      <div><small className={t.status==="blocked"?"db-rejected":""}>{t.stuck?"Needs help · ":""}{t.status} · {t.id}</small>
        <strong>{t.title}</strong><p>{t.updated_at}</p></div>
      <div><b>{t.owner||"Unassigned"}</b><p>{tab==="archive"?"Archive":kinds[t.kind||"work"]}</p></div>
      <div><code>{Array.isArray(t.scope)?t.scope.join(", "):t.scope}</code><p>{t.note}</p>
        {tab!=="archive"&&<details><summary>History & actions</summary>
          {t.history?.map((h,i)=><p key={i}>{h.at} · {h.actor} · {h.action} · {h.note}</p>)}
          {live&&t.status!=="done"&&<div className="db-controls">
            {(t.status==="queued"?["take"]:t.stuck?["resolve","handoff","done"]:["update","block","fail","handoff","done"]).map(k=>
              <button key={k} onClick={()=>{setNotice("");setEdit(t);setCmd(k);document.querySelector(".sigil-db .db-panel")?.scrollIntoView()}}>{actions[k]}</button>)}
          </div>}
        </details>}
      </div>
    </article>)}
  </div>
}
