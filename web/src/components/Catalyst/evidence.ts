import { category, heating, readWeek, sign, sources } from "../GasMap/demand.ts";
import { producerMatches } from "../GasMap/producers.ts";

export type EvidenceRow = {
  label: string;
  date: string;
  status: "future" | "unverified" | "archive" | "verified";
  value: string | null;
  detail: string;
  source: string | null;
};

const income = (n:number) => (n<0 ? "-" : "")+"$"+Math.abs(n).toFixed(1)+"M";

// Dates locate milestones on the archive timeline. None of these sources records
// both original publication and actual receipt by the cutoff for every input.
// Never infer "verified" from a bulletin timestamp, a calendar day or a file hash.
export function evidence(state:string, ticker:string, week:string, step:number,
  retrospective:boolean): EvidenceRow[] | null {
  if (!Number.isInteger(step) || step<0 || step>3 || typeof retrospective!=="boolean") return null;
  const matches=producerMatches(state).filter(p=>p.ticker===ticker);
  if (matches.length!==1) return null;
  const p=matches[0];
  const snap=readWeek(week);
  if (!snap || p.released<=snap.s.release) return null;
  const h=heating(state,week);
  const observations=sources.find(f=>f.url.endsWith("/"+week.slice(0,4)+"/StatesCONUS.Heating.txt"));
  if (!h || !observations) return null;
  const {w,s}=snap;

  // Construct a fresh redacted row before formatting any archive content. This
  // also keeps results embedded in link titles or URL paths out of hidden rows.
  function row(index:number, label:string, date:string, reason:string,
    archive:()=>{value:string; detail:string; source:string}):EvidenceRow {
    const hidden={label,date,value:null,source:null};
    if (index>step) return {...hidden,status:"future",detail:"After the selected date."};
    if (!retrospective) return {...hidden,status:"unverified",detail:reason};
    return {label,date,status:"archive",...archive()};
  }

  return [
    row(0,"NOAA outlook",w.issued,"The bulletin lists an issue time. Receipt time is unknown.",()=>({
      value:category[w.states[state]],
      detail:w.states[state]==="mixed"
        ? w.regions[state].map(r=>r.name+" "+category[r.temperature].toLowerCase()).join(" · ")
        : state+" temperatures vs 1991–2020 for the week ending "+week+".",
      source:w.source,
    })),
    row(1,"Heating need",week,"The observation week ended. First publication and receipt are unknown.",()=>({
      value:h.actual+" HDD",
      detail:state+" heating degree days, "+sign(h.gap,1)+" vs the 2015–24 average for these dates.",
      source:observations.url,
    })),
    row(2,"EIA storage",s.release,"The archive lacks the first release and timestamped estimate receipts.",()=>({
      value:sign(s.national.change)+" Bcf",
      detail:"Lower 48 change. "+(s.expected===null || s.surprise===null
        ? "No dated estimate."
        : sign(s.surprise)+" Bcf vs the "+sign(s.expected)+" Bcf estimate dated "+s.expectationDate+"."),
      source:s.source,
    })),
    row(3,ticker+" earnings",p.released,"The release date alone cannot establish receipt time.",()=>({
      value:income(p.incomeMillion),
      detail:"Q1 2025 GAAP net income vs "+income(p.priorIncomeMillion)+" in Q1 2024.",
      source:p.releaseUrl,
    })),
  ];
}
