import { useState } from "react";
import { companies, cornPerBushel, eggFeedCost, mealPerTon } from "./company";

const amount = (v: number) => (v < 0 ? "−" : v > 0 ? "+" : "") + "$" + Math.abs(v).toFixed(2);
const cents = (v: number) => (v > 0 ? "+" : "") + v + "¢";

export default function CompanyStage() {
  const [selected, setSelected] = useState(0);
  const [corn, setCorn] = useState(0.28);
  const [meal, setMeal] = useState(0);
  const company = companies[selected];
  const cost = eggFeedCost(corn, meal);
  return <div>
    <div className="cc-controls" role="group" aria-label="Compare company filings">
      {companies.map((c, i) => <button type="button" key={c.ticker}
        onClick={() => setSelected(i)} aria-pressed={selected === i}>{c.name}</button>)}
    </div>
    {company.ticker === "CALM" && <>
      <h3>CALM · How much does feed cost per dozen eggs?</h3>
      <p>Price a corn and soybean meal shock using the 2023 feed budget. A CORN fund return cannot tell us what the company paid.</p>
      <div className="cc-controls">
        <label>Corn change per bushel
          <select value={corn} onChange={e => setCorn(Number(e.target.value))}>
            {cornPerBushel.map(c => <option key={c} value={c}>{amount(c)}</option>)}
          </select>
        </label>
        <label>Soybean meal change per ton
          <select value={meal} onChange={e => setMeal(Number(e.target.value))}>
            {mealPerTon.map(m => <option key={m} value={m}>{amount(m)}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => { setCorn(0); setMeal(0); }}>Use actual costs</button>
      </div>
      <dl className="cc-stats" aria-live="polite" aria-atomic="true">
        <div><dt>Actual per dozen</dt><dd>${cost.base.toFixed(3)}</dd></div>
        <div><dt>Scenario per dozen</dt><dd>${cost.dollars.toFixed(3)}</dd></div>
        <div><dt>Feed cost change</dt><dd>{cents(cost.changeCents)}</dd></div>
      </dl>
      <p>An extra 28¢ per bushel adds 1¢ per dozen when meal stays flat. A $25.50 drop per ton of meal cancels that increase in this table.</p>
      <details>
        <summary>All 49 feed cost scenarios</summary>
        <div className="cc-table" tabIndex={0}>
          <table>
            <caption>Feed cost per dozen in dollars. Rows change meal per ton. Columns change corn per bushel.</caption>
            <thead><tr><th scope="col">Meal / corn</th>{cornPerBushel.map(c => <th key={c} scope="col">{amount(c)}</th>)}</tr></thead>
            <tbody>{mealPerTon.map(m => <tr key={m}>
              <th scope="row">{amount(m)}</th>
              {cornPerBushel.map(c => {
                const value = eggFeedCost(c, m);
                const color = value.changeCents > 0 ? "255,147,107" : "99,231,187";
                const active = corn === c && meal === m;
                return <td key={c} aria-current={active || undefined}
                  style={{ background: "rgba(" + color + "," + Math.abs(value.changeCents) * 0.055 + ")",
                    outline: active ? "2px solid currentColor" : undefined, outlineOffset: "-2px" }}>
                  {value.dollars.toFixed(3)}
                </td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>
        <p className="cc-note">Orange costs more than the 2023 baseline. Green costs less. The outline marks your selection.</p>
      </details>
      <p className="cc-note">Cal-Maine could fix the local price difference from futures months ahead. This table leaves egg selling prices out.</p>
    </>}
    {company.ticker === "PPC" && <>
      <h3>PPC · How much of the feed bill was corn?</h3>
      <dl className="cc-stats">
        <div><dt>Corn</dt><dd>43.9%</dd></div>
        <div><dt>Soybean meal</dt><dd>38.1%</dd></div>
        <div><dt>Wheat</dt><dd>4.1%</dd></div>
      </dl>
      <p>These are shares of Pilgrim’s Pride’s 2023 feed costs. A 10% increase in corn alone would add about 4.4% to the feed bill if quantities and all other prices held steady.</p>
      <p className="cc-note">The company tested a different shock. A 10% increase across its feed ingredients would have added about $430 million to 2023 cost of sales before hedging. Fixed purchases, futures and options can soften the impact.</p>
    </>}
    {company.ticker === "TSN" && <>
      <h3>TSN · What does Tyson include in feed costs?</h3>
      <dl className="cc-stats">
        <div><dt>Feed share of domestic chicken growing cost</dt><dd>≈61%</dd></div>
        <div><dt>Corn alone</dt><dd>Unspecified</dd></div>
      </dl>
      <p>That 61% includes corn, soybean meal and other ingredients. Applying a corn price change to the whole amount would overstate the direct cost effect.</p>
      <p className="cc-note">The $23 million figure in Tyson’s 10-K measures how much its open corn derivatives could change in value under a 10% price move on September 30, 2023. The physical feed bill and net earnings impact remain unknown here.</p>
    </>}
    <p><a href={company.url} target="_blank" rel="noopener noreferrer">{company.ticker} 10-K ↗</a> · {company.section}</p>
    <p className="cc-note">Year ended {company.yearEnd} · Filed {company.filed}, before the May 2024 replay. Purchasing terms could have changed since filing.</p>
    <p className="cc-callout">Equity response untested. We lack matched stock returns, hedge coverage and selling prices for this event.</p>
  </div>;
}
