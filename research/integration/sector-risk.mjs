// Node 26. Run with the Dec 22 console work directory as first argument.
// No providers or application startup. See sector-risk-protocol.md.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { verifyReceipt, readSeries, rosterFrom } from './build-tape.mjs';

const asOf = '2026-12-21';
const sha = data => createHash('sha256').update(data).digest('hex');
const mean = values => values.reduce((s, v) => s + v, 0) / values.length;
export const arms = ['Momentum', 'Sector only', 'Risk only', 'Combined', 'All 36', 'SPY'];

export function joinSeries(long, recent) {
  for (const bars of [long, recent]) {
    assert.ok(bars.length && bars.every(({ date, adj, close }, i) => Number.isFinite(adj) && adj > 0
      && Number.isFinite(close) && close > 0 && (!i || date > bars[i - 1].date)), 'Bad price or date');
  }
  const a = long.filter(x => x.date >= recent[0].date);
  const b = recent.filter(x => x.date <= long.at(-1).date);
  assert.ok(a.length >= 20 && a.length < recent.length && a.length === b.length, 'Overlap');
  const scale = a.at(-1).adj / b.at(-1).adj;
  a.forEach((v, i) => {
    assert.equal(v.date, b[i].date);
    assert.ok(Math.abs(v.adj / b[i].adj / scale - 1) < 1e-5, 'Adjustment break');
  });
  return [...long.slice(0, -a.length).map(x => ({ ...x, adj: x.adj / scale })), ...recent];
}

export function loadArchive(work) {
  const roster = JSON.parse(readFileSync(new URL('../overnight/grouping.json', import.meta.url))).top_ideas;
  const members = rosterFrom(roster);
  const groups = new Set(members.map(r => r.sector)).size;
  assert.equal(groups, 6);
  assert.equal(members.length, 36);
  const pins = [members];
  function load(slot, ticker) {
    const file = join(work, slot, 'raw', ticker);
    const { payload, source } = verifyReceipt(ticker, readFileSync(file + '.json'),
      JSON.parse(readFileSync(file + '.receipt')));
    assert.equal(source.receivedUtc.slice(0,10), '2026-12-22');
    pins.push([slot, ticker, source.sha256]);
    return [...readSeries(payload, ticker).values()];
  }
  const series = ticker => joinSeries(load('long', ticker),
    load('equities', ticker).filter(x => x.date <= asOf).slice(-253));
  const market = series('SPY');
  const dates = market.map(x => x.date);
  assert.equal(dates.length, 2725);
  assert.equal(dates.at(-1), asOf);
  const stocks = members.map(({ ticker, sector }) => {
    const bars = series(ticker);
    assert.deepEqual(bars.map(x => x.date), dates);
    return { ticker, sector, prices: bars.map(x => x.adj) };
  });
  return { dates, spy: market.map(x => x.adj), stocks, groups, sourceHash: sha(JSON.stringify(pins)) };
}

export function select(stocks, t) {
  assert.ok(t >= 126);
  const scores = stocks.map(({ ticker, sector, prices }) => {
    const momentum = prices[t - 21] / prices[t - 126] - 1;
    const daily = Array.from({length: 63}, (_, i) => prices[t - i] / prices[t - i - 1] - 1);
    const center = mean(daily);
    const vol = Math.sqrt(daily.reduce((s,v) => s + (v - center)**2, 0) / 62);
    assert.ok(Number.isFinite(momentum) && Number.isFinite(vol) && vol > 0, 'Invalid momentum or volatility');
    return { ticker, sector, prices, momentum, inv: 1 / vol };
  });
  const centered = scores.map(x => ({ ...x, relative: x.momentum -
    mean(scores.filter(y => y.sector === x.sector).map(y => y.momentum)) }));
  const best = key => centered.slice().sort((a,b) => b[key] - a[key]
    || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0)).slice(0,6);
  const ordinary = best('momentum'), sector = best('relative');
  return [ordinary, sector, ordinary, sector, scores].map((list, i) => {
    const weights = list.map(x => i === 2 || i === 3 ? x.inv : 1);
    const total = weights.reduce((a,b) => a+b, 0);
    return list.map(({ ticker, prices }, j) => ({ ticker, prices, weight: weights[j] / total }));
  });
}

export function cycle(stocks, spy, t) {
  const gain = p => p[t+22] / p[t+1] - 1;
  const results = select(stocks, t).map(list => list.reduce((s,x) => s + gain(x.prices) * x.weight, 0));
  return [...results, gain(spy)];
}

export function performance(gross, cost, days) {
  let wealth = 1, peak = 1, drawdown = 0;
  assert.ok(days > 0);
  for (const gain of gross) {
    wealth *= 1 + gain - cost / 10000;
    assert.ok(Number.isFinite(wealth) && wealth > 0, 'Invalid wealth path');
    peak = Math.max(peak, wealth);
    drawdown = Math.min(drawdown, wealth / peak - 1);
  }
  return { annual: wealth ** (365.25 / days) - 1, drawdown };
}

export function evaluate(panels) {
  return [0, 4].every(control => panels.filter(p => p.cost === 10 || p.span === 'all').every(p => {
    const sorted = p.rows.map(r => r.annual[3] - r.annual[control]).sort((a,b) => a - b);
    return p.span === 'all' && p.cost === 10 ? sorted.filter(v => v > 0).length >= 15 : sorted[10] > 0;
  }));
}

export function run({ dates, stocks, spy, groups, sourceHash }) {
  const grid = Array.from({length:21}, (_,offset) => {
    const first = dates.length - 1 - offset - 120 * 21;
    const gross = Array.from({length:120}, (_, j) => cycle(stocks, spy, first + j * 21 - 1));
    return {offset, first, gross};
  });
  const panels = [10,25].flatMap(cost => [['all',0,120],['early',0,60],['late',60,120]].map(([span,from,to]) => ({
    span, cost, rows: grid.map(({ offset, first, gross }) => {
      const start = dates[first + from * 21], end = dates[first + to * 21];
      const days = (Date.parse(end) - Date.parse(start)) / 86400000;
      const stats = arms.map((_,i) => performance(gross.slice(from,to).map(v => v[i]), cost, days));
      return { offset, start, end, annual: stats.map(x => x.annual), drawdown: stats.map(x => x.drawdown) };
    })
  })));
  return { asOf, sourceHash, groups, sessions: dates.length, arms, panels, pass: evaluate(panels) };
}

if (import.meta.main) {
  const report = run(loadArchive(process.argv[2]));
  const bytes = JSON.stringify(report) + '\n';
  if (process.argv[3] === '--write') {
    writeFileSync(new URL('../../web/src/data/sectorRisk.json', import.meta.url), bytes, { flag: 'wx' });
  } else {
    assert.deepEqual(JSON.parse(readFileSync(new URL('../../web/src/data/sectorRisk.json', import.meta.url))), report);
  }
  console.log(report.sourceHash, 'Passed?', report.pass);
  for (const { span, cost, rows } of report.panels) {
    console.log(span, cost, ...[0,4,5].map(i => {
      const gaps = rows.map(r => r.annual[3] - r.annual[i]).sort((a,b) => a-b);
      return arms[i] + ' ' + gaps.filter(g => g>0).length + '/21 median ' + (100*gaps[10]).toFixed(3) + ' pp';
    }));
  }
}
