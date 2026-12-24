import { useMemo, useState } from 'react';
import panel from '../data/factorPanel.json';
import { useStudyFocus } from '../hooks/useStudyFocus';
import type { DiversifiedResult } from '../lib/diversifiedStrategy';
import { coreBasket, factorBlend, minGroup, type BlendReport } from '../lib/factorBlend';
import { minMonths, type Mode } from '../lib/factorComparison';

const recipes = [
  { name: 'Momentum + value + profitability', ids: coreBasket },
  { name: 'Customers + suppliers', ids: ['CustomerMomentum', 'iomom_supp'] },
  { name: 'Beta + momentum', ids: ['Beta', 'Mom12m'] },
];
const modes: Record<Mode, string> = {
  gap: 'Trend minus fixed', trend: 'Trend return', fixed: 'Fixed mix return',
};
const factorNames = new Map(panel.factors.map(f => [f.id, f.name]));
const number = (value: number | null, unit = '') =>
  value === null ? '—' : (value > 0 ? '+' : '') + value.toFixed(3) + unit;

function exportBlend(report: BlendReport, ids: string[], mode: Mode, fee: number) {
  const body = {
    version: 'factor-blend-v1', model: panel.model, factorRelease: panel.release,
    mode, etfCostBpsPerSide: fee, etfOutcomeLagMonths: 2, split: '2023-01',
    rule: 'Positive equal-weight basket, no crossing split. Retrospective only. Original release times unknown.',
    factors: ids.map(id => ({ id, weight: 1 / ids.length })),
    units: { parts: '% in factor order', basket: '%', target: mode === 'gap' ? 'pp' : '%',
      outcome: mode === 'gap' ? 'pp' : '%', contrast: 'pp' },
    ...report,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sigil-factor-blend-' + mode + '-' + fee + 'bp.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Bar({ value }: { value: number | null }) {
  return <div className="fb-score" role="cell">
    <div className="fb-track" aria-hidden="true">
      {value !== null && <span style={{
        width: Math.abs(value) * 50 + '%',
        left: 50 + Math.min(value, 0) * 50 + '%',
        background: value < 0 ? '#f5bf7c' : '#72e6c1',
      }} />}
    </div>
    <span>{number(value)}</span>
  </div>;
}

function Results({ report, mode }: { report: BlendReport; mode: Mode }) {
  const { early, later, observations, eligible } = report;
  const periods = [
    { name: 'Through 2022', data: early }, { name: '2023–25', data: later },
  ];
  const unit = mode === 'gap' ? ' pp' : '%';
  const subject = mode === 'gap' ? 'the trend advantage' : 'the ' + modes[mode].toLowerCase();
  const difference = later.contrast;
  const values = [
    ['All eligible', 'baseline'], ['After positive', 'up'], ['After zero or less', 'rest'],
  ] as const;
  return <>
    <p className="fb-result" role="status">
      {difference === null
        ? 'Too few outcomes to compare the 2023–25 signal with its baseline.'
        : <>In 2023–25, {subject} averaged <strong>{number(later.up.value, unit)}</strong> two months after a positive basket.
          {' '}That was {Math.abs(difference) < 0.0005 ? 'about the same as'
            : <strong>{Math.abs(difference).toFixed(3)} pp {difference < 0 ? 'below' : 'above'}</strong>} the average across all eligible months.
          {difference < 0 && early.contrast !== null && early.contrast < 0 && ' The signal lagged in both periods.'}</>}
    </p>
    <div className="fb-grid">
      <div>
        <h3>Did they move together?</h3>
        <p>Same-month correlation with {subject}. Bars run from −1 to +1, with zero in the middle.</p>
        <div className="fb-lines" role="table" aria-label="Same-month correlation">
          <div role="row" className="fb-line fb-head"><span role="columnheader">Factor</span>
            {periods.map(({ name, data }) => <span role="columnheader" key={name}>{name}<small>{data.n} months</small></span>)}
          </div>
          {early.scores.map(({ id }, index) => <div role="row" className={index ? 'fb-line' : 'fb-line fb-total'} key={id}>
            <span role="rowheader">{id}</span>
            {periods.map(({ name, data }) => <Bar key={name} value={data.scores[index].r} />)}
          </div>)}
        </div>
        <p>{observations.length} shared months · {eligible - observations.length} excluded. A dash means fewer than {minMonths} observations or no variation.</p>
      </div>
      <div>
        <h3>Did a positive basket lead?</h3>
        <p>Average monthly {subject} after skipping a month. For example, January’s signal is checked against March alone.</p>
        <div className="fb-lines" role="table" aria-label="ETF outcome two months later">
          <div role="row" className="fb-line fb-head"><span role="columnheader">Signal</span>
            {periods.map(({ name }) => <span role="columnheader" key={name}>{name}</span>)}
          </div>
          {values.map(([label, key]) => <div role="row" className="fb-line" key={key}>
            <span role="rowheader">{label}</span>
            {periods.map(({ name, data }) => <span role="cell" key={name}>
              {number(data[key].value, unit)}<small>{data[key].n} months</small>
            </span>)}
          </div>)}
          <div role="row" className="fb-line fb-total"><span role="rowheader">Positive vs. all</span>
            {periods.map(({ name, data }) => <span role="cell" key={name}>{number(data.contrast, ' pp')}</span>)}
          </div>
        </div>
        <p>pp = percentage points. A comparison needs {minMonths} outcomes, with at least {minGroup} in each signal group.</p>
      </div>
    </div>
  </>;
}

export default function FactorBlend({ result, cost, mode, setMode }: {
  result: DiversifiedResult; cost: number; mode: Mode; setMode: (mode: Mode) => void;
}) {
  useStudyFocus('factor-blend');
  const [ids, select] = useState(coreBasket);
  const report = useMemo(() => {
    try { return factorBlend(panel, result.version, result.equity, mode, ids); }
    catch { return null; }
  }, [result, mode, ids]);
  const dates = report?.observations.map(row => row.date.slice(0, 7));
  return <section className="fl fb" id="factor-blend" tabIndex={-1} aria-label="Combined factor comparison">
    <div className="fl-title">
      <div><p className="strategy-kicker">RESEARCH SIGNAL / EQUAL WEIGHTS</p>
        <h2>Combined factor comparison</h2></div>
      <button type="button" className="fl-save" disabled={!report?.observations.length}
        onClick={() => report && exportBlend(report, ids, mode, cost)}>Export monthly evidence</button>
    </div>
    <p className="fl-intro">Choose two to four published long-short portfolios. Sigil averages their monthly returns, then checks whether a positive month came before a stronger ETF result.</p>
    <div className="fl-presets" role="group" aria-label="Factor baskets">
      {recipes.map(item => <button type="button" key={item.name}
        aria-pressed={item.ids.join() === ids.join()} onClick={() => select(item.ids)}>{item.name}</button>)}
    </div>
    <div className="fb-picks">
      {ids.map((id, i) => <div key={i}>
        <label>
          <span>Factor {i + 1} · {ids.length === 3 ? '⅓' : 100 / ids.length + '%'}</span>
          <select value={id} aria-label={'Factor ' + (i + 1)}
            onChange={e => select(ids.map((f, j) => i === j ? e.target.value : f))}>
            {panel.factors.map(f => <option key={f.id} value={f.id} disabled={id !== f.id && ids.includes(f.id)}>
              {f.id} · {f.name}
            </option>)}
          </select>
        </label>
        {ids.length > 2 && <button type="button" aria-label={'Remove ' + id}
          onClick={() => select(ids.filter(f => f !== id))}>×</button>}
        <small>{factorNames.get(id)}</small>
      </div>)}
      {ids.length < 4 && <label className="fb-add">Add a factor
        <select value="" onChange={e => select([...ids, e.target.value])}>
          <option value="" disabled>+ Choose another</option>
          {panel.factors.filter(f => !ids.includes(f.id)).map(f => <option key={f.id} value={f.id}>{f.id} · {f.name}</option>)}
        </select>
      </label>}
    </div>
    <div className="fl-modes" role="group" aria-label="ETF outcome for both comparisons">
      {(Object.keys(modes) as Mode[]).map(key => <button key={key} type="button"
        aria-pressed={mode === key} onClick={() => setMode(key)}>{modes[key]}</button>)}
      <span>{cost} bps per side · {dates?.length ? dates[0] + ' to ' + dates[dates.length - 1] : 'No shared months'}</span>
    </div>
    <p className="fl-intro">{mode === 'gap'
      ? 'The trend advantage is the return from timing the four ETFs minus the return from holding equal weights. Below zero means timing lost ground.'
      : mode === 'trend' ? 'Trend moves an ETF’s share into Treasury bills when its price is at or below its 200-session average.'
      : 'Fixed mix resets SPY, EFA, IEF and GLD to 25% each month.'}</p>
    {report ? <Results report={report} mode={mode} /> : <p role="alert">This basket could not be matched to the ETF history.</p>}
    <p className="fl-note">Historical only. The later period is already visible, so it cannot serve as a fresh out-of-sample test.
      Trying many baskets can produce chance winners. Original release times are unknown. The basket never changes the trading model.</p>
    <details><summary>Sources, weights and missing months</summary>
      <p>Open Source Asset Pricing, release {panel.release}, and the five-ETF history above. Each factor gets the same weight every month, without fitting, sign changes or volatility scaling. The ETF cost setting applies to the trading rules only.</p>
      <p>All bars use the same complete month-end dates. A missing input drops the signal month. The later result requires the exact ETF month two months ahead within the same period. The baseline includes all such pairs. Dates without later results still count for same-month correlation.</p>
    </details>
  </section>;
}
