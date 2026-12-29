import { blendStudy, type BlendSource } from "./blend.ts";

const cutoff = "2024-01-01";
const candidates = Array.from({length:31},(_,i)=>[0,1,2,3,4].filter(j=>((i+1) & (1<<j))!==0));

// Only decisions whose trades have *exited* before the cutoff may influence
// the winner. Two late-December trades in the weekly archive exit in January.
export function selectionStudy(source:BlendSource, cost:number) {
  const mature = source.rows.filter(r=>r.exit<cutoff).length;
  const later = source.rows.filter(r=>r.date>=cutoff).length;
  if(!mature || !later) return null;
  const early = {
    rows:source.rows.slice(0,mature),
    tests:source.tests.map(t=>({bps:t.bps,books:t.books.map(b=>({tape:b.tape.slice(0,mature)}))})),
  };
  const trained = candidates.map(selected=>{
    const r=blendStudy(early,selected,cost);
    return {selected,earlyGap:r.blend.result-r.basket.result};
  });
  // Deterministic tie-break by increasing mask, with no access to later scores.
  const leader = trained.reduce((prior,mix)=>mix.earlyGap>prior.earlyGap?mix:prior);
  const rows = trained.map(mix=>{
    const r=blendStudy(source,mix.selected,cost,2);
    return {...mix,laterGap:r.blend.result-r.basket.result};
  });
  return {
    cutoff,mature,later,excluded:source.rows.length-mature-later,
    leader:rows[trained.indexOf(leader)], rows,
    aheadBefore:rows.filter(r=>r.earlyGap>0).length,
    aheadAfter:rows.filter(r=>r.laterGap>0).length,
    both:rows.filter(r=>r.earlyGap>0 && r.laterGap>0).length,
  };
}
