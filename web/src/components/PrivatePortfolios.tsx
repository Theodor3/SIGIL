import "./privatePortfolios.css"

export type ReviewSnapshot = {
  asOf: string
  robinhood: {suffix:string; buys:number; sells:number; through:string; lastActivity:string; desk:string}
  model: {names:number; fraction:number; ageHours:number}
}
type Summary = { holdings_count?:number; total_value?:number; is_demo?:boolean }
type Props = {alpaca?:Summary; saved?:ReviewSnapshot; exposure?:number}

export function isPrivateHost(name:string) {
  return ["localhost","127.0.0.1","[::1]"].includes(name)
}

export default function PrivatePortfolios({alpaca,saved,exposure}:Props) {
  const rh=saved?.robinhood
  const model=saved?.model
  const hasSummary=alpaca?.is_demo===false && typeof alpaca.holdings_count==="number"
  const fraction=model?.fraction ?? exposure
  const known=fraction!==undefined && Number.isFinite(fraction) && fraction>=0 && fraction<=1
  return <section className="portfolio-views" aria-label="Portfolio sources">
    <header><h2>Portfolio check</h2><span>{saved?.asOf ?? "Separate sources"} · Read only</span></header>
    <div className="portfolio-grid">
      <article>
        <h3>Alpaca <span>Broker</span></h3>
        <strong>{alpaca?.is_demo ? "Demo mode" : hasSummary ? alpaca?.holdings_count+" positions" : "No position snapshot"}</strong>
        <p>{hasSummary ? "Latest dashboard response. Broker timestamp unavailable." : "No verified account balance in this view."}</p>
        <details><summary>Check account history</summary>Positions show current holdings. Performance uses historical equity and fills. Confirm the account reset date before comparing returns across it.</details>
      </article>
      <article>
        <h3>Robinhood {rh && "•"+rh.suffix} <span>Claude review</span></h3>
        <strong>{rh?.desk ?? "No connection here"}</strong>
        <p>{rh ? rh.buys+" buy records · "+rh.sells+" sell records. Last trade "+rh.lastActivity+"." : "A Sigil target cannot confirm a fill or a cash balance."}</p>
        <details><summary>Check the handoff</summary>{rh ? rh.through+" by settlement date. Records may be incomplete. Three November runs rejected prior-day targets. The active brief is separate." : "Compare the decision date, Claude review and broker confirmation separately."}</details>
      </article>
      <article>
        <h3>Sigil <span>Model only</span></h3>
        <strong>{known ? Math.round(fraction*100)+"% target exposure" : "Target unavailable"}</strong>
        <p>{model ? model.names+" names · "+Math.round((1-model.fraction)*100)+"% cash. Already "+model.ageHours+" hours old at review." : "A regime target is an allocation goal. Actual fills can differ."}</p>
        <details><summary>Why holdings can differ</summary>A previous holding may remain after its rank drops. Count it against the budget before accepting a new position. Never add this target to broker balances.</details>
      </article>
    </div>
  </section>
}
