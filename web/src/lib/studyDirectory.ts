import { studyStatus, type Study } from "./studies.ts";

export const studyTools = {
  rankings: { title: "Saved rankings", text: "Compare each pick with eligible stocks in its sector.", records: ["PROFITABLE-GROWTH-Q2-001", "PROFITABLE-GROWTH-BUSINESS-001"] },
  opening: { title: "First five minutes", text: "Does the opening move last until the close? Replay IBM or import minute bars.", records: ["SPY-2022-INTRADAY-001","IBM-KIBOT-30M-DEV-001"] },
  "sector-risk": { title: "Sector momentum", text: "Compare sector selection and risk weighting side by side.", records: ["PROFITABLE-GROWTH-Q2-001","SPY-TREND-QC-001"] },
  concentration: { title: "Top five stress test", text: "Remove Microsoft and Nvidia across 20 start dates.", records: ["SPY-TREND-QC-001","SPY-FOMC-OVERNIGHT-001","DIVERSIFIED-WORKBENCH-001"] }
};

export type Format = "Map" | "Replay" | "Tool" | "Report" | "Study" | "Idea";
export type Item = {
  key: string; kind: Format; title: string; text: string; url: string; terms: string;
  status: string; record?: Study; external?: boolean;
};
function tool(kind: Format, title: string, text: string, path: string, terms="", status="Interactive"): Item {
  const url = path.startsWith("/") ? path : "/experiments" + (path.startsWith("?") ? "" : "/") + path;
  return { key: "tool:" + url, kind, title, text, url, terms, status, external:url.startsWith("/research/") };
}

