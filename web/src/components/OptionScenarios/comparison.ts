import type { Report } from './report';

export type Units = 'dollars' | 'return';

/** Start with the nearest positive move and lower IV, when both exist. */
export function startingCell(report: Report) {
  const { spots, flatIndex } = report;
  const col = flatIndex % spots.length;
  const row = Math.floor(flatIndex / spots.length);
  return row > 0 && col + 1 < spots.length ? flatIndex - spots.length + 1 : flatIndex;
}

function measure(change: number, debit: number, units: Units) {
  if (units === 'return' && debit <= 0) return null;
  const value = units === 'return' ? change / debit * 100 : change;
  return Number.isFinite(value) ? value : null;
}

/** Both scenarios use the same entry debit and exit date. */
export function compareScenarios(report: Report, cell: number, reference: number, units: Units) {
  const rows = Object.entries(report.base).map(([key, entry]) => {
    const now = report.cells[cell].positions[key].pnl;
    const then = report.cells[reference].positions[key].pnl;
    return {
      key, debit: entry.mark,
      selected: measure(now, entry.mark, units),
      reference: measure(then, entry.mark, units),
      gap: measure(now - then, entry.mark, units),
    };
  });
  // Keep the same scale as the user moves between cells.
  const limit = Math.max(0.01, ...report.cells.flatMap(point =>
    rows.map(row => Math.abs(measure(point.positions[row.key].pnl, row.debit, units) ?? 0))));
  return { rows, limit };
}

/** Exact repricing, in the stated order. Each step is a stored grid cell. */
export function explainChange(report: Report, cell: number, key: string) {
  const { spots, cells, flatIndex } = report;
  const stockOnlyIndex = flatIndex - flatIndex % spots.length + cell % spots.length;
  const elapsed = cells[flatIndex].positions[key].pnl;
  const withMove = cells[stockOnlyIndex].positions[key].pnl;
  const total = cells[cell].positions[key].pnl;
  return { elapsed, stock: withMove - elapsed, volatility: total - withMove, total };
}
