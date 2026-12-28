import { useState } from "react";
import { Link } from "react-router-dom";
import markets from "./markets.json";
import odds from "./odds.json";
import "./fed.css";

const { events } = markets;
type Meeting = typeof events[number];
type Asset = keyof Meeting["moves"];
const assets: [Asset,string,string][] = [
  ["SPY","SPY","S&P 500 ETF"], ["Energy","Energy","Five energy stocks"],
  ["EURUSD","EUR/USD","Euro in dollars"], ["GBPUSD","GBP/USD","Pound in dollars"],
  ["USDJPY","USD/JPY","Dollar in yen"], ["USO","USO","Crude oil fund"], ["UNG","UNG","Natural gas fund"],
];
const matched = events.filter(e => e.matched);
const sides = [true,false] as const;
const isHold = (e:Meeting) => e.action === "hold";
const pct = (n:number, signed=false) => (signed && n>0 ? "+" : "") + n.toFixed(2) + "%";
const stamp = (s:string) => new Date(s+"T12:00Z").toLocaleDateString("en-US",{
  day:"numeric", month:"short", year:"numeric", timeZone:"UTC"
});
const title = (e:Meeting) => e.action === "hold" ? "Hold" : e.action === "raise" ? "Hike" : "Cut";

function medians(rows:Meeting[], k:Asset, signed:boolean) {
  return sides.map(hold => {
    const values = rows.filter(e => isHold(e) === hold)
      .map(e => signed ? e.moves[k] : Math.abs(e.moves[k])).sort((a,b) => a-b);
    return (values[Math.floor((values.length-1)/2)] + values[Math.floor(values.length/2)])/2;
  });
}

// Keep the axis unchanged when alternate dates are included.
function extent(signed:boolean) {
  const max = Math.max(...[events,matched].flatMap(rows => assets.flatMap(([k]) =>
    medians(rows,k,signed).map(Math.abs))));
  return Math.max(1,Math.ceil(max));
}

function Thresholds({meeting}:{meeting:Meeting}) {
  const index = odds.calendar.findIndex(c => c.date === meeting.date);
  const context = odds.calendar[index];
  const week = odds.all.week.meetings[index], day = odds.all.day.meetings[index];
  const pairs = context?.strikes.flatMap((strike,i) => {
    const early = week?.bands[i]?.band, late = day?.bands[i]?.band;
    if (!strike.ticker || early == null || late == null) return [];
    return [{...strike,early,late}];
  }) ?? [];
  const band = (v:number) => v*10 + "–" + (v+1)*10 + "%";
  return <div className="fb-evidence">
    <h3>What had Kalshi priced in?</h3>
    {pairs.length ? <>
      <p>Chance the upper Fed rate would finish strictly above each level. A tie settles No.</p>
      <table>
        <thead><tr><th>Above</th><th>7 days</th><th>24 hours</th><th>Actual</th></tr></thead>
        <tbody>{pairs.map(p => <tr key={p.ticker}>
          <th scope="row">{p.threshold.toFixed(2)}%</th>
          <td>{band(p.early)}</td><td>{band(p.late)}</td>
          <td>{context.upper>p.threshold ? "Yes" : "No"}</td>
        </tr>)}</tbody>
      </table>
      <p className="fb-small">Same contracts at both cutoffs · {context.week} and {context.day} UTC.
        These outcomes overlap, so adding the probabilities would double count them.</p>
    </> : <p className="fb-none">No eligible contract had usable quotes at both cutoffs for this meeting. The price moves remain visible.</p>}
  </div>;
}

