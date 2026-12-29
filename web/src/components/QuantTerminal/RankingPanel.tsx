import { useMemo, useRef, useState } from "react";
import { checkTape, MAX_TAPE_BYTES } from "../../lib/equityTape";
import { parseRankings } from "../../lib/savedRankings";
import type { RankRules } from "../../lib/rankingStudy";
import { rankReplay, syntheticRanks } from "./rankReplay";
import { signed } from "./scenario";
import "./rankReplay.css";
import EntryTiming from "./EntryTiming";

function useFile<T>(validate:(value:unknown)=>T, maxBytes:number) {
  const serial = useRef(0);
  const [value,setValue] = useState<T|null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  function clear() {
    serial.current++;
    setValue(null);
    setError("");
    setBusy(false);
  }
  async function load(file:File) {
    clear();
    const id = serial.current;
    setBusy(true);
    try {
      if (file.size > maxBytes) throw Error("File exceeds " + maxBytes / 1e6 + " MB.");
      const text = await file.text();
      if (id === serial.current) setValue(validate(JSON.parse(text)));
    } catch (err) {
      if (id === serial.current)
        setError(err instanceof Error && !(err instanceof SyntaxError) ? err.message : "Cannot read this JSON file.");
    } finally {
      if (id === serial.current) setBusy(false);
    }
  }
  return {value,error,busy,clear,load};
}

const bp = (n:number) => signed(n,2)+" bp";
const tone = (n:number) => n>0?"qt-up":n<0?"qt-down":"";

