import type world from "./worldships.json";
import type ships from "./ships.json";
import type flows from "./flows.json";
import {useEffect,useState} from "react";
import type archive from "./hazards.json";
import type aircraft from "./aviation.json";
import type heat from "./thermal.json";
type Feed={
  world:Pick<typeof world,"cells"|"reports">;
  ships:{ships:typeof ships.ships};
  flows:{rows:typeof flows.rows;end:string};
  connections:Omit<typeof archive,"inputs"|"latest">&{latest:number|null};
  jets:{jets:typeof aircraft.jets;coverage:number};
  heat:Pick<typeof heat,"dates"|"cells">;
};
type Channel=keyof Feed;
type Info={at:number;checked:number;failed:boolean};
const intervals={world:600,ships:120,flows:21600,connections:600,jets:90,heat:1800};
const expiry={world:7200,ships:600,flows:2592000,connections:7200,jets:300,heat:172800};
export function useAtlas<K extends Channel>(channel:K,enabled:boolean){
 const [value,set]=useState<Feed[K]&Info>();
 const [error,fail]=useState(false);
 const [clock,tick]=useState(Date.now);
 useEffect(()=>{
   if(!enabled||!location.protocol.startsWith("http"))return;
   let cancelled=false,running=false;
   const abort=new AbortController();
   async function poll(){
     if(document.hidden||running||cancelled)return;
     running=true;
     try{
       const response=await fetch("/api/atlas/"+channel,{signal:abort.signal,cache:"no-store"});
       if(!response.ok)throw Error("unavailable");
       const next=await response.json();
       if(!Number.isFinite(next.at)||!Number.isFinite(next.checked)||
         (channel==="world"&&!next.cells?.length)||(channel==="ships"&&!next.ships?.length)||(channel==="flows"&&!next.rows?.length)||(channel==="heat"&&!next.cells?.length)||(channel==="connections"&&(!Array.isArray(next.hits)||!Array.isArray(next.events)))||
         (channel==="jets"&&!Array.isArray(next.jets)))throw Error("invalid");
       if(!cancelled){set(next);fail(next.failed);}
     }catch{if(!cancelled)fail(true);}
     finally{running=false;}
   }
   const timer=setInterval(poll,intervals[channel]*1000);
   const age=setInterval(()=>tick(Date.now()),15000);
   document.addEventListener("visibilitychange",poll);
   void poll();
   return ()=>{cancelled=true;abort.abort();clearInterval(timer);clearInterval(age);document.removeEventListener("visibilitychange",poll);};
 },[channel,enabled]);
 const stale=value&&(error||clock-value.at>expiry[channel]*1000||clock-value.checked>(intervals[channel]+60)*1000);
 const status=!enabled?"Archive":value?(stale?"Stale · last good":"Auto-refresh")+" · checked "+new Date(value.checked).toISOString().slice(0,16).replace("T"," ")+" UTC":
   error?"Update failed · archive":location.protocol.startsWith("http")?"Checking source · archive":"Offline archive";
 return {data:enabled?value:undefined,status};
}
