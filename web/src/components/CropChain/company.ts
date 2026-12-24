// 10-K filing dates from the EDGAR accession pages. The study covers May 2024.
// Sources have deliberately different denominators. Never rank issuers by these percentages.
export const companies = [
  {
    ticker: "CALM", name: "Cal-Maine", yearEnd: "2023-06-03", filed: "2023-07-25",
    url: "https://www.sec.gov/Archives/edgar/data/16160/000156276223000287/calm-20230603_10K.htm",
    section: "Item 7A · Feed cost per dozen",
  },
  {
    ticker: "PPC", name: "Pilgrim’s Pride", yearEnd: "2023-12-31", filed: "2024-02-27",
    url: "https://www.sec.gov/Archives/edgar/data/802481/000080248124000015/ppc-20231231.htm",
    section: "Items 1 and 7A · Grains and commodity prices",
  },
  {
    ticker: "TSN", name: "Tyson Foods", yearEnd: "2023-09-30", filed: "2023-11-13",
    url: "https://www.sec.gov/Archives/edgar/data/100493/000010049323000105/tsn-20230930.htm",
    section: "Items 1 and 7A · Domestic chicken and commodity risk",
  },
] as const;

// Cal-Maine, FY2023 10-K, Item 7A sensitivity grid. Inputs are changes in USD,
// rows are soybean meal, columns are corn, cells are mills per dozen eggs.
// Keep the 49 discrete scenarios. Do not extrapolate to a fund return.
export const cornPerBushel = [-0.84, -0.56, -0.28, 0, 0.28, 0.56, 0.84];
export const mealPerTon = [-76.5, -51, -25.5, 0, 25.5, 51, 76.5];
const mills = [
  [616, 626, 636, 646, 656, 666, 676],
  [626, 636, 646, 656, 666, 676, 686],
  [636, 646, 656, 666, 676, 686, 696],
  [646, 656, 666, 676, 686, 696, 706],
  [656, 666, 676, 686, 696, 706, 716],
  [666, 676, 686, 696, 706, 716, 726],
  [676, 686, 696, 706, 716, 726, 736],
];

export function eggFeedCost(corn: number, meal: number) {
  const col = cornPerBushel.indexOf(corn);
  const row = mealPerTon.indexOf(meal);
  if (col < 0 || row < 0) throw new RangeError("Choose a disclosed feed price scenario.");
  const cost = mills[row][col];
  const base = mills[mealPerTon.indexOf(0)][cornPerBushel.indexOf(0)];
  return { base: base / 1000, dollars: cost / 1000, changeCents: (cost - base) / 10 };
}
