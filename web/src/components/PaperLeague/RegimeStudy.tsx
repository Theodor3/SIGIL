import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import data from "./regimes.json";
import Conviction from "./Conviction";
import "./regimes.css";

const rules = {
  vol: {
    name: "Volatility", high: "Elevated", low: "At or below baseline",
    detail: "Elevated means the past 21 sessions of SPY returns were more volatile than the past 252. A reading of 100% means the two estimates match.",
    unit: "%",
  },
  oil: {
    name: "Oil", high: "Oil led", low: "Oil trailed or tied",
    detail: "Oil led when the USO oil futures fund beat SPY over 63 trading sessions. The reading is the difference in returns, in percentage points.",
    unit: " pp",
  },
  trend: {
    name: "Market trend", high: "Above average", low: "At or below",
    detail: "We compare SPY with its average closing price over 200 sessions. A positive reading puts the market above its trend.",
    unit: "%",
  },
  corr: {
    name: "Correlation", high: "Moving together", low: "Less correlated",
    detail: "We average the ten pairwise correlations of daily stock returns over 63 sessions. Moving together means the average was at least 0.60. The reading shows this as 60%.",
    unit: "%",
  },
};
type Axis = keyof typeof rules;
type Era = "earlier" | "recent";
type Wave = (typeof data)[Era]["waves"][number];
const axes = Object.keys(rules) as Axis[];
const eras = ["earlier", "recent"] as const;
const labels = { earlier: "Earlier", recent: "Recent", iex: "Recent IEX" };
const sides = ["high", "low"] as const;
const waves: Wave[] = [...data.earlier.waves, ...data.recent.waves];
const firstRecent = data.earlier.waves.length;
const quarter = (q: string) => q.replace("Q", " Q");
const sideOf = (wave: Wave, axis: Axis) => wave.states[axis] ? "high" : "low";
const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const percent = (fraction: number | null) => fraction == null ? "Unavailable" : (100*fraction).toFixed(1) + "%";

function number(value: number | null, unit = " pp", places = 2) {
  if (value == null) return "Unavailable";
  const n = Number(value.toFixed(places));
  return (n > 0 ? "+" : "") + n.toFixed(places) + unit;
}

function interval(bounds: (number | null)[]) {
  if (bounds[0] == null || bounds[1] == null) return "Too few quarters";
  return number(bounds[0], "") + " to " + number(bounds[1]);
}

