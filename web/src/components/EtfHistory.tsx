import { useEffect, useMemo, useState } from 'react';
import { symbols, validateDiversifiedDataset, type DiversifiedDataset, type Symbol as ETF } from '../lib/diversifiedStrategy';
import { csv, periods, series, windowRows, type Metric, type Period } from '../lib/marketMap';
import { exportCsv } from './MarketMap';

const labels: Record<ETF, string> = {
  SPY: 'US stocks', EFA: 'Developed markets ex-US & Canada', IEF: '7–10Y Treasuries', GLD: 'Gold', BIL: '1–3M T-bills',
};
const format = (value: number, mode: Metric) => mode === 'price' ? '$' + value.toFixed(2)
  : (value > 0 ? '+' : '') + (100 * value).toFixed(2) + '%';

// Render only when selected. Never fetch any provider, account or per-ticker API.
export function EtfHistory() {
  const [snapshot, setSnapshot] = useState<DiversifiedDataset | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(() => controller.abort(), 15000);
    fetch('/research/diversified-history.json', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error('Missing history');
        const data = validateDiversifiedDataset(await response.json());
        if (current) setSnapshot(data);
      }).catch(() => { if (current) setError(true); }).finally(() => clearTimeout(timer));
    return () => { current = false; controller.abort(); clearTimeout(timer); };
  }, [attempt]);
  if (error) return <div className="home-notice" role="alert">ETF history is unavailable or failed validation.{' '}
    <button onClick={() => { setError(false); setAttempt(value => value + 1); }}>Try again</button></div>;
  return snapshot ? <Chart data={snapshot}/> : <p role="status">Checking historical prices…</p>;
}

function Chart({ data }: { data: DiversifiedDataset }) {
  const [primary, select] = useState<ETF>('SPY');
  const [compare, setCompare] = useState<ETF | ''>('GLD');
  const [mode, setMode] = useState<Metric>('return');
  const [period, setPeriod] = useState<Period>('1Y');
  const [cursor, setCursor] = useState<number | null>(null);
  const rows = useMemo(() => windowRows(data.rows, period), [data, period]);
  const last = rows.length - 1;
  const point = cursor === null ? last : Math.min(cursor, last);
  const chart = useMemo(() => {
    const keys: ETF[] = compare ? [primary, compare] : [primary];
    const values = keys.map(key => series(rows, key, mode));
    const all = values.flat();
    const min = Math.min(...all), max = Math.max(...all);
    const pad = (max - min || .01) * .07;
    const lines = values.map(track => track.map((n, i) =>
      (1000 * i / last).toFixed(2) + ',' + (200 * (max + pad - n) / (max - min + 2 * pad)).toFixed(2)
    ).join(' '));
    return { keys, values, lines, low: min - pad, high: max + pad };
  }, [primary, compare, rows, last, mode]);
  const { keys, values, lines, low, high } = chart;
  const readout = keys.map((key, i) => key + ' ' + format(values[i][point], mode));
  const observed = [rows[point].date, ...readout].join(' · ');
  const axis = [0, .25, .5, .75, 1];
  function save() {
    const metric = mode === 'price' ? 'adjusted_close_usd' : mode + '_fraction';
    exportCsv('sigil-' + keys.join('-') + '-' + period + '.csv', csv([
      ['date', ...keys.map(key => key + '_' + metric)],
      ...rows.map((row, i) => [row.date, ...values.map(track => track[i])]),
    ]));
  }
  return <section className="home-panel market-history" aria-labelledby="etf-history">
    <div className="home-section-title">
      <h2 id="etf-history">Historical benchmarks</h2>
      <span>Yahoo Finance · Adjusted USD closes through {rows[last].date}</span>
    </div>
    <div className="market-benchmarks">
      {symbols.map(key => {
        const change = rows[last][key] / rows[0][key] - 1;
        return <button key={key} aria-pressed={primary === key} onClick={() => {
          if (compare === key) setCompare(primary);
          select(key);
        }}><strong>{key}</strong><span className={change >= 0 ? 'market-up' : 'market-down'}>{format(change, 'return')}</span>
          <small>{labels[key]}</small></button>;
      })}
    </div>
    <p className="home-caption">Select a benchmark above. Each tile shows the selected period’s return before costs.</p>
    <div className="market-history-controls">
      <div className="market-periods" role="group" aria-label="Historical period">
        {periods.map(range => <button key={range} aria-pressed={range === period}
          onClick={() => { setPeriod(range); setCursor(null); }}>{range}</button>)}
      </div>
      <label>Compare with<select value={compare} onChange={e => setCompare(e.target.value as ETF | '')}>
        <option value="">None</option>{symbols.filter(key => key !== primary).map(key => <option key={key}>{key}</option>)}
      </select></label>
      <label>Chart metric<select value={mode} onChange={e => setMode(e.target.value as Metric)}>
        <option value="return">Return %</option><option value="price">Adjusted close</option><option value="drawdown">Drawdown %</option>
      </select></label>
      <button onClick={save}>Export history</button>
    </div>
    <div className="market-ledger"><time>{rows[point].date}</time>
      {readout.map((text, i) => <strong key={keys[i]}>{text}</strong>)}</div>
    <div className="market-plot" role="slider" tabIndex={0}
      aria-label="Historical session" aria-valuemin={1} aria-valuemax={rows.length}
      aria-valuenow={point + 1} aria-valuetext={observed}
      onPointerMove={e => {
        const box = e.currentTarget.getBoundingClientRect();
        setCursor(Math.max(0, Math.min(last, Math.round(last * (e.clientX - box.left) / box.width))));
      }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setCursor(null); }}
      onKeyDown={e => {
        const next: Record<string, number> = { Home: 0, End: last, ArrowLeft: point - 1, ArrowRight: point + 1,
          ArrowDown: point - 1, ArrowUp: point + 1 };
        if (Object.prototype.hasOwnProperty.call(next, e.key)) {
          e.preventDefault();
          setCursor(Math.min(last, Math.max(0, next[e.key])));
        }
      }}>
      {axis.map(f => <div key={f} style={{top: f * 100 + '%'}}><span>{format(high - f * (high - low), mode)}</span></div>)}
      <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="etf-wash" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#5cdaba" stopOpacity=".22"/><stop offset="1" stopColor="#5cdaba" stopOpacity="0"/>
        </linearGradient></defs>
        <polygon points={'0,200 ' + lines[0] + ' 1000,200'} fill="url(#etf-wash)"/>
        {lines.map((line, i) => <polyline key={keys[i]} points={line} stroke={i ? '#c4acff' : '#74e6c6'}
          strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" fill="none"/>)}
      </svg>
      <i style={{ left: 100 * point / last + '%' }}/>
    </div>
    <div className="market-dates">{axis.map(f =>
      <time key={f}>{rows[Math.round(f * last)].date}</time>)}</div>
    <p className="home-caption">{rows.length.toLocaleString('en-US')} sessions · Retrieved {data.retrievedAt.slice(0,10)}.
      Returns start at the first visible close. Drawdown uses the highest visible close so far.
      These historical ETFs are independent of the stock ranking.</p>
  </section>;
}