function Timeline({asset,rows}:{asset:Asset,rows:Meeting[]}) {
  const [date,choose] = useState("2024-09-18");
  const selected = rows.find(e => e.date === date) ?? rows[rows.length-1];
  const rate = odds.calendar.find(c => c.date === selected.date);
  const limit = Math.max(1,Math.ceil(Math.max(...events.map(e => Math.abs(e.moves[asset])))));
  const fx = ["EURUSD","GBPUSD","USDJPY"].includes(asset);
  return <section className="mx-card">
    <div className="fb-head">
      <div>
        <h3>{assets.find(a=>a[0]===asset)?.[1]} · Every decision</h3>
        <p>Signed moves after each meeting. Choose a bar to inspect the dates and pre-decision quotes.</p>
      </div>
      <label>Decision date <select value={selected.date} onChange={e => choose(e.target.value)}>
        {rows.map(e=><option key={e.date} value={e.date}>{stamp(e.date)} · {title(e)}</option>)}
      </select></label>
    </div>
    <div className="fb-timeline" role="group" aria-label="Signed return by meeting">
      <div className="fb-y" aria-hidden="true"><span>+{limit}%</span><span>0</span><span>−{limit}%</span></div>
      {[2022,2023,2024,2025].map(year => <div key={year} className="fb-year">
        <div className="fb-strip">
          {events.filter(e=>e.date.startsWith(String(year))).map(e => {
            const amount = e.moves[asset];
            const excluded = !rows.includes(e);
            const label = stamp(e.date)+" · "+title(e)+(excluded ? " · Different dates" : " · "+pct(amount,true));
            return <button type="button" key={e.date} title={label} aria-label={label}
              aria-pressed={selected===e} disabled={excluded} onClick={()=>choose(e.date)}>
              {!excluded && <span data-hold={isHold(e)} style={{
                top:(50-50*Math.max(amount,0)/limit)+"%", height:50*Math.abs(amount)/limit+"%"
              }}/>}
            </button>;
          })}
        </div>
        <small>{year}</small>
      </div>)}
    </div>
    {rows.length<events.length && <p className="fb-small">Striped slots mark the {events.length-rows.length} excluded meetings. Choose All dates to inspect them.</p>}
    <div className="fb-reading">
      <div aria-live="polite">
        <span className="fb-caption">{stamp(selected.date)} · {title(selected)}</span>
        <strong data-negative={selected.moves[asset]<0}>{pct(selected.moves[asset],true)}</strong>
        <p>{assets.find(a=>a[0]===asset)?.[2]} · {fx?"ECB reference rates":"Adjusted closes"}</p>
        <div className="fb-window">
          {rate && <div><span>Upper Fed rate</span><b>{rate.prior.toFixed(2)}% → {rate.upper.toFixed(2)}%</b></div>}
          <div><span>US dates</span><b>{selected.start} → {selected.end}</b></div>
          <div><span>FX dates</span><b>{selected.fxStart} → {selected.fxEnd}</b></div>
        </div>
        {!selected.matched && <p className="fb-warning">The two windows have different dates.</p>}
      </div>
      <Thresholds meeting={selected}/>
    </div>
  </section>;
}

