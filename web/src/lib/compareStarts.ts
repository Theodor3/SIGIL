// Signed spread and paired changes use the exact same investment dates and benchmark.
// A tie isn't a win. Keep full precision until rendering.
export type StartRow = { offset: number; full: number; reduced: number; benchmark: number };
const outcome = (value: number, benchmark: number) =>
  value > benchmark ? 'win' : value === benchmark ? 'tie' : 'loss';

export function compareStarts(rows: readonly StartRow[]) {
  if (!Array.isArray(rows) || rows.length !== 20) throw Error("Expected 20 schedules");
  const ordered: StartRow[] = [...rows].sort((a,b)=>a.offset-b.offset);
  const transitions = ordered.map((row, offset) => {
    if (!row || row.offset !== offset || ![row.full,row.reduced,row.benchmark].every(
      n => Number.isFinite(n) && n >= -1 && Number.isFinite(n * 100)
    )) throw Error("Invalid schedule or return at offset " + offset);
    const fullState = outcome(row.full, row.benchmark);
    const reducedState = outcome(row.reduced, row.benchmark);
    return { ...row, fullSpread: row.full-row.benchmark, reducedSpread: row.reduced-row.benchmark,
      fullState, reducedState, pairedChange: row.reduced-row.full };
  });
  const changes = transitions.map(row=>row.pairedChange).sort((a,b)=>a-b);
  const extreme = (value: number) => ({change:value, offsets:transitions.filter(t=>t.pairedChange===value).map(t=>t.offset)});
  return {
    transitions,
    fullWins: transitions.filter(t=>t.fullState==='win').length,
    reducedWins: transitions.filter(t=>t.reducedState==='win').length,
    lostWins: transitions.filter(t=>t.fullState==='win' && t.reducedState!=='win').length,
    gainedWins: transitions.filter(t=>t.fullState!=='win' && t.reducedState==='win').length,
    lowerStrategyReturns: transitions.filter(t=>t.pairedChange<0).length,
    medianPairedChange: (changes[9]+changes[10])/2,
    worstPairedChange: extreme(changes[0]), bestPairedChange: extreme(changes[19]),
  };
}

// The running peak may move after the deepest drawdown. Freeze its index separately.
export function drawdownEpisode(values: readonly number[]) {
  if(!values.length) throw Error("Empty path");
  let peak = 0, trough = 0, high = 0, drawdown = 0;
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i]) || values[i] <= 0) throw Error("Invalid equity level");
    if (values[i] > values[high]) high = i;
    const loss = (values[i] - values[high]) / values[high];
    if (loss < drawdown) {
      peak = high;
      trough = i;
      drawdown = loss;
    }
  }
  let recovery: number | null = null;
  if (drawdown < 0) {
    for (let i=trough+1; i<values.length; i++) {
      if (values[i]>=values[peak]) { recovery=i; break; }
    }
  }
  return {peak,trough,recovery,drawdown};
}
