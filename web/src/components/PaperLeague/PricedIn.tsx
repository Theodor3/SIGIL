import { useState } from "react";
import { Link } from "react-router-dom";
import anticipation from "./anticipation.json";
import expectations from "./expectations.json";
import reversals from "./reversals.json";
import replay from "./priceReplay.json";
import EnergyReplay from "./EnergyReplay";
import "./priced.css";

type Period = "iex" | "earlier";
type Sample = (typeof anticipation)[Period];
type Report = Sample["events"][number];
type Bounds = (number | null)[] | null;

const periods = { iex: "IEX", earlier: "Earlier Yahoo" };
const companies: Record<string, number> = { COP: 1163165, CVX: 93410, OXY: 797468, SLB: 87347, XOM: 34088 };
const methods = "https://github.com/Theodor3/SIGIL/blob/main/research/paper_league/";

function secLink(event: Report, accession: string) {
  const id = event.ticker === "XOM" && event.filed >= "2026-07-01" ? 2115436 : companies[event.ticker];
  return "https://www.sec.gov/Archives/edgar/data/" + id + "/" + accession.replace(/-/g, "") + "/" + accession + "-index.htm";
}

function signed(value: number | null, places = 2) {
  if (value == null) return "—";
  const rounded = Number(value.toFixed(places));
  return (rounded > 0 ? "+" : "") + rounded.toFixed(places);
}

function interval(bounds: Bounds, units = " pp", places = 2) {
  if (bounds?.[0] == null || bounds[1] == null) return "Too few observations for a range";
  return "95% range " + signed(bounds[0], places) + " to " + signed(bounds[1], places) + units;
}

function interpretation(bounds: Bounds) {
  if (bounds?.[0] == null || bounds[1] == null) return "The estimate is uncertain.";
  if (bounds[0] <= 0 && bounds[1] >= 0) return "The range includes zero, so the difference is inconclusive.";
  return "The range excludes zero in this historical sample.";
}

function WindowChart({ sample, spy }: { sample: Sample; spy: boolean }) {
  const { ahead, behind } = sample.summary;
  const windows = [
    { name: "Before the 8-K", timing: "21 sessions ending at the prior close",
      values: spy ? [ahead.spyBefore, behind.spyBefore] : [ahead.before, behind.before] },
    { name: "Through the filings", timing: "From that close to the first full close after the 10-Q",
      values: spy ? [ahead.spyNews, behind.spyNews] : [ahead.news, behind.news] },
    { name: "After the 10-Q", timing: "From the next open to the open 21 sessions later",
      values: spy ? [ahead.spy, behind.spy] : [ahead.after, behind.after] },
  ];
  const scale = Math.max(1, Math.ceil(Math.max(...windows.flatMap(w => w.values.map(v => Math.abs(v ?? 0))))));
  return <figure aria-label="Average signed excess returns by window">
    <h2>How the stock moved</h2>
    <p>Above zero, the stock beat the benchmark for a positive surprise or lagged it for a negative one. Below zero, it moved the other way.</p>
    <div className="pi-axis" aria-hidden="true">
      <span>−{scale}</span><span>0</span><span>+{scale} pp</span>
    </div>
    {windows.map(({ name, timing, values }) => <div key={name} className="pi-window">
      <h3>{name}</h3><small>{timing}</small>
      {values.map((v, i) => {
        const offset = 50 * (v ?? 0) / scale;
        return <div className={"pi-bar " + (i ? "pi-against" : "pi-with")} key={i}>
          <span>{i ? "Against EPS" : "With EPS"}</span>
          <div className="pi-track" aria-hidden="true">
            <div style={{ left: (50 + Math.min(0, offset)) + "%", width: Math.abs(offset) + "%" }} />
          </div>
          <b>{signed(v)}</b>
        </div>;
      })}
    </div>)}
    <figcaption>Mean excess return in percentage points (pp), signed by the surprise. The windows exclude the overnight move before entry and cannot be added together.</figcaption>
  </figure>;
}

