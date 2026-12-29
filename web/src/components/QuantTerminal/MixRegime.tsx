import type { BlendPoint } from "./blend";
import { minimumGroup, regimeStudy } from "./regime";
import "./regime.css";

type Study = ReturnType<typeof regimeStudy>;
type Group = Study["low"];
const bands = ["low", "high"] as const;
const label = { low: "Low · ≤1%", high: "High · >1%" };
function bp(n: number | null, plus = true) {
  if (n === null) return "No data";
  const rounded = Number(n.toFixed(2));
  return (plus && rounded > 0 ? "+" : "") + rounded.toFixed(2) + " bp";
}

function Bars({ study, field }: { study: Study; field: "gapBp" | "moveBp" }) {
  const signed = field === "gapBp";
  const limit = Math.max(0.01, ...bands.map(b => Math.abs(study[b][field] ?? 0)));
  return <div>
    <b>{signed ? "Mean mix return minus basket" : "Mean absolute mix move"}</b>
    {bands.map(b => {
      const group = study[b], value = group[field];
      const width = Math.abs(value ?? 0) * (signed ? 50 : 100) / limit;
      return <div className="qt-regime-line" key={b}>
        <span>{label[b]} <small>n={group.n}{group.small ? " · small" : ""}</small></span>
        <div className="qt-regime-track" data-signed={signed} aria-hidden="true">
          {value !== null && <i style={{ width: width + "%", left: (signed ? value < 0 ? 50 - width : 50 : 0) + "%",
            background: signed ? value < 0 ? "var(--down)" : "var(--up)" : "var(--blue)" }}/>}
        </div>
        <strong>{bp(value, signed)}</strong>
      </div>;
    })}
  </div>;
}

const cell = (g: Group) => g.n ? (g.small ? "Small sample" : bp(g.gapBp)) + " (n=" + g.n + ")" : "No data";
function readout({ low, high }: Study) {
  if (!low.n || !high.n) return "Both groups need observations for a comparison.";
  if (low.small || high.small) return "Too few rounds to compare the groups reliably.";
  const gap = high.gapBp!;
  const answer = Math.abs(gap) < 0.005 ? "The high-volatility gap rounds to zero."
    : gap > 0 ? "The mix beat the basket on average after high volatility."
    : "The mix trailed the basket on average after high volatility.";
  const change = high.moveBp! - low.moveBp!;
  return answer + (Math.abs(change) < 0.005 ? "" : " Its absolute move averaged " +
    bp(Math.abs(change), false) + (change > 0 ? " more" : " less") + " than after low volatility.");
}

export default function MixRegime({ points }: { points: readonly BlendPoint[] }) {
  const study = regimeStudy(points);
  const before = study.earlier.high, after = study.later.high;
  const flipped = before.n >= minimumGroup && after.n >= minimumGroup && before.gapBp! * after.gapBp! < 0;
  return <section className="qt-regime" aria-label="Prior volatility and next returns">
    <h3>Did the mix beat the basket after high volatility?<small>{study.warmup} warm-up rounds excluded
      {study.unavailable > 0 && " · " + study.unavailable + " unavailable"}</small></h3>
    <p>Group decisions by the standard deviation of the previous 12 completed mix returns. Compare the next five sessions after costs at a fixed 25% stake.</p>
    <div className="qt-regime-grid">
      <Bars study={study} field="gapBp"/>
      <Bars study={study} field="moveBp"/>
    </div>
    <p><b>{readout(study)}</b> Absolute moves count gains and losses alike. Each chart has its own scale.</p>
    {study.bothEras && <div className="qt-regime-stability">
      <b>Mean gap by period</b>{flipped && <span className="qt-warning"> · The high-volatility gap changed sign.</span>}
      {bands.map(b => <div key={b}>
        <span>{label[b]}</span>
        <span>Through 2023 <strong>{cell(study.earlier[b])}</strong></span>
        <span>From 2024 <strong>{cell(study.later[b])}</strong></span>
      </div>)}
    </div>}
    <small>Groups with fewer than {minimumGroup} rounds are marked small. {study.bothEras
      ? study.spanning > 0 && "The period check excludes " + study.spanning + " rounds crossing into 2024."
      : "Select the full sample to compare periods."}</small>
  </section>;
}
