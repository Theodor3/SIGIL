import { useState } from 'react';
import { compareScenarios, explainChange, type Units } from './comparison';
import { names, type Report } from './report';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const signed = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', signDisplay: 'exceptZero' });
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const movement = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
function formatted(n: number | null, units: Units, gap = false) {
  if (n === null) return '—';
  return units === 'dollars' ? signed.format(n) : movement.format(n) + (gap ? ' pp' : '%');
}

type Props = {
  report: Report; cell: number; leg: string;
  selectCell: (cell: number) => void; selectLeg: (leg: string) => void;
};

export default function StrategyComparison({ report: r, cell, leg, selectCell, selectLeg }: Props) {
  const [reference, pin] = useState(r.flatIndex);
  const [units, setUnits] = useState<Units>('dollars');
  const { rows, limit } = compareScenarios(r, cell, reference, units);
  const steps = explainChange(r, cell, leg);
  const flat = r.cells[r.flatIndex];
  const current = r.cells[cell];
  const saved = r.cells[reference];
  const col = cell % r.spots.length;
  const row = Math.floor(cell / r.spots.length);
  const returnView = units === 'return';
  return <section className="osc" aria-labelledby="osc-heading">
    <h3 id="osc-heading">Same exit, different positions</h3>
    <p>Choose the stock price and implied volatility (IV) at exit. Each position starts at its own entry cost.
      The reference starts with both inputs unchanged after the same holding period.</p>
    <div className="osc-inputs">
      <label>Exit stock price
        <select value={col} onChange={e => selectCell(row * r.spots.length + Number(e.target.value))}>
          {r.spots.map((s, i) => <option key={i} value={i}>
            ${number.format(s)} ({movement.format((s / flat.spot - 1) * 100)}%)
          </option>)}
        </select>
      </label>
      <label>Exit IV
        <select value={row} onChange={e => selectCell(Number(e.target.value) * r.spots.length + col)}>
          {r.vols.map((v, i) => <option key={i} value={i}>
            {number.format(v)}% ({movement.format(v - flat.vol)} pts)
          </option>)}
        </select>
      </label>
      <label>Measure
        <select value={units} onChange={e => setUnits(e.target.value === 'return' ? 'return' : 'dollars')}>
          <option value="dollars">Gross change ($)</option>
          <option value="return">Return on cost (%)</option>
        </select>
      </label>
    </div>
    <div className="osc-reference">
      <span>Reference <strong>${number.format(saved.spot)} · {number.format(saved.vol)}% IV</strong></span>
      <button type="button" onClick={() => pin(cell)} disabled={cell === reference}>Pin current exit</button>
      <button type="button" onClick={() => pin(r.flatIndex)} disabled={reference === r.flatIndex}>Reset reference</button>
    </div>
    <div className="osc-key" aria-hidden="true">
      <span>Position / cost</span><span>Loss <i/> Gain</span><span>Selected</span><span>Reference</span><span>Difference</span>
    </div>
    <div role="group" aria-label="Compare positions and select one to inspect">
      {rows.map(({key, selected, debit, reference: original, gap}) => {
        const value = selected ?? 0;
        return <button type="button" className="osc-row" key={key}
          aria-pressed={leg === key} onClick={() => selectLeg(key)}>
          <span>{names[key]}<small>Entry {usd.format(debit)}</small></span>
          <span className="osc-track" aria-hidden="true">
            <i style={{ left: 50 + Math.min(0, value) / limit * 50 + '%', width: Math.abs(value) / limit * 50 + '%',
              backgroundColor: value < 0 ? '#f59e8d' : '#91dfba' }}/>
            {original !== null && <em style={{ left: 50 + original / limit * 50 + '%' }}/>}
          </span>
          <span><small>Selected</small>{formatted(selected, units)}</span>
          <span><small>Reference</small>{formatted(original, units)}</span>
          <span><small>Difference</small>{formatted(gap, units, true)}</span>
        </button>;
      })}
    </div>
    <p className="osc-note">Bars show the selected result. Gold ticks mark the reference. Select a position to see its breakdown.
      {returnView && ' Return divides gross change by entry cost. Differences use percentage points (pp). A dash means no positive cost.'}</p>
    <div className="osc-steps" aria-live="polite" aria-atomic="true">
      <h4>What changed for the {names[leg].toLowerCase()}?</h4>
      <ol>
        <li>Time passes<b>{signed.format(steps.elapsed)}</b></li>
        <li>Stock moves to ${number.format(current.spot)}<b>{signed.format(steps.stock)}</b></li>
        <li>IV moves to {number.format(current.vol)}%<b>{signed.format(steps.volatility)}</b></li>
        <li>Gross change<b>{signed.format(steps.total)}</b></li>
      </ol>
      <p>From entry, change one input at a time in this order. The split depends on the order. Rounding can affect the sum.</p>
    </div>
  </section>;
}