function Results({result,extra}:{result:ReturnType<typeof rankReplay>;extra:number}) {
  const {windows,skipped,overlaps,stats} = result;
  const n = windows.length;
  const peak = Math.max(1,...windows.map(w=>Math.abs(w.gapBp)));
  return <>
    <p>{n} of {n+skipped.length} runs used · {overlaps} overlapping · {skipped.length-overlaps} unavailable</p>
    {stats ? <>
      <div className="qr-metrics" aria-live="polite">
        <div><small>Mean picks</small><b>{bp(stats.picksBp)}</b></div>
        <div><small>Mean peers</small><b>{bp(stats.peersBp)}</b></div>
        <div><small>Net gap</small><b className={tone(stats.gapBp)}>{bp(stats.gapBp)}</b></div>
        <div><small>Beat peers</small><b>{stats.wins} / {n}</b></div>
      </div>
      <p>{stats.breakEvenBp>0 ?
        "The mean lead disappears at "+stats.breakEvenBp.toFixed(2)+" bp of extra cost on picks." :
        "Picks had no average lead even before extra costs."}{" "}
        {stats.leaveOneOut ?
          "Leave out one window at a time and the mean gap ranges from "+bp(stats.leaveOneOut.low)+" to "+bp(stats.leaveOneOut.high)+"." :
          "One window cannot show stability."}</p>
      <div className="qr-runs">
        {windows.map(w=><details key={w.id}>
          <summary><span>{w.entry}</span>
            <span className="qr-bar" aria-hidden="true"><i className={tone(w.gapBp)}
              style={{width:50*Math.abs(w.gapBp)/peak+"%",[w.gapBp>=0?"left":"right"]:"50%"}}/></span>
            <b className={tone(w.gapBp)}>{bp(w.gapBp)}</b>
          </summary>
          <p>Run {w.id} · {w.entry} → {w.exit} · picks {bp(w.picksBp)} · peers {bp(w.peersBp)}</p>
          {w.pairs.map(pair=><p key={pair.rank}>#{pair.rank} <strong>{pair.ticker}</strong> {bp(pair.pickNet*10000-extra)} vs {pair.sector} peers {bp(pair.peerNet*10000)} · {pair.peers.join(", ")}</p>)}
        </details>)}
      </div>
    </> : <p className="qt-warning">No complete comparisons. Review the skipped runs below.</p>}
    {skipped.length>0 && <details>
      <summary>Skipped runs ({skipped.length})</summary>
      {skipped.map(s=><p key={s.id}>{s.id} · {s.reason}</p>)}
    </details>}
  </>;
}

export default function RankReplay() {
  const rankings = useFile(parseRankings,32_000_000);
  const prices = useFile(checkTape,MAX_TAPE_BYTES);
  const [demo,setDemo] = useState<ReturnType<typeof syntheticRanks>|null>(null);
  const [rules,setRules] = useState<RankRules>({top:3,horizon:5,costBps:10});
  const [extra,setExtra] = useState(10);
  const page = demo?.page ?? rankings.value;
  const tape = demo?.tape ?? prices.value;
  const replay = useMemo(()=>page && tape ? rankReplay(page,tape,rules,extra) : null,[page,tape,rules,extra]);
  const active = page || tape || rankings.busy || prices.busy || prices.error || rankings.error;
  function clear() {setDemo(null);rankings.clear();prices.clear()}
  return <section className="qt-panel qt-rank-replay" aria-label="Saved ranking replay">
    <div className="qt-row">
      <h2>Do Sigil’s top ranks beat their peers?</h2>
      {active ? <button type="button" onClick={clear}>Clear rank replay</button> :
        <button type="button" onClick={()=>setDemo(syntheticRanks())}>Try synthetic ranks</button>}
    </div>
    {demo ? <p className="qt-warning">Synthetic exercise · Invented prices, ranks and dates. Clear to load your own files.</p> :
      <>
        <p>Use Save page in Studies → Saved rankings and the adjusted price JSON for Equity returns. Both files stay in this tab. Check source and calendar independently.</p>
        <div className="qr-files">
          {[{name:"Saved rankings JSON",state:rankings,note:page?.runs.length+" runs"},
            {name:"Equity prices JSON",state:prices,note:tape?.rows.length+" symbols through "+tape?.asOf}].map(({name,state,note})=>
            <div key={name}>
              <label>{name}<input aria-label={name} type="file" accept=".json,application/json"
                onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void state.load(file)}}/></label>
              {state.busy?<small>Reading…</small>:state.error?<small role="alert">{state.error}</small>:
                state.value&&<small className="qt-up">{note}</small>}
            </div>)}
        </div>
      </>}
    {replay && <>
      <div className="qr-controls">
        <label>Eligible picks<select value={rules.top} onChange={e=>setRules({...rules,top:+e.target.value as RankRules["top"]})}>
          {[1,3,5].map(n=><option key={n} value={n}>Top {n}</option>)}</select></label>
        <label>Hold<select value={rules.horizon} onChange={e=>setRules({...rules,horizon:+e.target.value as RankRules["horizon"]})}>
          {[1,5,20].map(n=><option key={n} value={n}>{n} session{n===1?"":"s"}</option>)}</select></label>
        <label>Base round trip<select value={rules.costBps} onChange={e=>setRules({...rules,costBps:+e.target.value as RankRules["costBps"]})}>
          {[0,10,25].map(n=><option key={n} value={n}>{n} bp</option>)}</select></label>
        <label>Extra cost on picks · {extra} bp
          <input aria-label="Extra cost on picks" type="range" min={0} max={100} value={extra} onChange={e=>setExtra(+e.target.value)}/>
        </label>
      </div>
      <Results result={replay} extra={extra}/>
      <EntryTiming replay={replay} demo={!!demo}/>
    </>}
    <details>
      <summary>Ranking rules and limits</summary>
      <p>Use the original eligible order. Each pick has equal weight and faces every eligible non-pick in its saved sector, equally weighted. Missing prices, sectors or peers block the comparison. A rank indicates relative position.</p>
      <p>Use the first supplied adjusted close after the New York decision date and exit after the selected number of rows. Keep the earliest measurable windows in decision order, breaking ties by run ID. An exit and the next entry may share a close.</p>
      <p>Equal round-trip costs cancel in the gap. Extra cost applies only to picks as a stress test. Bars show the net gap by entry date. The mean covers this page only, up to 20 runs. Dropping one window checks sensitivity. Dates can still be dependent and adjusted prices may be revised.</p>
    </details>
  </section>;
}
