// Fixed Jan–Mar 2025 snapshot. The state keys identify disclosed producing
// footprints, never the customer, pipeline route or location of stored gas.
// Both years use consolidated GAAP income before allocation to outside owners.
export type Producer = {
  ticker: string;
  name: string;
  states: string[];
  basin: string;
  released: string;
  incomeMillion: number;
  priorIncomeMillion: number;
  gas: { kind: "sales" | "production"; mmcf: number } | { kind: "production"; mmcfDaily: number };
  before: number | null;
  after: number;
  detail: string;
  hedge: string;
  releaseUrl: string;
  filing: string;
  footprintUrl?: string;
};

export const producers: Producer[] = [
  {
    ticker:"EQT", name:"EQT", states:["PA","WV","OH"], basin:"Appalachian Basin",
    released:"2025-04-22", incomeMillion:315.418, priorIncomeMillion:103.063,
    gas:{kind:"sales",mmcf:536338},
    // Sales ($ thousands) in 10-Q revenue note / MMcf sold = $ per Mcf.
    // The $3.83 quoted in the price reconciliation is before the basis differential.
    before:2049950/536338, after:3.66,
    detail:"The 2024 annual filing identifies producing wells in Pennsylvania, West Virginia and Ohio. The Q1 company results also include midstream operations.",
    hedge:"Before settlements, $2,049.95 million in gas sales divided by sales volume gives about $3.82 per Mcf. Basis swaps and other gas derivatives reduced the realized price by about 16¢ per Mcf.",
    releaseUrl:"https://ir.eqt.com/investor-relations/news/news-release-details/2025/EQT-Reports-First-Quarter-2025-Results/default.aspx",
    filing:"https://www.sec.gov/Archives/edgar/data/33213/000003321325000023/eqt-20250331.htm",
    footprintUrl:"https://www.sec.gov/Archives/edgar/data/33213/000003321325000011/eqt-20241231.htm",
  },
  {
    ticker:"CRK", name:"Comstock Resources", states:["LA","TX"], basin:"Haynesville and Bossier",
    released:"2025-04-30", incomeMillion:-115.393, priorIncomeMillion:-14.474,
    gas:{kind:"production",mmcf:115029}, before:3.58, after:3.52,
    detail:"Comstock operates in northern Louisiana and East Texas. Its realized gas price rose from $2.40 per Mcf a year earlier, yet the company reported a larger loss.",
    hedge:"Gas hedges cost about $8 million in cash settlements. Separately, the company recorded a $322.4 million pretax unrealized loss on hedges as forward gas prices rose.",
    releaseUrl:"https://investors.comstockresources.com/news-releases/news-release-details/comstock-resources-inc-reports-first-quarter-2025-financial-and",
    filing:"https://www.sec.gov/Archives/edgar/data/23194/000095017025061651/crk-20250331.htm",
  },
  {
    ticker:"SM", name:"SM Energy", states:["UT","TX"], basin:"Uinta, Midland and Maverick basins",
    released:"2025-05-01", incomeMillion:182.269, priorIncomeMillion:131.199,
    gas:{kind:"production",mmcf:36376}, before:3.30, after:3.50,
    detail:"The Uinta Basin in Utah contributed 2.75 billion cubic feet. The balance came from Texas. Oil made up 53% of total production on an energy-equivalent basis.",
    hedge:"Settlements lifted the average gas price by 20¢ per Mcf. The company acquired its Utah assets in late 2024, changing the production mix from a year earlier.",
    releaseUrl:"https://www.sec.gov/Archives/edgar/data/893538/000089353825000039/exhibit99105012025er.htm",
    filing:"https://www.sec.gov/Archives/edgar/data/893538/000089353825000040/sm-20250331.htm",
  },
  {
    ticker:"CRC", name:"California Resources", states:["CA"], basin:"San Joaquin and other California basins",
    released:"2025-05-06", incomeMillion:115, priorIncomeMillion:-10,
    gas:{kind:"production",mmcfDaily:117}, before:null, after:4.12,
    detail:"The San Joaquin Basin supplied 101 of 117 million cubic feet per day. Oil operations also contributed to company results.",
    hedge:"The release gives a price including settlements. The filing separately reports swaps on gas the company bought. Those costs cannot tell us the hedge effect on gas sold.",
    releaseUrl:"https://www.sec.gov/Archives/edgar/data/1609253/000160925325000034/a2025q1erex991.htm",
    filing:"https://www.sec.gov/Archives/edgar/data/1609253/000160925325000055/crc-20250331.htm",
  },
];

export function producerMatches(state:string) {
  return producers.filter(p=>p.states.includes(state));
}

export function quarterBcf(p:Producer) {
  // Q1 2025 had 90 days. CRC discloses a rounded daily average.
  return ("mmcfDaily" in p.gas ? 90*p.gas.mmcfDaily : p.gas.mmcf)/1000;
}

// Displayed price spread only. Rounding each price separately will not
// reproduce cash settlements. Never infer the spread from net earnings.
export function settlementCents(p:Producer) {
  return p.before===null ? null : Math.round(p.after*100) - Math.round(p.before*100);
}
