import { useMemo } from "react";
import type { BookEvent } from "./book";
import { flowStudy, upProbability, type FlowModel } from "./flow";
import { count, pct, signed } from "./scenario";
import "./flow.css";

type Props = { events: readonly BookEvent[]; index: number; imported: boolean };
const value = (n: number) => n && Math.abs(n) < 0.00001 ? n.toExponential(2) : n.toFixed(5);

function Curve({ model, x }: { model: FlowModel; x: number }) {
  const y = upProbability(model, x);
  const line = Array.from({ length: 81 }, (_, i) =>
    i * 2.5 + "," + 100 * (1 - upProbability(model, i / 40 - 1))).join(" ");
  return <>
    <div className="qt-flow-curve" role="img" aria-label={
      "Fitted up probability by queue imbalance. At " + pct(x) + " imbalance the model gives " +
      pct(y) + " against " + pct(model.base) + " for the training base rate."}>
      {[100, 50, 0].map(n => <span key={n} style={{ top: 100 - n + "%" }}>{n}%</span>)}
      <svg viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 50 H200 M100 0 V100" stroke="var(--line)"/>
        <line x1="0" x2="200" y1={100 * (1 - model.base)} y2={100 * (1 - model.base)}
          stroke="var(--gold)" strokeDasharray="5 4" strokeWidth="1.5"/>
        <polyline points={line} stroke="var(--up)" strokeWidth="2.5"/>
      </svg>
      <i style={{ left: 50 * (1 + x) + "%", top: 100 * (1 - y) + "%" }}/>
      <div><span>−100%</span><span>0</span><span>+100%</span></div>
    </div>
    <small>Queue imbalance · <b className="qt-up">Fitted chance of a rise</b> · <b className="qt-warning">Base {pct(model.base)}</b></small>
  </>;
}

export default function FlowForecast({ events, index, imported }: Props) {
  const { trainN, testN, anchor, imbalance, model, scores } = useMemo(() => flowStudy(events, index), [events, index]);
  return <section className="qt-flow" aria-label="Next move forecast">
    <div className="qt-row">
      <h3>Will the next midpoint change be up?</h3>
      <span className="qt-mono">{count(trainN)} training moves · {count(testN)} held out</span>
    </div>
    <p>This test waits for the next price change, regardless of event horizon. It always fits the first half of visible events and scores the second half. Moving the cursor changes both samples.</p>
    {model ? <div className="qt-flow-grid">
      <div>
        <div className="qt-row">
          <span>At event {count(anchor + 1)} · {pct(imbalance)} imbalance</span>
          <strong>{pct(upProbability(model, imbalance))} up</strong>
        </div>
        <Curve model={model} x={imbalance}/>
      </div>
      <div>
        {scores ? <>
          <b>Held-out Brier score</b>
          <dl className="qt-flow-scores">
            <div><dt>Queue model</dt><dd>{value(scores.model)}</dd></div>
            <div><dt>Base rate</dt><dd>{value(scores.base)}</dd></div>
            <div><dt>Model minus base</dt><dd className={scores.gap < 0 ? "qt-up" : scores.gap > 0 ? "qt-down" : ""}>
              {scores.gap > 0 ? "+" : ""}{value(scores.gap)}
            </dd></div>
          </dl>
          <p>Lower scores mean smaller probability errors. {Math.abs(scores.gap) < 1e-10 ?
            "The two forecasts tied." : scores.gap < 0 ? "Queue size helped on this sample." : "The base rate did better on this sample."}</p>
        </> : <p>Waiting for a complete midpoint change in the second half.</p>}
      </div>
    </div> : <p className="qt-warning">Advance the replay or use a longer tape. The model needs both rises and falls at varying queue imbalances in the first half.</p>}
    <p>{imported ? "Local CSV · Quote timing is unverified." : "Synthetic tape · These results reflect the simulator."} Small, dependent samples can mislead. Direction alone says nothing about fills or profit.</p>
    <details>
      <summary>How the forecast is fitted and scored</summary>
      <p>Take the first snapshot at each new midpoint, starting with the first quote. Record its best bid size minus best ask size, divided by their sum. Ignore subsequent quotes until the midpoint changes. Discard pairs crossing the split. The dot marks the latest starting snapshot, whose next move is still unknown.</p>
      <p>The base rate is (training rises + 1) / (training moves + 2). Logistic regression uses the same smoothing with one extra rise and fall at average training imbalance. The loss adds half the squared slope to the sum of log losses.</p>
      {model && <p className="qt-mono">Fitted log odds = {model.intercept.toFixed(3)} {signed(model.slope, 3)} × (imbalance − ({model.center.toFixed(3)})). Imbalance runs from −1 to +1.</p>}
      <p>The Brier score averages squared differences between the predicted probability and each outcome, coded 1 for up and 0 for down. Repeatedly inspecting the later sample limits its value as independent evidence.</p>
      <p>Adapted from <a href="https://arxiv.org/abs/1512.03492" target="_blank" rel="noopener noreferrer">Gould &amp; Bonart on queue imbalance</a>. Sigil uses its own sampling, smoothing and validation rules.</p>
    </details>
  </section>;
}
