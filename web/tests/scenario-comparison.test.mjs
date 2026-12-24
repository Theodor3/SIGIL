import assert from 'node:assert/strict';
import test from 'node:test';
import example from '../src/components/OptionScenarios/quantlib-example.json' with { type: 'json' };
import { parseReport } from '../src/components/OptionScenarios/report.ts';
import { compareScenarios, explainChange, startingCell } from '../src/components/OptionScenarios/comparison.ts';

const report = parseReport(example);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b);

test('the default demonstration contrasts a higher stock and lower IV with an unchanged stock and IV', () => {
  assert.equal(report.flatIndex, 8);
  assert.equal(startingCell(report), 3);
  const { rows } = compareScenarios(report, startingCell(report), report.flatIndex, 'dollars');
  const call = rows.find(r => r.key === 'call');
  assert.equal(call.selected.toFixed(2), '-172.77');
  assert.equal(call.reference.toFixed(2), '-10.09');
  near(call.gap, call.selected - call.reference);
  assert.equal(rows.find(r => r.key === 'call_spread').selected.toFixed(2), '31.94');
});

test('time, stock and IV steps reconcile to every report value in the stated order', () => {
  for (const [index, cell] of report.cells.entries()) {
    for (const [key, position] of Object.entries(cell.positions)) {
      const step = explainChange(report, index, key);
      near(step.elapsed + step.stock + step.volatility, position.pnl);
      near(step.total, position.mark - report.base[key].mark);
      if (cell.vol === 50) near(step.volatility, 0);
      if (cell.spot === 100) near(step.stock, 0);
      near(step.elapsed, report.cells[report.flatIndex].positions[key].pnl);
    }
  }
});

test('pinning any exit preserves the scale and percent differences use each position’s own cost', () => {
  const initial = compareScenarios(report, 0, 17, 'return');
  for (const [index, cell] of report.cells.entries()) {
    const other = (index + 1) % report.cells.length;
    const { rows, limit } = compareScenarios(report, index, other, 'return');
    near(limit, initial.limit);
    for (const row of rows) {
      const entry = report.base[row.key].mark;
      near(row.selected, cell.positions[row.key].pnl / entry * 100);
      near(row.reference, report.cells[other].positions[row.key].pnl / entry * 100);
      near(row.gap, row.selected - row.reference);
      assert.ok(Math.abs(row.selected) <= limit);
    }
  }
});

test('one-sided grids use the actual unchanged cell instead of a middle index', () => {
  const oneSided = structuredClone(example);
  oneSided.inputs.vol_shocks_pp = [0, 25];
  oneSided.inputs.spot_shocks_pct = [0, 2, 5, 10];
  oneSided.scenarios = oneSided.scenarios.filter(s => s.spot_shock_pct >= 0 && s.vol_shock_pp >= 0);
  const subset = parseReport(oneSided);
  assert.equal(subset.flatIndex, 0);
  assert.equal(startingCell(subset), 0);
  near(explainChange(subset, 7, 'put').stock, explainChange(report, 17, 'put').stock);
});

test('legacy cash without a debit has dollar P&L but no return on cost', () => {
  const keys = ['call', 'call_spread', 'straddle', 'one_share', 'cash'];
  const amounts = Object.fromEntries(keys.map(k => [k, 0]));
  const legacy = parseReport({
    scope: 'synthetic, gross USD, unequal capital', quantlib: '1.44', model: 'fixture', entry: 'fixture',
    entry_debit_usd: amounts, scenarios: report.cells.map(c => ({
      spot: c.spot, iv: c.vol / 100, gross_pnl_usd: amounts,
    })),
  });
  assert.equal(legacy.flatIndex, 8);
  const cash = units => compareScenarios(legacy, 1, 8, units).rows.find(r => r.key === 'cash');
  assert.equal(cash('return').selected, null);
  assert.equal(cash('return').gap, null);
  assert.equal(cash('dollars').selected, 0);
});
