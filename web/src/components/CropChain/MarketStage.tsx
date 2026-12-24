import { seasonalCheck } from "./chain";
import { useState } from "react";
import { Link } from "react-router-dom";
import Plot from "../ReplayChart";
import { marketComparison, marketEvents, type Cost } from "./market";

const pct = (bp: number | null) => bp === null ? "—" :
  (bp > 0 ? "+" : "") + (bp / 100).toFixed(2) + "%";

export default function MarketStage({ week }: { week?: string }) {
  const [fee, setFee] = useState<Cost>(10);
  const [peer, setPeer] = useState<"DBA" | "SPY">("DBA");
  const event = marketEvents.find(e => e.targetWeek === week);
  const { early, late, spanning, seasons } = marketComparison(marketEvents, fee);
  const check = seasonalCheck(marketEvents, fee);
  const periods = [["2017–22", early], ["2023–26", late]] as const;
  const chart = seasons.filter(s => s.trades > 0);
  if (!marketEvents.length) return <p role="status">Report dates and price windows could not be matched. Comparison unavailable.</p>;

  return <div>
    <h3>Did slower planting lift the CORN fund?</h3>
    <p>Sigil reconstructed a forecast for 18 states using the previous USDA report.
      The rule buys CORN only if the new report falls short. Iowa weather and fieldwork are shown for context.</p>
    <div className="cc-controls" role="group" aria-label="CORN round-trip cost">
      <span>Round-trip cost</span>
      {([10, 25] as const).map(n =>
        <button type="button" key={n} onClick={() => setFee(n)} aria-pressed={fee === n}>{n} bp</button>)}
    </div>
    {event ? <>
      <dl className="cc-stats" aria-live="polite" aria-atomic="true">
        <div><dt>Forecast for {event.targetWeek}</dt><dd>{event.predicted}%</dd></div>
        <div><dt>USDA reported</dt><dd>{event.actual}%</dd></div>
        <div><dt>Rule after costs</dt><dd>{event.slow ? pct(event.CORN - fee) : "No trade"}</dd></div>
      </dl>
      <p className="cc-note">The <a href={event.sourceUrl} target="_blank" rel="noreferrer">{event.asOf} report</a> set
        the inputs. The <a href={event.targetUrl} target="_blank" rel="noreferrer">{event.release} release</a> came in
        {event.surprise === 0 ? " exactly on forecast" :
          " " + Math.abs(event.surprise) + (Math.abs(event.surprise) === 1 ? " point " : " points ") + (event.slow ? "below" : "above") + " forecast"}.
        {" "}From {event.entry} to {event.exit}, CORN moved {pct(event.CORN)} before costs.
        {!event.slow && " The rule stayed in cash for this move."}</p>
    </> : week && <p className="cc-note" role="status">No matched CORN window for the week ending {week}. The season results below use the full archive.</p>}

    <p className="cc-callout" role="status">CORN averaged <strong>{pct(early.CORN)}</strong> per slow-week trade in 2017–22
      and <strong>{pct(late.CORN)}</strong> in 2023–26. Only {late.wins} of {late.trades} later trades gained after costs.
      {" "}{peer} averaged {pct(late[peer])} on those same later dates.</p>
    <p>Across all {check.all.trades} entries the mean was <strong>{pct(check.all.CORN)}</strong> after costs.
      {check.range && <> Dropping one planting season at a time gives means from {pct(check.range[0])} to {pct(check.range[1])}.</>}</p>
    <details>
      <summary>What happened in the same part of other planting seasons?</summary>
      <p>For each slow report, compare CORN with its average return after on-time or faster reports in other years.
        Group the weeks by Sunday in seven-day intervals starting April 1. Use the same holding period and {fee} bp cost for both.</p>
      <dl className="cc-stats">
        <div><dt>Matched slow weeks</dt><dd>{pct(check.matched)}</dd></div>
        <div><dt>On time or faster</dt><dd>{pct(check.baseline)}</dd></div>
        <div><dt>Difference</dt><dd>{check.difference===null?"Unavailable":(check.difference/100).toFixed(2)+" pp"}</dd></div>
      </dl>
      <p className="cc-note">{check.pairs.length} of {check.all.trades} slow weeks matched
        {" "}{check.controls} of {check.others} other reports. Each matched slow week counts once.
        Other reports can be reused, including from later years. This comparison describes seasonality and cannot drive a historical trade.</p>
    </details>
    <div className="cc-controls" role="group" aria-label="Compare CORN on the same dates">
      <span>Compare with</span>
      {(["DBA", "SPY"] as const).map(s =>
        <button type="button" key={s} onClick={() => setPeer(s)} aria-pressed={peer === s}>
          {s === "DBA" ? "DBA · Agriculture" : "SPY · US stocks"}</button>)}
    </div>
    <Plot kind="comparison" description="Average three-session return after costs · slow reports only"
      dates={chart.map(s => s.year + " (n=" + s.trades + ")")} unit="%" series={[
        { name: "CORN", values: chart.map(s => s.CORN! / 100) },
        { name: peer, values: chart.map(s => s[peer]! / 100) },
      ]} />
    <p className="cc-note">Each year shows the number of trades (n). The replay enters at the next close after the printed release date
      and exits three sessions later. It subtracts {fee} basis points ({(fee / 100).toFixed(2)}%) once per trade.</p>

    <details>
      <summary>Did waiting for a shortfall beat buying after every report?</summary>
      <p>Both columns now average over every report, including weeks the rule sat in cash at zero return.</p>
      <div className="cc-table" tabIndex={0} role="region" aria-label="Average net CORN return per report">
        <table>
          <thead><tr><th scope="col">Seasons</th><th scope="col">Slow / total</th>
            <th scope="col">Slow only + cash</th><th scope="col">Every report</th></tr></thead>
          <tbody>{periods.map(([name, result]) =>
            <tr key={name}><th scope="row">{name}</th><td>{result.trades} / {result.reports}</td>
              <td>{pct(result.withCash)}</td><td>{pct(result.everyReport)}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="cc-note">{periods.every(([, p]) => p.withCash !== null && p.everyReport !== null && p.withCash < p.everyReport)
        && "The timing rule trailed in both periods. "}{marketEvents.length} printed releases matched.
        {" "}Windows excluded for crossing the 2023 split · {spanning}.</p>
    </details>
    <p className="cc-note">CORN tracks futures and can diverge from local corn prices.
      The split is retrospective. First-public times are unverified, and Yahoo adjusted closes were collected in December 2026.
      {" "}<Link to="/experiments/replay/corn">Inspect the forecasts and price windows</Link></p>
  </div>;
}