export default function FedBars() {
  const [all,includeAll] = useState(false);
  const [signed,showSign] = useState(false);
  const [asset,pick] = useState<Asset>("Energy");
  const rows = all ? events : matched;
  const holds = rows.filter(isHold).length;
  const limit = extent(signed);
  const mid = signed ? 50 : 0;
  const point = (value:number) => value * (100-mid) / limit;
  const selected = assets.find(a=>a[0]===asset)!;
  const matchedPair = medians(matched,asset,signed), fullPair = medians(events,asset,signed);
  const flips = (matchedPair[0]-matchedPair[1]) * (fullPair[0]-fullPair[1]) < 0;
  const ticks = signed ? [-limit,-limit/2,0,limit/2,limit] : [0,limit/4,limit/2,3*limit/4,limit];
  return <div className="fb-study">
    <div className="fb-head">
      <div><h2>What moved after the Fed?</h2>
      <p>2022–2025 · From the first close or FX fixing after the decision date to five observations later.</p>
      </div>
      <div className="fb-toggle" role="group" aria-label="Meeting dates">
        <button type="button" aria-pressed={!all} onClick={()=>includeAll(false)}>Matched dates</button>
        <button type="button" aria-pressed={all} onClick={()=>includeAll(true)}>All dates</button>
      </div>
    </div>
    <div className="fb-content">
      <section className="mx-card fb-chart" aria-label="Asset comparison">
        <div className="fb-head">
          <h3>{signed ? "Median signed move" : "Median absolute move"}</h3>
          <div className="fb-toggle" role="group" aria-label="Return metric">
            <button type="button" aria-pressed={!signed} onClick={()=>showSign(false)}>Move size</button>
            <button type="button" aria-pressed={signed} onClick={()=>showSign(true)}>Direction</button>
          </div>
        </div>
        <div className="fb-legend" aria-live="polite">
          <span data-hold="true">{holds} holds</span>
          <span data-hold="false">{rows.length-holds} changes</span>
          <span>{rows.filter(e=>e.action==="raise").length} hikes · {rows.filter(e=>e.action==="cut").length} cuts</span>
        </div>
        <div className="fb-axis" aria-hidden="true">
          {ticks.map(t=><span key={t} style={{left:mid+point(t)+"%"}}>{t}%</span>)}
        </div>
        {assets.map(([key,label]) => {
          const values = medians(rows,key,signed);
          const description = key+"-result";
          return <button className="fb-row" key={key} type="button"
            aria-label={"Inspect "+label} aria-pressed={asset===key} onClick={()=>pick(key)}
            aria-describedby={description}>
            <b>{label}</b>
            <span className="fb-pair" aria-hidden="true">
              {ticks.map(t=><i key={t} data-zero={t===0} style={{left:mid+point(t)+"%"}}/>)}
              {values.map((v,i)=><span key={i} data-hold={i===0} style={{
                width:Math.abs(point(v))+"%", marginLeft:mid+Math.min(0,point(v))+"%"
              }}/>)}
            </span>
            <span className="fb-numbers" id={description}>
              {values.map((v,i)=><span key={i} data-hold={i===0}>
                <span className="sr-only">{i===0?"Holds ":"Changes "}</span>{pct(v,signed)}
              </span>)}
            </span>
          </button>;
        })}
        <p className="fb-small">Pick an asset to compare samples. {signed ?
          "Positive means the stock, fund or first currency in the pair rose." :
          "We ignore the sign of each move before taking the median."}</p>
      </section>
      <section className="mx-card fb-focus" aria-live="polite">
        <span className="fb-caption">Calendar check · {selected[1]}</span>
        <h3>{selected[2]}</h3>
        <p>Does the comparison change when we include dates that differ between US markets and FX?</p>
        <table>
          <thead><tr><th>Sample</th><th>Holds</th><th>Changes</th></tr></thead>
          <tbody>{[matchedPair,fullPair].map((pair,i) => <tr key={i} data-current={all===(i===1)}>
            <th scope="row">{i?"All":"Matched"} · {i ? events.length : matched.length}</th>
            <td>{pct(pair[0],signed)}</td><td>{pct(pair[1],signed)}</td>
          </tr>)}</tbody>
        </table>
        <div className="fb-take" data-flip={flips}>
          <b>{flips ? "The order reverses." : "The order holds."}</b>
          <p>{flips ? "Which group has the higher median depends on including five meetings." :
            "Both samples put the same group ahead. With so few observations, that pattern could change."}</p>
        </div>
        <p className="fb-small">{asset==="Energy" ?
          "Energy averages COP, CVX, OXY, SLB and XOM before measuring the size of each move." :
          "Hikes and cuts are grouped together. Opposite moves can cancel out in the signed comparison."}</p>
      </section>
    </div>
    <Timeline asset={asset} rows={rows}/>
    <details className="mx-card"><summary>How to read the event windows</summary>
      <p>The first observation falls strictly after the decision date. We measure to the fifth observation after that starting point. This misses the immediate announcement response. Holidays can change each endpoint. Even on matching dates, ECB reference rates and US prices have different observation times.</p>
      <p>US returns use archived Yahoo adjusted closes. Energy equally weights COP, CVX, OXY, SLB and XOM at entry. USO and UNG track oil and natural gas through funds. Their returns may differ from spot prices. Currency moves use ECB euro reference crosses.</p>
      <p>Kalshi bands use the same threshold at both forecast cutoffs, linked by meeting date. We omit thresholds without qualifying two-sided quotes at both times. The thresholds overlap. A correct threshold forecast does not imply that investors anticipated the full decision or the market response.</p>
      <p>These observations cannot separate the rate decision from guidance or unrelated news. This is a historical comparison before costs. <Link to="/experiments/replay/fed">Review Fed sources ↗</Link></p>
    </details>
  </div>;
}