// Keep both samples on one zero-centered scale so the range widths are comparable.
function GapChart({ period, spy }: { period: Period; spy: boolean }) {
  const rows = (["iex", "earlier"] as const).map(key => {
    const s = anticipation[key].summary;
    return { key, gap: spy ? s.spyGap : s.gap, ci: spy ? s.spyCi : s.ci };
  });
  const scale = Math.max(1, Math.ceil(Math.max(...rows.flatMap(r => [r.gap, ...(r.ci ?? [])].map(v => Math.abs(v ?? 0))))));
  const position = (n: number) => (50 + 50 * n / scale) + "%";
  return <figure className="pi-ranges" aria-label="Difference between the groups across two separate periods">
    <h3>Does the gap hold across periods?</h3>
    {rows.map(({ key, gap, ci }) => <div key={key} className="pi-period" data-active={period === key}>
      <div className="pl-row"><b>{periods[key]}</b><b>{signed(gap)} pp</b></div>
      <div className="pi-whisker" aria-hidden="true">
        {ci?.[0] != null && ci[1] != null && <span style={{ left: position(ci[0]), right: position(-ci[1]) }} />}
        {gap != null && <em style={{ left: position(gap) }} />}
      </div>
      <small>{interval(ci)}</small>
    </div>)}
    <figcaption>The line spans the middle 95% of resampled gaps. The dot marks the estimate and the vertical tick marks zero. Earlier Yahoo windows end before IEX starts.</figcaption>
  </figure>;
}

function Comparison({ period, spy }: { period: Period; spy: boolean }) {
  const s = anticipation[period].summary;
  const gap = spy ? s.spyGap : s.gap;
  const ci = spy ? s.spyCi : s.ci;
  return <div>
    <h2>What remained after the filings?</h2>
    <div className="pi-verdict" role="status">
      <strong>{signed(gap)} pp</strong>
      <b>21-session gap · With EPS minus Against EPS</b>
      <div>{interval(ci)}</div>
      <p>{gap == null ? "Both groups are needed." : gap === 0 ? "The two groups tied." :
        "Stocks that had already moved with the surprise showed " + (gap < 0 ? "weaker" : "stronger") + " follow-through."} {interpretation(ci)}</p>
    </div>
    <div className="pi-hits">
      {[s.ahead, s.behind].map((group, i) => <div key={i}>
        <b className={i ? "pi-against" : "pi-with"}>{i ? "Against EPS" : "With EPS"}</b>
        <div>{spy ? group.spyContinued : group.continued} of {group.n} continued</div>
      </div>)}
    </div>
    <GapChart period={period} spy={spy} />
  </div>;
}

function Checks({ sample }: { sample: Sample }) {
  const s = sample.summary;
  const rows = [
    ["Main estimate", s.gap],
    ["8-K on an earlier date · " + s.strictN + " reports", s.strictGap],
    ["Entry and exit one open later · " + s.delayN + " reports", s.delayGap],
    ["Omit the largest absolute outcome", s.omitLargest],
    ["Compare within " + s.pairedWaves + " shared quarters", s.withinWave],
  ] as const;
  return <details>
    <summary>Check timing, outliers and oil direction</summary>
    <div className="pi-pair">
      <div>
        <h3>21-session gap against energy peers</h3>
        {rows.map(([title, value]) => <div className="pi-row" key={title}>
          <span>{title}</span><b>{signed(value)} pp</b>
        </div>)}
        <p>Ending the prior window five sessions earlier changed the group for {s.switched} of {s.bufferedN} reports. On those same reports the gap moved from {signed(s.bufferedMatched)} to {signed(s.bufferedGap)} pp.</p>
      </div>
      <div>
        <h3>Did oil move with the surprise too?</h3>
        {[s.oilAligned, s.oilOpposed].map((group, i) => <div className="pi-oil" key={i}>
          <div className="pl-row"><span>{i ? "Oil disagreed" : "Oil agreed"} · {group.ahead.n + group.behind.n} reports</span>
            <b>{signed(group.gap)} pp</b></div>
          <small>{interval(group.ci)}</small>
        </div>)}
        <small>Oil direction uses USO minus SPY over the same 21 sessions before the 8-K. Both checks use the four energy peers regardless of the chart benchmark.</small>
      </div>
    </div>
    <p>A prior move can reverse on its own. Even a negative gap here cannot isolate the effect of earnings from a simple price reversal.</p>
  </details>;
}