function QuarterChart({ axis }: { axis: Axis }) {
  const [current, setCurrent] = useState(waves.length - 1);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const active = waves[current];
  const state = sideOf(active, axis);
  const rule = rules[axis];
  const ceiling = Math.max(5, 5 * Math.ceil(Math.max(...waves.map(w => w.mean))/5));
  const floor = Math.min(-5, 5 * Math.floor(Math.min(...waves.map(w => w.mean))/5));
  const y = (value: number) => 100 * (ceiling-value)/(ceiling-floor);
  const select = (i: number) => {
    setCurrent(i);
    buttons.current[i]?.focus({ preventScroll: true });
  };
  return <figure className="rg-figure">
    <div className="pl-row">
      <h3>Average reversal by reporting quarter</h3>
      <div className="rg-key">{sides.map(side =>
        <span key={side} data-state={side}><i />{rule[side]}</span>)}</div>
    </div>
    <p>Above zero, prior laggards tended to gain ground or leaders gave it back. Below zero, the prior move tended to continue.</p>
    <div className="rg-panels" role="group" aria-label="Reporting quarters">
      {eras.map(era => {
        const sample = data[era];
        return <div className="rg-series" key={era}>
          <div className="pl-row"><b>{labels[era]} · {sample.waves.length} quarters</b><span>{number(sample.mean)}</span></div>
          <div className="rg-plot">
            {[ceiling, 0, floor].map(tick =>
              <div aria-hidden="true" className={"rg-grid" + (tick === 0 ? " rg-zero" : "")}
                key={tick} style={{ top: y(tick) + "%" }}><span>{tick > 0 ? "+" : ""}{tick}</span></div>)}
            {sample.waves.map((wave, j) => {
              const i = j + (era === "earlier" ? 0 : firstRecent);
              const side = sideOf(wave, axis);
              const label = [quarter(wave.quarter), rule[side], number(wave.mean)].join(" · ");
              return <button key={wave.end} className="rg-quarter" type="button" aria-label={label}
                ref={node => { buttons.current[i] = node; }} title={label}
                data-state={side} aria-pressed={i === current} tabIndex={i === current ? 0 : -1}
                onClick={() => setCurrent(i)} onKeyDown={e => {
                  const target = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: waves.length - 1 }[e.key];
                  if (target == null) return;
                  e.preventDefault();
                  select(Math.max(0, Math.min(waves.length-1, target)));
                }}>
                <span style={{ top: y(Math.max(wave.mean, 0)) + "%",
                  height: Math.abs(y(0)-y(wave.mean)) + "%" }}/>
              </button>;
            })}
          </div>
          <div className="pl-row rg-dates"><span>{quarter(sample.waves[0].quarter)}</span>
            <span>{quarter(sample.waves[sample.waves.length-1].quarter)}</span></div>
        </div>;
      })}
    </div>
    <div className="rg-inspect">
      <div className="rg-step">
        <button type="button" aria-label="Previous reporting quarter" onClick={() => setCurrent(current-1)} disabled={!current}>‹</button>
        <b>{quarter(active.quarter)}</b>
        <button type="button" aria-label="Next reporting quarter" onClick={() => setCurrent(current+1)} disabled={current === waves.length-1}>›</button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <span data-state={state}>{rule[state]} · {active.values[axis].toFixed(1)}{rule.unit}</span>
        <span>{active.through} close</span>
        <b>{number(active.mean)} · {active.n} {active.n === 1 ? "report" : "reports"}</b>
      </div>
    </div>
    <figcaption>Select a bar or use the arrow keys. Each bar averages 21-session outcomes in percentage points (pp) before costs. The spacing follows eligible reporting quarters, so calendar gaps are compressed.</figcaption>
  </figure>;
}

function Comparisons({ axis }: { axis: Axis }) {
  const rule = rules[axis];
  const mix = data.mix[axis];
  const old = data.earlier.axes[axis];
  const recent = data.recent.axes[axis];
  const flip = old.gap != null && recent.gap != null && old.gap * recent.gap < 0;
  const thin = [old, recent].some(row => row.ci[0] == null || row.ci[1] == null);
  const uncertain = [old, recent].some(({ ci }) => ci[0] != null && ci[1] != null && ci[0] <= 0 && ci[1] >= 0);
  return <section aria-label="Regime comparison">
    <h2>Did the same conditions help in both periods?</h2>
    <p>Subtract the average for “{rule.low}” from the average for “{rule.high}”. Each quarter has equal weight, regardless of how many companies reported.</p>
    <div className="rg-pair">
      {eras.map(era => {
        const row = data[era].axes[axis];
        return <div key={era}>
          <h3>{labels[era]} · {data[era].reports} reports</h3>
          {sides.map(side => <div className="rg-row" key={side}>
            <span data-state={side}><i/>{rule[side]} <small>({row[side].n} {row[side].n === 1 ? "quarter" : "quarters"})</small></span>
            <b>{number(row[side].mean)}</b></div>)}
          <div className="rg-row"><span>Difference</span><b>{number(row.gap)}</b></div>
          <small>95% range · {interval(row.ci)}</small>
        </div>;
      })}
    </div>
    <p>{flip ? "The difference changed sign between periods. " : ""}
      {thin ? "At least one group has fewer than five quarters. Treat this split as descriptive." :
        uncertain ? "At least one range includes zero. The evidence for a repeatable effect is weak." :
          "The ranges describe these historical samples. A new period could behave differently."}</p>
    <div className="rg-mix">
      <h3>How much of the change survives a common mix?</h3>
      <div><span>Recent minus earlier <b>{number(mix.raw)}</b></span><span>After matching <b>{number(mix.adjusted)}</b></span></div>
      <p>{mix.adjusted == null ? "We skip this comparison when either state has fewer than five quarters in either period." :
        "We give both periods the same blend of conditions. Quarters marked “" + rule.high + "” get " + percent(mix.highShare) +
        " of the weight, their share across both periods. A remaining gap means the mix alone does not explain the change."}</p>
    </div>
    <details>
      <summary>Check uncertainty and price sources</summary>
      <p>Each 95% range uses 5,000 resamples of neighboring pairs of reporting quarters. To check timing, we rotate the state labels across quarters within each period and count gaps at least as large in either direction, including the original alignment.</p>
      <div className="rg-pair">{eras.map(era => {
        const row = data[era].axes[axis];
        return <div key={era}>
          <h3>{labels[era]}</h3>
          <div className="rg-row"><span>Omit one quarter at a time</span><b>{interval(row.omit)}</b></div>
          <div className="rg-row"><span>Rotations as extreme</span><b>{percent(row.shiftP)}</b></div>
          <div className="rg-row"><span>Correlation of the reading with reversal</span><b>{number(row.correlation, "")}</b></div>
          {era === "recent" && <div className="rg-row"><span>Difference without 2020 Q3</span><b>{number(row.without2020Q3)}</b></div>}
        </div>;
      })}</div>
      <p>Yahoo supplies all regime labels and the main comparisons. On the same recent dates, the IEX difference was {number(data.iex.axes[axis].gap)} versus {number(recent.gap)} on Yahoo. These results overlap.</p>
    </details>
  </section>;
}