// One inventory for the launch links, filters, saved votes and offline workspace.
// Only the reviewed records carry registration dates or evidence statuses.
export const ideas = [
  tool("Idea","Can an early warning flag a stock decline?", "Count missed drops and false alarms against a simple baseline. Start with the saved rankings.", "rankings?question=downside","downside risk losses","Proposed"),
  tool("Idea","Which companies depend on a particular commodity?", "Test a documented supply chain before using a price shock. Explore the scenario tool.", "ripple-lab?question=materials","materials exposure","Proposed"),
  tool("Idea","Did the business improve or did accounting change?", "Compare cash growth before and after adjusting equipment spending. Start with the ServiceNow study.", "NOW-CASH?question=cash","earnings cash flow sensitivity","Proposed"),
];
export const destinations: Item[] = [
  tool("Tool","Quant terminal","Compare volatility across 150 stocks, replay order flow and test price paths, rankings and strategy mixes.","/markets?view=quant","quantitative microstructure stochastic dynamics Monte Carlo GBM OU Heston Merton jumps EQT order book volatility VWAP QLIKE HAR","Paper only"),
  tool("Tool","Market relationships","Check which ticker moved first, compare later results and explore a rolling covariance matrix.","relationships","lead lag lead-lag correlation covariance heatmap matrix stocks risk","Historical"),
  tool("Replay","Catalyst replay","Follow a gas producer to earnings. Compare cash, shares and a covered call on a fictional stock.","catalyst","options cost stock volatility NOAA EIA natural gas storage EQT CRK SM CRC earnings timeline event contracts","4 producers · Synthetic prices"),
  tool("Replay","Fed decisions","Track the dollar and SPY across 32 rate decisions.","replay/fed","federal reserve fomc monetary policy interest rates cut hike FX","32 meetings"),
  tool("Map","Global ship reports","Explore recent NOAA marine weather reports by area and time.","/markets?view=exposure&layer=Ships","atlas Ships"),
  tool("Map","Ship positions","Select a region to check nearby AIS vessels. Personal use only.","/markets?view=exposure&layer=Ships&mode=Local+AIS","atlas Ships"),
  tool("Map","World ports","Search IMF PortWatch by port, country code or industry.","/markets?view=exposure&layer=Ships&mode=Ports","atlas Ships"),
  tool("Map","Baltic AIS","Filter regional ship observations by vessel type.","/markets?view=exposure&layer=Baltic+AIS","atlas Baltic AIS"),
  tool("Map","Shipping chokepoints","Trace commodity routes to public companies and replay traffic disruptions versus SPY.","/markets?view=exposure&layer=Chokepoints","atlas Chokepoints"),
  tool("Map","Business jets","Explore sampled flights and nearby airfields.","/markets?view=exposure&layer=Jets","atlas Jets"),
  tool("Map","Satellite heat map","Inspect NASA FIRMS thermal detections by grid cell.","/markets?view=exposure&layer=Heat+map","atlas Heat map"),
  tool("Map","Night lights","Explore NASA Black Marble satellite imagery.","/markets?view=exposure&layer=Night+lights","atlas Night lights"),
  tool("Map","Facility connections","Check power plants near hazards, listed operators and outage returns.","/markets?view=exposure&layer=Connections","atlas Connections"),
  tool("Map","NYC subway map","Explore station traffic and compare wet days with the calendar baseline.","replay/transit","new york city transit ridership MTA stations NOAA rainfall weather","19 stations · Apr 2026"),
  tool("Map","Natural gas map","Compare cold forecasts, heating demand, gas deliveries, storage surprises and producer earnings.","natural-gas","NOAA EIA temperature weather HDD heating degree days withdrawal gas inventory EQT CRK SM CRC energy cold winter producers","Jan 2025 · 48 states"),
  tool("Map","Weather outlooks","Compare NOAA temperature and precipitation forecasts for two time windows.","weather-map","CPC climate rain heat drought predictors","NOAA · Jul 2023"),
  tool("Replay","From Iowa weather to feed costs","Follow two planting weeks, test the CORN fund across 88 reports and explore company feed costs.","corn-chain","weather crop chain companies company commodity corn planting USDA NOAA fieldwork map Cal-Maine Pilgrim Tyson CALM PPC TSN supply chain eggs chicken","2 weeks · 3 companies"),
  tool("Tool","Combined factor comparison","Blend two to four factors and compare their results on the same months.","diversified-strategy?focus=factor-blend","multi factor correlation basket momentum value quality ETF","2–4 of 212 factors"),
  tool("Tool","Options scenarios","Compare how price, volatility and time affect positions.","?desk=options","option P&L quantlib premium call put","Modeled exits"),
  tool("Tool",studyTools.opening.title,studyTools.opening.text,"opening","first 5 minutes intraday opening bell 5m","IBM + file import"),
  tool("Map","Corn planting map","Compare 18 states with their five-year averages on May 12, 2024.","CROP-SPATIAL-ALIGNMENT-001?focus=planting-map","USDA agriculture crops","18 states · May 2024"),
  tool("Map","Cotton forecast revisions","Inspect changes to production and export forecasts in eight countries.","cotton-forecast","USDA agriculture crops WASDE","USDA · Dec 2026"),
  tool("Tool","Research signals","Review historical candidate signals against their baselines before using them.","research-signals","failed results volume fed corn subway signal health"),
  tool("Tool","Factor comparison","Compare the ETF strategy with 212 published factors.","diversified-strategy?focus=factor-lens","DuckDB correlation"),
  ...Object.entries(studyTools).filter(([id])=>id!=="opening").map(([id,t]) => tool("Tool",t.title,t.text,id,t.records.join(" "))),
  tool("Replay","Corn planting replay","Compare weekly forecasts, actual planting and the fund reaction.","replay/corn","USDA agriculture ETF"),
  tool("Replay","Dollar and CORN","Compare four trading rules after costs.","replay/cross","FX commodity"),
  tool("Replay","Rate thresholds","Compare both sides of a saved prediction market.","replay/odds","Kalshi Fed interest rates"),
  tool("Replay","Sterling surprises","Check how March 2020 affected the sterling result.","replay/sterling","Bank of England GBP FX"),
  tool("Replay","Momentum and volume","Change the rebalance date to see how sensitive returns were.","replay/volume","equities stock timing"),
  tool("Tool","Fund holdings","Compare positions and changes in weight across two SEC reports.","?desk=filings","IVV EdgarTools OpenBB"),
  tool("Tool","Research workspace","Export tables for local pivot charts and dashboards.","?desk=workspace","Perspective FINOS"),
  tool("Report","Can Boeing’s sales growth last?","Review the two frozen forecasts for Q1 2027 revenue.","/research/company-growth/index.html","BA","Frozen forecast"),
  tool("Report","Inside the freight network","Inspect terminal dwell observations and missing release times.","freight-evidence","rail CSX","Source review"),
  tool("Report","When company guidance changes","Inspect 30 disclosure slots before looking at returns.","guidance-audit","earnings","Source review"),
  tool("Tool","Four assets, one monthly decision","Compare the ETF strategy against fixed diversification with costs.","diversified-strategy","stocks international treasuries gold"),
  tool("Tool","SPY trend versus simpler portfolios","Check drawdowns and annualized returns against two alternatives.","market-strategy","stocks buy and hold"),
  tool("Tool","Freight strategy workbench","Test a CSX and cash rule with demo or imported data.","freight-strategy","rail","Synthetic demo"),
  tool("Tool","Market Ripple Lab","Trace hypothetical freight effects before observing outcomes.","ripple-lab","supply chain scenarios","Illustrative"),
  tool("Report","Archived company cases","Compare Cal-Maine, ICF and Baxter on sales, costs and recovery.","?desk=cases","CALM ICFI BAX operating deterioration revenue", "Archived"),
  ...ideas,
  tool("Report","Diversified proposal review","Why missing allocation, cash and fee rules blocked this proposal.","?desk=proposal","assets","Rejected"),
];