function Reports({ sample, spy }: { sample: Sample; spy: boolean }) {
  const [ticker, setTicker] = useState("All");
  const [move, setMove] = useState("all");
  const [limit, setLimit] = useState(10);
  const rows = sample.events.filter(r =>
    (ticker === "All" || r.ticker === ticker) &&
    (move === "all" || (move === "ahead" ? r.before > 0 : r.before < 0))
  ).reverse();
  return <details className="pi-events">
    <summary>Inspect individual reports</summary>
    <div className="pi-controls">
      <label>Company<select value={ticker} onChange={e => { setTicker(e.target.value); setLimit(10); }}>
        {["All", ...Object.keys(companies)].map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>Prior move<select value={move} onChange={e => { setMove(e.target.value); setLimit(10); }}>
        <option value="all">Both groups</option><option value="ahead">With EPS</option><option value="behind">Against EPS</option>
      </select></label>
      <small>{rows.length} matching reports · Signed pp vs {spy ? "SPY" : "peers"}</small>
    </div>
    {rows.length ? <div className="pl-scroll" tabIndex={0} role="region" aria-label="Report dates and signed excess returns">
      <table>
        <thead><tr>{["Report", "EPS score", "Prior move", "Before", "Filings", "After", "Prior close", "8-K candidate", "10-Q", "Decision close", "Entry", "Exit"].map(title =>
          <th scope="col" key={title}>{title}</th>)}</tr></thead>
        <tbody>{rows.slice(0, limit).map(r => <tr key={r.accession}>
          <td>{r.ticker} {r.wave}</td><td>{signed(r.score)}</td>
          <td className={r.before > 0 ? "pi-with" : "pi-against"}>{r.before > 0 ? "With EPS" : "Against EPS"}</td>
          <td>{signed(spy ? r.spyBefore : r.before)}</td><td>{signed(spy ? r.spyNews : r.news)}</td>
          <td>{signed(spy ? r.spy : r.after)}</td><td>{r.through}</td>
          <td><a href={secLink(r, r.candidateAccession)} target="_blank" rel="noreferrer">{r.candidate} ↗</a></td>
          <td><a href={secLink(r, r.accession)} target="_blank" rel="noreferrer">{r.filed} ↗</a></td>
          <td>{r.decision}</td><td>{r.entry}</td><td>{r.exit}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p>No reports match this selection.</p>}
    {rows.length > limit && <button className="pl-btn" onClick={() => setLimit(limit + 20)}>Show more reports</button>}
  </details>;
}

function Placebo({ period }: { period: Period }) {
  const r = reversals[period];
  const recent = reversals.yahooRecent;
  return <section className="pi-placebo" id="reversal-check">
    <h2>Were reversals stronger around earnings?</h2>
    <p>We tested whether a stock’s prior 21-session move against its four peers reversed after the filing. This rule uses prices alone. The recent and earlier samples point in opposite directions.</p>
    <div className="pi-pair">
      <div>
        <h3>Mean reversal after the filing vs earlier dates</h3>
        <div className="pi-shift"><small>Sample</small><small>After</small><small>Earlier</small><small>Gap</small></div>
        {(["iex", "earlier"] as const).map(key => {
          const row = reversals[key];
          return <div className="pi-shift" key={key} data-active={period === key}>
            <b>{periods[key]}</b><span>{signed(row.matchedReal)}</span><span>{signed(row.placebo)}</span><b>{signed(row.gap)}</b>
          </div>;
        })}
        <p>Positive means reversal, in points before costs. The placebo moves the entire test earlier so its 21-session outcome ends at the open on the last trading day before the 8-K date.</p>
      </div>
      <div className="pi-placebo-result">
        <h3>{periods[period]} · {r.matched} matched reports</h3>
        <div className="pi-row"><span>After the filing minus earlier</span><b>{signed(r.gap)} pp</b></div>
        <small>{interval(r.ci)}. {r.matchedHits} reversals after filing vs {r.placeboHits} on earlier dates.</small>
        <p>Possible peer disclosures overlapped {r.peerNews} of {r.matched} earlier windows. Excluding those left {r.quietN} comparisons and a gap of {signed(r.quietGap)} pp. Too few remain to isolate earnings news.</p>
      </div>
    </div>
    <details><summary>Check the dates and price source</summary>
      <p>This follow-up keeps the filing dates from the original study. The earlier window excludes known or possible quarterly disclosures by the same company. The event sample selector above controls this check. The benchmark stays fixed at four peers.</p>
      <p>On the same recent dates, Yahoo prices gave a gap of {signed(recent.gap)} pp versus {signed(reversals.iex.gap)} pp for IEX. These are two measurements of the same reports.</p>
    </details>
  </section>;
}

function Forecast() {
  const [source, setSource] = useState<"yahoo" | "iex">("yahoo");
  const s = expectations[source];
  const drift = s.drift;
  const models = [
    ["SPY", s.market],
    ["SPY + stocks", s.prices],
    ["SPY + stocks + oil & gas", s.full],
  ] as const;
  return <section id="forecasts">
    <div className="pl-row">
      <h2>Did oil and gas tell us more than stock prices?</h2>
      <div className="pi-controls">
        <label>Forecast sample<select value={source} onChange={e => setSource(e.target.value === "iex" ? "iex" : "yahoo")}>
          <option value="yahoo">Yahoo · full history</option><option value="iex">IEX · shorter history</option>
        </select></label>
      </div>
    </div>
    <p>{s.n} forecasts · {s.waves} reporting quarters · {s.first} to {s.last} by quarter end. The forecast test uses overlapping histories and trains separately for each source.</p>
    <div className="pi-pair">
      <div>
        <h3>Predict the seasonal EPS score</h3>
        <div className="pi-model"><small>Inputs</small><small>Avg. error</small><small>Sign correct</small></div>
        {models.map(([title, model]) => <div className="pi-model" key={title}>
          <span>{title}</span><b>{model.mae.toFixed(3)}</b>
          <div>{model.signPct.toFixed(1)}%<div className="pi-accuracy" aria-hidden="true"><div style={{ width: model.signPct + "%" }} /></div></div>
        </div>)}
        <p>Adding oil and gas {s.maeGain >= 0 ? "reduced" : "increased"} average absolute error by {Math.abs(s.maeGain).toFixed(3)} on a score from −1 to +1.</p>
        <small>Error reduction · {interval(s.maeCI, "", 3)}</small>
      </div>
      <div>
        <h3>Subtract the forecast from the EPS score</h3>
        <p>Removing the full forecast flipped the sign on {drift.switched} of {drift.n} reports. Compare the mean signed return against peers over the following 21 sessions.</p>
        <div className="pi-row"><span>Seasonal EPS alone · {drift.rawHits} correct</span><b>{signed(drift.rawPp)} pp</b></div>
        <div className="pi-row"><span>After removing the price forecast</span><b>{signed(drift.pricesResidualPp)} pp</b></div>
        <div className="pi-row"><span>After removing the full forecast · {drift.residualHits} correct</span><b>{signed(drift.residualPp)} pp</b></div>
        <div className="pi-row"><span>Full adjustment vs EPS alone</span><b>{signed(drift.gainPp)} pp</b></div>
        <small>{interval(drift.ci)}. {interpretation(drift.ci)}</small>
        {drift.neutral > 0 && <p>Neutral forecasts after subtraction ({drift.neutral}) counted as zero signed return and no directional hit.</p>}
      </div>
    </div>
    <details><summary>How the forecasts were tested</summary>
      <p>Each model learned from at least eight earlier reporting quarters. The price inputs describe the past 21 sessions and how average prices changed from the same quarter a year ago. The final model adds changes in average WTI crude and Henry Hub natural gas prices.</p>
      <p>Inputs end before the 8-K acceptance date, with at least 14 calendar days after quarter end. Revised prices and late filings limit what we can say about information actually available then.</p>
      <p>Moving the cutoff five sessions earlier left {s.embargo.n} forecasts. On that sample the reduction in average absolute error from adding commodities was {signed(s.embargo.maeGain, 3)}.</p>
      <p>Each range uses 5,000 resamples of whole fiscal years. We keep the forecasts fixed and withhold ranges below five years.</p>
    </details>
  </section>;
}

function PortfolioReplay() {
  const { rows, stats, periods: restarts, coverage, stress } = replay;
  const gap = rows.full.returnPct - rows.earnings.returnPct;
  const losses = restarts.filter(p => p.returns.full < p.returns.earnings).length;
  const strategies = [
    ["Plain earnings", rows.earnings],
    ["Subtract prices only", rows.prices],
    ["Subtract prices, oil & gas", rows.full],
    ["Equal weight", rows.control],
    ["SPY", rows.spy],
  ] as const;
  const checks = [
    ["No fees", stress["0"].full, stress["0"].earnings],
    ["25 bp per side", stress["25"].full, stress["25"].earnings],
    ["One open later", stress.late.full, stress.late.earnings],
    ["Forecast cutoff five sessions earlier", rows.buffered, rows.earnings],
  ] as const;
  return <section className="pi-portfolio" id="contest-replay">
    <div className="pl-row">
      <h2>Did the forecast help a 36-stock portfolio?</h2>
      <small>{replay.start} to {replay.end} · 901 sessions</small>
    </div>
    <div className="pi-highlight">
      <strong>{signed(gap)} pp</strong>
      <div>Subtracting the full forecast {gap < 0 ? "trailed" : "matched or beat"} plain earnings over the full replay and fell behind in {losses} of {restarts.length} separate restarts.</div>
    </div>
    <div className="pi-pair">
      <div>
        <h3>Cumulative return after costs</h3>
        <div className="pi-cost"><small>Strategy</small><small>Fees</small><small>Net return</small></div>
        {strategies.map(([name, row]) => <div className="pi-cost" key={name}>
          <span>{name}</span><span>${row.cost.toFixed(2)}</span><b>{signed(row.returnPct)}%</b>
        </div>)}
        <p>Adding oil and gas to the price forecast changed the net return by {signed(rows.full.returnPct - rows.prices.returnPct)} pp. Both versions adjusted the same {coverage.covered} of {coverage.eligible} eligible energy reports.</p>
      </div>
      <div>
        <h3>Full adjustment minus plain earnings</h3>
        {restarts.map(({ start, end, returns }) => {
          const change = returns.full - returns.earnings;
          return <div className="pi-row" key={start}>
            <span>{start} to {end}</span><b className={change < 0 ? "loss" : "gain"}>{signed(change)} pp</b>
          </div>;
        })}
        <p>Each period restarted with $10,000. The full replay ran continuously. These periods reuse its data and cannot count as independent confirmation.</p>
      </div>
    </div>
    <small>Historical simulation only. The stock portfolios resized every five sessions at the next open with {replay.bps} basis points charged on each purchase and sale. SPY was held throughout. No leverage or changes to the forward contest.</small>
    <details><summary>Check trading costs and timing</summary>
      <div className="pi-pair">
        <div>
          <h3>Full adjustment vs plain earnings</h3>
          {checks.map(([title, adjusted, baseline]) => <div className="pi-row" key={title}>
            <span>{title}</span><b>{signed(adjusted.returnPct - baseline.returnPct)} pp</b>
          </div>)}
        </div>
        <div>
          <h3>Five-session comparisons</h3>
          <p>The forecast changed weights in {stats.full.changed} of {replay.intervals} intervals. It beat plain earnings in {stats.full.wins} of the changed intervals.</p>
          <p>The average gap across all intervals was {signed(stats.full.mean)} basis points. {interval(stats.full.ci, " bp")}. This range describes the average five-session difference.</p>
        </div>
      </div>
      <p>The replay uses the long Yahoo history and spot commodity series for forecasts, then IEX opening prices to value every portfolio. The selectors above do not change this test. Only the five energy scores could change before reweighting all 36 stocks. Reports without forecasts kept their original scores.</p>
    </details>
  </section>;
}

export default function PricedIn() {
  const [period, setPeriod] = useState<Period>("iex");
  const [spy, setSpy] = useState(false);
  const sample = anticipation[period];
  return <div className="paper-lab pi">
    <header>
      <div className="pl-row">
        <span className="pl-kicker">Paper league &nbsp; / &nbsp; Energy research</span>
        <Link to="/paper-league?group=signals&amp;book=confirmed">See the competing portfolios ↗</Link>
      </div>
      <h1>Was the earnings surprise priced in?</h1>
      <p>Among COP, CVX, OXY, SLB and XOM, prior price moves often reversed after recent filings. The same pattern failed in older data. Adjusting earnings for prices, oil and gas also trailed plain earnings after costs.</p>
      <div className="pi-links">
        <a href="#reversal-check">Reversal check ↓</a>
        <a href="#energy-replay">Five-stock replay ↓</a>
        <a href="#forecasts">Earnings forecasts ↓</a>
        <a href="#contest-replay">36-stock replay ↓</a>
      </div>
    </header>
    <section>
      <div className="pl-row">
        <div>
          <b>{sample.summary.n} reports · {sample.summary.waves} reporting quarters</b>
          <div className="pl-stamp">First entry {sample.first} · Last exit {sample.last}</div>
        </div>
        <div className="pi-controls">
          <label>Event sample<select value={period} onChange={e => setPeriod(e.target.value === "earlier" ? "earlier" : "iex")}>
            <option value="iex">IEX · recent</option><option value="earlier">Yahoo · earlier only</option>
          </select></label>
          <label>Benchmark<select value={spy ? "spy" : "peers"} onChange={e => setSpy(e.target.value === "spy")}>
            <option value="peers">Energy peers</option><option value="spy">SPY</option>
          </select></label>
        </div>
      </div>
      <p className="pi-explain">We group stocks by whether their move against the other four energy stocks went <b className="pi-with">with</b> or <b className="pi-against">against</b> the eventual earnings surprise. Switching to SPY keeps those groups fixed.</p>
      <div className="pi-pair">
        <WindowChart sample={sample} spy={spy} />
        <Comparison period={period} spy={spy} />
      </div>
      <Checks sample={sample} />
      <Reports key={period} sample={sample} spy={spy} />
    </section>
    <Placebo period={period} />
    <EnergyReplay />
    <Forecast />
    <PortfolioReplay />
    <footer>
      <p>We compare year-over-year changes in diluted GAAP earnings per share (EPS) with eight previous changes. This measures a seasonal surprise without analyst estimates. We required one earnings-related 8-K accepted before the 10-Q. Public news may have come sooner.</p>
      <p>Event ranges use 5,000 resamples of adjacent reporting quarters. Event comparisons are gross of costs. Portfolio replays show net returns after simulated trading costs unless labeled otherwise. No broker orders.</p>
      <div className="pi-links">
        <Link to="/paper-league?group=oil">Compare oil &amp; earnings ↗</Link>
        <a href={methods + "anticipation.md"} target="_blank" rel="noreferrer">Event study methods ↗</a>
        <a href={methods + "expectations.md"} target="_blank" rel="noreferrer">Forecast methods ↗</a>
        <a href={methods + "price_filter.md"} target="_blank" rel="noreferrer">36-stock replay methods ↗</a>
      </div>
    </footer>
  </div>;
}
