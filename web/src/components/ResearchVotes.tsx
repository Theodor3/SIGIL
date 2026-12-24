import { useEffect, useState } from "react";
import { parseVotes, voteKey } from "../lib/studyDirectory";

function initial() {
  try { return { votes: parseVotes(window.localStorage.getItem(voteKey)), saved: true }; }
  catch { return { votes: new Set<string>(), saved: false }; }
}

export function useResearchVotes() {
  const [state, setState]=useState(initial);
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{
      if(event.key===voteKey || event.key===null) setState(initial());
    };
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[]);
  function toggle(key:string) {
    const votes=new Set(state.votes);
    if(votes.has(key)) votes.delete(key); else votes.add(key);
    try {
      window.localStorage.setItem(voteKey,JSON.stringify([...votes]));
      setState({votes,saved:true});
    } catch { setState({votes,saved:false}); }
  }
  return {...state,toggle};
}
