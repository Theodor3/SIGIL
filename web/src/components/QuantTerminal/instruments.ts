import archive from "../../../public/research/diversified-history.json";
import market from "../Markets/markets.json";
import equities from "./equityData.json";
import history from "./localHistory";
import eqt from "./eqt.json";
import type { Instrument } from "./scenario";
import { evaluateDiversified, validateDiversifiedDataset } from "../../lib/diversifiedStrategy";

const funds = {SPY:"S&P 500", EFA:"Developed ex-US", IEF:"7-10Y Treasuries", GLD:"Gold", BIL:"1-3 month T-bills"};
// The following day's quote is available for historical inspection only.
const throughRelease=eqt.closes.filter(row=>row.date<="2025-04-22");
const portfolio = evaluateDiversified(validateDiversifiedDataset(archive), {costBpsPerSide:10});
export const strategyHistories:Instrument[] = (["strategy","benchmark"] as const).map(key=>({
  id:"funds-"+key, ticker:key==="strategy"?"Sigil SMA200":"Equal ETFs",
  group:"Sigil strategies", name:key==="strategy"?"Monthly trend with T-bills":"Four-fund benchmark",
  dates:portfolio.equity.map(point=>point.date), closes:portfolio.equity.map(point=>point[key]),
  source:"Sigil four-fund "+key+" · simulated equity after 10 bp per side",
}));
export const assets: Instrument[] = [
  {
    id:"EQT", ticker:"EQT", name:"EQT Corp.", group:"Catalyst",
    dates:throughRelease.map(row=>row.date), closes:throughRelease.map(row=>row.close),
    source:"DoltHub · post-no-preference/stocks · daily close",
  },
  ...Object.entries(funds).map(([ticker, name]) => ({
    id:ticker, ticker, name, group:"ETF history", source:"Yahoo · adjusted close",
    dates:archive.rows.map(row => row.date),
    closes:archive.rows.map(row => row[ticker as keyof typeof funds]),
  })),
  ...equities.stocks.map((stock):Instrument=>{
    const long=history[stock.ticker];
    return {
      id:"index-"+stock.ticker, ticker:stock.ticker, name:stock.name, group:"Equities", indexed:!long,
      dates:long?.dates??stock.dates, closes:long?.closes??stock.trend,
      source:long?"Yahoo · adjusted close · local archive":"Yahoo · last 64 closes indexed to 100",
    };
  }),
  ...market.instruments.filter(a => a.unit === "%" && (a.group!=="Equities"||a.ticker==="SPY"||
    !equities.stocks.some(s=>s.ticker===a.ticker))).map(a => ({
    id:"index-"+a.ticker, ticker:a.ticker, name:a.name, group:a.group+" · indexed", indexed:true,
    source:a.source+" · start = 100", dates:a.dates, closes:a.trend,
  })),
];