function Replay({ axis }: { axis: Axis }) {
  const [source, setSource] = useState<Era | "iex">("recent");
  const [cost, setCost] = useState<"base" | "stress">("base");
  const period = data[source].replay;
  const result = period[cost];
  const rule = rules[axis];
  return <section className="rg-replay" id="regime-replay">
    <div className="pl-row">
      <h2>Would a filter improve the portfolio?</h2>
      <div className="rg-controls">
        <label>Replay sample<select value={source} onChange={e => setSource(e.target.value as typeof source)}>
          <option value="recent">Yahoo · recent</option><option value="earlier">Yahoo · earlier</option><option value="iex">IEX · recent</option>
        </select></label>
        <label>Trading cost<select value={cost} onChange={e => setCost(e.target.value as typeof cost)}>
          <option value="base">10 bp per side</option><option value="stress">25 bp per side</option>
        </select></label>
      </div>
    </div>
    <p>Each version starts at $10,000. Only the selected quarters use the reversal signal. In other quarters the portfolio targets equal weights. The stock basket stays fully invested.</p>
    <div className="rg-meta">{period.first} to {period.last} · {period.reviews} reviews · {result.bps} basis points per purchase or sale</div>
    <div className="rg-pair">
      {sides.map(side => {
        const row = result.axes[axis][side];
        return <div key={side}>
          <h3 data-state={side}><i/>{rule[side]} only</h3>
          <small>{row.waves} of {period.waves} quarters · {row.reports} of {period.reports} reports</small>
          <div className="rg-balance">{formatter.format(row.gate.equity)} <span>{number(row.gate.returnPct, "%")} net</span></div>
          <div className="rg-row"><span>vs always reversing</span><b>{number(row.vsAlwaysPp)}</b></div>
          <div className="rg-row"><span>vs equal weights</span><b>{number(row.vsEqualPp)}</b></div>
          <div className="rg-row"><span>vs smaller constant tilt</span><b>{number(row.vsStaticPp)}</b></div>
          <small>{row.gate.maxDrawdownPct.toFixed(1)}% max drawdown · {formatter.format(row.gate.cost)} fees</small>
        </div>;
      })}
    </div>
    <div className="rg-controls-note">Always reversing ended at <b>{formatter.format(result.always.equity)}</b>. Equal weighting ended at <b>{formatter.format(result.equal.equity)}</b>. Differences compare cumulative net returns in percentage points.</div>
    <details><summary>How the portfolios work</summary>
      <p>Reversal overweights stocks that lagged their four peers and underweights leaders. Each signal lasts 21 sessions. All versions review weights on the same dates and trade at the next opening mark. Costs apply to buys and sells. No leverage or short positions.</p>
      {sides.map(side => {
        const row = result.axes[axis][side];
        return <p key={side}><b>{rule[side]}</b> · The smaller constant tilt uses {percent(row.share)} of the full reversal signal in every quarter. It ended at {formatter.format(row.static.equity)}.</p>;
      })}
      <p>The constant tilt uses the share of reports that passed the filter over this whole period. That share is known only in hindsight. It helps check whether simply reducing exposure explains the result.</p>
    </details>
  </section>;
}

