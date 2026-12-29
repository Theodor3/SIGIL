import { useEffect, useRef, useState } from "react";
import PathsWorker from "./paths.worker?worker&inline";
import type { ChallengeResult, Contender } from "./challenge";
import { count, modelNames, signed, type Instrument } from "./scenario";
import { seedCount, type SeedRequest, type SeedSummary } from "./seed";

type Props = {
  result: ChallengeResult;
  focus: Contender;
  sample: Instrument;
  sessions: number;
};
type Status = { progress: number } | { summary: SeedSummary } | { error: string };

export default function SeedStress({ result, focus, sample, sessions }: Props) {
  const model = focus === "historical" || focus === "flat" ? "heston" : focus;
  const active = useRef<Worker | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const running = status && "progress" in status;
  const summary = status && "summary" in status ? status.summary : null;

  // A changed sample or forecast invalidates the old result. Each click
  // owns a separate worker so stopping it cannot cancel another panel.
  useEffect(() => {
    setStatus(null);
    return () => {
      active.current?.terminate();
      active.current = null;
    };
  }, [result, sample, sessions, model]);

  function stop(next: Status | null) {
    active.current?.terminate();
    active.current = null;
    setStatus(next);
  }
  function run() {
    if (active.current) return;
    try {
      const worker = new PathsWorker();
      active.current = worker;
      setStatus({ progress: 0 });
      worker.onmessage = ({ data }: MessageEvent<{progress?:number; result?:SeedSummary; error?:string}>) => {
        if (active.current !== worker) return;
        if (data.result) stop({ summary: data.result });
        else if (data.progress !== undefined) setStatus({ progress: data.progress });
        else stop({ error: data.error || "Seed test failed." });
      };
      worker.onerror = worker.onmessageerror = () => {
        if (active.current === worker) stop({ error: "The local seed test stopped unexpectedly." });
      };
      const request: SeedRequest = { kind: "seedStress", model, result, sessions,
        sample: { dates: sample.dates, closes: sample.closes } };
      worker.postMessage(request);
    } catch {
      stop({ error: "Cannot start the seed test in this browser." });
    }
  }

  return <section className="qt-seed" aria-label="Seed stability"
    style={{borderTop:"1px solid var(--line)",paddingTop:12,marginTop:12,overflowWrap:"anywhere"}}>
    <div className="qt-row">
      <h3>Seed stability · {modelNames[model]} vs history</h3>
      {running ? <button type="button" onClick={()=>stop(null)}>Cancel seed test</button> :
        <button type="button" disabled={!result.scores} onClick={run}>Run {seedCount} seeds</button>}
    </div>
    {model !== focus && <p>History and No change use no randomness. Select a stochastic forecast above to change the test.</p>}
    {running && <div className="qt-row">
      <progress aria-label="Completed seed runs" value={status.progress} max={seedCount}
        style={{flex:"1 1 100px",maxWidth:"100%",accentColor:"var(--up)"}}/>
      <span>{status.progress} / {seedCount}</span>
    </div>}
    {status && "error" in status && <p role="alert">{status.error}</p>}
    {summary && <div role="status" className="qt-row" style={{marginBlock:8}}>
      <span>Mean loss gap <b>{signed(summary.meanBps,2)} bp</b></span>
      <span>Sample SD <b>{summary.sdBps.toFixed(2)} bp</b></span>
      <span>Lower loss than history <b>{summary.wins} / {seedCount}</b></span>
    </div>}
    <p>Keep the same {result.rows.length} windows and {count(result.paths)} paths per forecast. Repeat the original run and shift each date seed 31 ways. A negative pinball loss gap favors {modelNames[model]}. This checks simulation noise only. The historical sample stays fixed.</p>
  </section>;
}
