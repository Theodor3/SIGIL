import { useMemo } from "react";
import type { ChallengeResult, Contender } from "./challenge";
import { competitors, forecastGap } from "./gap";
import { count, modelNames, signed } from "./scenario";
import "./gap.css";

const names = { flat: "No change", ...modelNames };
const fmt = (value: number) => signed(value, 2);

export default function ForecastGap({result, focus = "historical"}: {
  result: ChallengeResult;
  focus?: Contender;
}) {
  const {status, gaps, n, draws, blockLength, minimum, familyLevel} =
    useMemo(() => forecastGap(result), [result]);
  const selected = focus === "historical" ? "heston" : focus;
  const gap = gaps[selected];
  const reasons = {
    short: `Only ${n} paired windows. Bands need at least ${minimum} consecutive windows.`,
    skipped: "One or more windows were skipped. The gaps are descriptive only.",
    gapped: "Windows are out of sequence. Bands require consecutive observations.",
    degenerate: "Resampled averages show no variation. A useful uncertainty band is unavailable.",
  };
  if (status !== "ok") return <section className="qt-gap" aria-label="Forecast loss gaps">
    <h3>Forecast loss vs history</h3>
    {gap.meanBps !== null && <p>{names[selected]} minus history · {fmt(gap.meanBps)} bp across {n} windows.</p>}
    <p className="qt-warning">{reasons[status]}</p>
  </section>;

  const limit = Math.max(...competitors.flatMap(k => [Math.abs(gaps[k].lowerBps!), Math.abs(gaps[k].upperBps!)]));
  const x = (v:number) => 50 + 48*v/limit;
  const includesZero = gap.lowerBps! <= 0 && gap.upperBps! >= 0;
  return <section className="qt-gap" aria-label="Forecast loss gaps">
    <div className="qt-row">
      <h3>Forecast loss vs history</h3>
      <span>Approx. {100 * familyLevel}% simultaneous bands · bp</span>
    </div>
    <p aria-live="polite">
      <strong>{names[selected]} minus history · {fmt(gap.meanBps!)} bp.</strong>{" "}
      {includesZero ? "The band includes zero. The ordering is uncertain." :
        `The band favors ${gap.upperBps! < 0 ? names[selected] : "history"} under these assumptions.`}
    </p>
    <div className="qt-gap-list" role="list" aria-label="Mean loss differences and simultaneous bands in basis points">
      {competitors.map(k => {
        const { meanBps, lowerBps, upperBps } = gaps[k];
        return <div className="qt-gap-row" key={k} role="listitem" data-focus={k===selected}>
          <span>{names[k]}</span>
          <b>{fmt(meanBps!)}</b>
          <span className="qt-gap-line" aria-hidden="true">
            <i style={{left:x(lowerBps!)+"%",width:x(upperBps!)-x(lowerBps!)+"%"}}/>
            <em style={{left:x(meanBps!)+"%"}}/>
          </span>
          <span>{fmt(lowerBps!)} to {fmt(upperBps!)}</span>
        </div>;
      })}
    </div>
    <p>Left of zero means lower forecast loss than history. The dot shows the mean across {n} paired windows. The bars cover all five comparisons together for this history and horizon.</p>
    <details>
      <summary>How the bands work</summary>
      <p>Subtract history’s pinball loss in each window. Resample the same {blockLength}-window blocks across forecasts, wrapping from last to first. For each of {count(draws)} draws, take the largest absolute shift in mean gap across the five forecasts. The 95th percentile sets the shared margin.</p>
      <p>This assumes short-lived dependence and a stable loss distribution. Longer cycles, regime shifts and the choice of block length can change the result. The bands exclude repeated searches across assets or horizons and uncertainty from changing simulation seeds.</p>
    </details>
  </section>;
}
