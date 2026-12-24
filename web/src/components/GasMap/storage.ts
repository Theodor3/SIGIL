// EIA Weekly Working Gas in Underground Storage, January 2025 row of each
// linked historical series (current vintage). Bcf, Lower 48 only. The stocks
// are independently rounded. Never force region sums to match the national total.
export const storageRegions = ["East", "Midwest", "Mountain", "Pacific", "South Central"] as const;
export type StorageRegion = (typeof storageRegions)[number];

const history = (id: number) => "https://www.eia.gov/dnav/ng/hist/nw2_epg0_swo_r" + id + "_bcfw.htm";
export const regionSources: Record<StorageRegion,string> = {
  East: history(31), Midwest: history(32), Mountain: history(34),
  Pacific: history(35), "South Central": history(33),
};
export const storageNotes = "https://ir.eia.gov/ngs/notes.html";

type Levels = {national:number} & Record<StorageRegion,number>;
const levels: Record<string,Levels> = {
  "2025-01-10": {national:3115, East:669, Midwest:808, Mountain:240, Pacific:283, "South Central":1114},
  "2025-01-17": {national:2892, East:613, Midwest:744, Mountain:229, Pacific:269, "South Central":1037},
  "2025-01-24": {national:2571, East:552, Midwest:661, Mountain:212, Pacific:246, "South Central":901},
  "2025-01-31": {national:2397, East:507, Midwest:605, Mountain:200, Pacific:230, "South Central":854},
};

const liquidity = "https://www.linkedin.com/pulse/daily-energy-market-update-1-22-2025-liquidity-energy-llc-xcv5e";
const poll = "https://www.mnimarkets.com/articles/us-natural-gas-stockpiles-likely-down-168-billion-cubic-feet-last-week-1738781181022";

// Dated reference estimates for this replay, not a continuous survey panel.
// Printed publication dates cannot prove original arrival times. Five-year
// comparisons are descriptive and never fill in for a missing expectation.
const releases = [
  {
    week:"2025-01-17", release:"2025-01-23",
    releaseSource:"https://mansfield.energy/wp-content/uploads/2025/01/January-24-2025.pdf#page=2",
    expectationDate:"2025-01-22", expectationSource:liquidity,
    expectationLabel:"Liquidity Energy · midpoint of 240–244 Bcf draw range",
    estimate:(-244-240)/2, normalChange:-167, normalSource:liquidity,
  },
  {
    week:"2025-01-24", release:"2025-01-30",
    releaseSource:"https://www.aga.org/research-policy/resource-library/natural-gas-market-indicators-january-30-2025/",
    expectationDate:"2025-01-28",
    expectationSource:"https://www.rigzone.com/news/why_has_the_usa_natural_gas_price_dropped_lately-28-jan-2025-179455-article/",
    expectationLabel:"Consensus cited by B. Riley Wealth via Rigzone",
    estimate:-317, normalChange:-189,
    normalSource:"https://www.nrg.com/assets/daily-market-update/01-31-25/update.pdf#page=1",
  },
  {
    week:"2025-01-31", release:"2025-02-06",
    releaseSource:"https://mansfield.energy/wp-content/uploads/2025/02/Februrary-7-2025.pdf#page=2",
    expectationDate:"2025-02-05", expectationSource:poll,
    expectationLabel:"Reuters poll mean · 14 analysts via MNI",
    estimate:-168, normalChange:-174, normalSource:poll,
  },
];

function isoDay(value:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0,10)===value;
}

// Negative change means a draw. A negative surprise is a larger draw or
// smaller build than anticipated. Reject missing or ambiguous same-day estimates.
export function storageComparison(actual:number, estimate:number|null, dated:string|null, week:string, release:string) {
  if (!Number.isFinite(actual) || estimate===null || !Number.isFinite(estimate) ||
      !dated || ![week,dated,release].every(isoDay) || dated<week || dated>=release) {
    return {expected:null, surprise:null};
  }
  return {expected:estimate, surprise:actual-estimate};
}

function workingGas(stock:number, prior:number) {
  if (![stock, prior].every(v=>Number.isInteger(v) && v>=0)) throw new Error("Invalid working gas level");
  // Implied flows exclude reportable reclassifications. The history used
  // here contains stocks only, so no synthetic implied flow is supplied.
  return {stock, change:stock-prior, flow:null as number|null};
}
export const storageWeeks = releases.map(({estimate,...report})=>{
  const {week, release, expectationDate} = report;
  const priorWeek = new Date(Date.parse(week)-7*86400000).toISOString().slice(0,10);
  const current = levels[week], previous = levels[priorWeek];
  const national = workingGas(current.national,previous.national);
  const regions = Object.fromEntries(storageRegions.map(key=>
    [key, workingGas(current[key],previous[key])]
  )) as Record<StorageRegion,ReturnType<typeof workingGas>>;
  return {...report, source:history(48), national, regions,
    ...storageComparison(national.change,estimate,expectationDate,week,release)};
});
export type StorageWeek = (typeof storageWeeks)[number];
