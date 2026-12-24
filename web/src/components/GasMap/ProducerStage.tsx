import { Link } from "react-router-dom";
import { producers, producerMatches, quarterBcf, settlementCents, type Producer } from "./producers";

type Props = { state:string; region:string; ticker:string; week:string; onSelect:(ticker:string)=>void };
const income = (amount:number) => (amount<0?"−":"")+"$"+Math.abs(amount).toFixed(1)+"M";
const price = (n:number|null) => n===null?"Unavailable":"$"+n.toFixed(2);
const gas = (p:Producer) => ("mmcfDaily" in p.gas?"≈":"")+quarterBcf(p).toFixed(2)+" Bcf";

export default function ProducerStage({state,region,ticker,week,onSelect}:Props) {
  const local=producerMatches(state);
  const selected=producers.find(p=>p.ticker===ticker)??local[0]??null;
  const change=selected ? settlementCents(selected) : null;
  return <div>
    <h3>What did producers earn in Q1 2025?</h3>
    <p>{local.length ? <><strong>{state}</strong> appears in the production footprint of {local.map(p=>p.ticker).join(" and ")}.</>
      : <>None of these four producers has a mapped operation in <strong>{state}</strong>. Choose a company to compare.</>}
      {region && <> The {region} storage region cannot tell us where a producer sold its gas.</>}</p>
    <div className="gm-controls" role="group" aria-label="Producer earnings">
      {producers.map(p=><button type="button" key={p.ticker}
        aria-pressed={selected===p} onClick={()=>onSelect(p.ticker)}>{p.ticker}</button>)}
    </div>
    {selected && <>
      <h3>{selected.name} · {selected.basin}</h3>
      {local.includes(selected) && <div className="gm-replay">
        <Link to={`/experiments/catalyst?state=${state}&ticker=${selected.ticker}&week=${week}`}>Compare scenarios →</Link>
        <span>Replay the evidence and try a fictional covered call.</span>
      </div>}
      <p className="gm-note">{!local.includes(selected) && "Outside the selected state · "}
        {selected.states.join(" / ")} · Results released <time dateTime={selected.released}>{selected.released}</time></p>
      <dl className="gm-stats" aria-live="polite" aria-atomic="true">
        <div><dt>GAAP net income</dt><dd>{income(selected.incomeMillion)}</dd></div>
        <div><dt>Q1 2024 net income</dt><dd>{income(selected.priorIncomeMillion)}</dd></div>
        <div><dt>Q1 2025 gas {selected.gas.kind}</dt><dd>{gas(selected)}</dd></div>
      </dl>
      <p>{selected.detail}</p>
      <dl className="gm-stats">
        <div><dt>Before settlements / Mcf</dt><dd>{price(selected.before)}</dd></div>
        <div><dt>Realized / Mcf</dt><dd>{price(selected.after)}</dd></div>
        <div><dt>Price difference / Mcf</dt><dd>{change===null?"Unavailable":(change>0?"+":"")+change+"¢"}</dd></div>
      </dl>
      <p>{selected.hedge}</p>
      <p className="gm-note">
        <a href={selected.releaseUrl} target="_blank" rel="noreferrer">{selected.ticker} results ↗</a>
        {" · "}<a href={selected.filing} target="_blank" rel="noreferrer">Quarterly filing ↗</a>
        {selected.footprintUrl && <>{" · "}<a href={selected.footprintUrl} target="_blank" rel="noreferrer">Well locations ↗</a></>}
      </p>
    </>}
    <details>
      <summary>Compare all four producers</summary>
      <div className="gm-table" role="region" aria-label="Q1 2025 producer comparison" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Ticker</th><th scope="col">Mapped states</th>
            <th scope="col">Gas volume</th><th scope="col">Realized / Mcf</th>
            <th scope="col">Net income</th></tr></thead>
          <tbody>{producers.map(p=><tr key={p.ticker}>
            <th scope="row">{p.ticker}</th><td>{p.states.join(", ")}</td><td>{gas(p)} {p.gas.kind}</td>
            <td>{price(p.after)}</td><td>{income(p.incomeMillion)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="gm-note">EQT reports gas sold. The others report production. California Resources reports a rounded daily average, multiplied here by 90 days. Rounded prices give an approximate hedge effect.</p>
    </details>
    <p className="gm-note">Mcf means 1,000 cubic feet. Bcf means one billion. Prices include cash settlements.
      Consolidated net income includes any share owed to minority owners.</p>
    <p className="gm-callout">The companies reported these results after March 31. A single January storage report cannot explain quarterly earnings or predict a stock move.</p>
  </div>;
}