// The private HTML embeds the growth report and has no routes for these tools or the online Atlas.
// Preserve the original keys so switching editions never changes vote identities.
const onlineOnly = new Set(["/experiments/weather-map","/experiments/corn-chain","/experiments/research-signals"]);
export function directory(studies: Study[], offline=false): Item[] {
  const tools = offline ? destinations.filter(item=>!item.url.startsWith("/markets?")&&!onlineOnly.has(item.url)).map(item=>
    item.url==="/research/company-growth/index.html" ? {...item,url:"/experiments/company-growth",external:false} : item
  ) : destinations;
  return [...tools, ...studies.map((record):Item=>({
    key:"study:"+record.id, kind:"Study", title:record.title, text:record.hypothesis,
    terms:[record.id,record.ticker,record.nextAction,record.stage,record.id.includes("FOMC")?"fed federal reserve":""].join(" "),
    url:"/experiments/"+encodeURIComponent(record.id), status:studyStatus(record.status), record,
  }))];
}

const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function filterDirectory(items:Item[], params:URLSearchParams, votes:Set<string>) {
  const query=normalize(params.get("q")||"");
  const words=query.split(/\s+/);
  const kind=params.get("kind")||"All";
  const status=params.get("status")||"all";
  const sort=params.get("sort");
  const rank=(i:Item)=>normalize(i.title)===query?0:normalize(i.title).includes(query)?1:2;
  return items.filter(i=>
    (kind==="All"||i.kind===kind) && (status==="all"||i.record?.status===status)
    && (params.get("votes")!=="mine"||votes.has(i.key))
    && words.every(w=>normalize([i.title,i.text,i.terms,i.status,i.kind].join(" ")).includes(w))
  ).sort((a,b)=>{
    const byTitle=a.title.localeCompare(b.title)||a.key.localeCompare(b.key);
    if (sort==="title") return byTitle;
    if (sort==="registered") return (b.record?Date.parse(b.record.createdAt):0)-(a.record?Date.parse(a.record.createdAt):0)||byTitle;
    if (sort==="kind") return a.kind.localeCompare(b.kind)||byTitle;
    if (sort==="votes" && votes.has(a.key)!==votes.has(b.key)) return votes.has(a.key)?-1:1;
    if (query && rank(a)!==rank(b)) return rank(a)-rank(b);
    if (a.record && b.record) return Date.parse(b.record.createdAt)-Date.parse(a.record.createdAt)||byTitle;
    return 0;
  });
}

export const voteKey="sigil.research-priorities.v1";
export function parseVotes(value:string|null) {
  try {
    const raw:unknown=JSON.parse(value??"[]");
    if(Array.isArray(raw)) return new Set(raw.filter((v):v is string=>typeof v==="string"&&/^(study:|tool:)/.test(v)));
  } catch { /* A damaged local preference must never disable study navigation. */ }
  return new Set<string>();
}