export default function RegimeStudy() {
  const [axis, setAxis] = useState<Axis>("vol");
  const earlyVol = data.earlier.axes.vol.gap;
  const lateVol = data.recent.axes.vol.gap;
  const mix = data.mix.vol;
  return <div className="paper-lab rg-study">
    <header>
      <div className="pl-row">
        <span className="pl-kicker">Paper league &nbsp; / &nbsp; Market regimes</span>
        <Link to="/paper-league?group=pricing">Back to Priced in?</Link>
      </div>
      <h1>When did energy stocks reverse?</h1>
      <p>Reversal did better recently than in the older sample. We tested whether market conditions explain that shift across {waves.length} reporting quarters for COP, CVX, OXY, SLB and XOM.</p>
      <div className="rg-links">
        <a href="#market-conviction">Market conviction ↓</a>
        <a href="#regime-quarters">Quarterly results ↓</a>
        <a href="#regime-replay">Portfolio replay ↓</a>
      </div>
    </header>
    <Conviction/>
    <section id="regime-quarters">
      <h2>Compare market conditions</h2>
      {earlyVol != null && lateVol != null && earlyVol < 0 && lateVol < 0 && mix.adjusted != null &&
        <div className="rg-takeaway">
          <b>Reversals were weaker in elevated volatility.</b> The difference was {number(earlyVol)} in the earlier period and {number(lateVol)} recently. The recent range includes zero.
          {" "}Matching the mix of volatility states left a {number(mix.adjusted)} gap between periods, compared with {number(mix.raw)} before matching. Volatility alone does not explain the shift.
        </div>}
      <div className="rg-picker" role="group" aria-label="Market regime">
        {axes.map(key => <button type="button" key={key} aria-pressed={axis === key}
          onClick={() => setAxis(key)}>{rules[key].name}</button>)}
      </div>
      <p className="rg-rule">{rules[axis].detail} The last close of each fiscal quarter fixes its label before the reports. Changing the rule updates the chart, comparisons and replay.</p>
      <QuarterChart axis={axis}/>
      <details><summary>Compare all four splits</summary>
        <p>Each value is the difference in average reversal between the first and second state. Volatility was the primary test. The other three are exploratory.</p>
        <div className="rg-overview">
          <div><small>Condition</small><small>Earlier</small><small>Recent</small></div>
          {axes.map(key => <div key={key}>
            <span>{rules[key].name}<small>{rules[key].high} minus {rules[key].low.toLowerCase()}</small></span>
            <b>{number(data.earlier.axes[key].gap)}</b><b>{number(data.recent.axes[key].gap)}</b>
          </div>)}
        </div>
      </details>
    </section>
    <Comparisons axis={axis}/>
    <Replay axis={axis}/>
    <footer>
      <p>Each stock’s 21-session move against the other four ends before its earnings-related 8-K acceptance date. The outcome runs for 21 sessions from the open after one full session following the 10-Q. A positive score means the earlier relative move reversed. News may have arrived before the 8-K.</p>
      <p>Both periods are historical and the companies were selected with hindsight. Only Q1 through Q3 are represented. These comparisons cannot establish cause or a reliable trading rule. No broker orders.</p>
      <a href="https://github.com/Theodor3/SIGIL/blob/main/research/paper_league/regimes.md" target="_blank" rel="noreferrer">Study methods ↗</a>
    </footer>
  </div>;
}
