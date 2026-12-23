import results from "../data/ibmOpening.json" with { type: "json" };

export const methods = {
  daily: "Every session", green: "Green only", green_capped: "Green + 2× cap",
} as const;
export const measures = {
  mean_net_bp: "Mean per day",
  mean_per_deployed_unit_bp: "Per unit used",
  worst_day_bp: "Worst day",
  drawdown_bp: "Max drawdown",
} as const;
export type ArchiveMetric = keyof typeof measures;
export type ArchiveCost = 10 | 25;
export const arms = Object.keys(methods) as (keyof typeof methods)[];
export const metrics = Object.keys(measures) as ArchiveMetric[];

// The same 20 sessions and the same scale appear under both timestamp
// interpretations. Keep the axis fixed even when costs change.
export function openingComparison(cost: ArchiveCost, metric: ArchiveMetric) {
  const cases = (["start", "end"] as const).map(mapping => {
    const matches = results.filter(r => r.cost_bp === cost && r.mapping === mapping);
    if (matches.length !== 1 || matches[0].eligible_sessions !== 20 || matches[0].missing.length)
      throw Error("Incomplete IBM archive");
    const row = matches[0];
    const greenGap = (Math.round(row.green.mean_net_bp * 100) - Math.round(row.daily.mean_net_bp * 100)) / 100;
    return { ...row, greenGap };
  });
  const values = results.flatMap(row => arms.map(arm => row[arm][metric]));
  const low = Math.min(...values, 0);
  const high = Math.max(...values, 0);
  const step = Math.max(5, 10 ** Math.floor(Math.log10(Math.max(1, high - low)) - 0.5));
  const min = Math.floor(low / step) * step, max = Math.ceil(high / step) * step;
  const position = (n: number) => 100 * (n - min) / (max - min || 1);
  return { cases, min, max, position };
}
