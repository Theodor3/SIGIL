// Run against the built SPA. Every HTTP response comes from a fixture or dist.
// No listening socket, backend, market feed or real WebSocket is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importPlaywright } from './playwright-module.mjs';

const { chromium } = await importPlaywright();
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const origin = 'http://127.0.0.1:42185';
const types = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.woff2': 'font/woff2',
};
const dir = process.env.SIGIL_BROWSER_ARTIFACTS;
if (dir) mkdirSync(dir, { recursive: true });

// Rank 1 is ineligible. The next 5 gain 6%, and all eligible peers gain 1%.
const rows = Array.from({ length: 48 }, (_, i) => ({
  ticker: 'X' + String(i + 1).padStart(2, '0'), rank: i + 1, final_score: 1 - i / 50,
  signal_scores: { demo: i / 50 }, confidence: i ? .75 : .2, eligible: !!i,
  gate_flags: { confidence: !!i, signal_evidence: true }, market_cap: null,
  sector: ['Synthetic A', 'Synthetic B', 'Synthetic C', 'Synthetic D'][i % 4],
}));
const run = {
  run_id: 'synthetic-01', rows, row_count: 48, universe_size: 48, score_status: 'saved',
  decision_at: '2025-03-08T01:00:00+00:00',
};
const history = { runs: [run, {
  run_id: 'legacy-02', decision_at: null, score_status: 'legacy_unavailable',
  rows: [], universe_size: null, row_count: 0,
}], next_offset: null };

function dailyPrices() {
  const days = [];
  // Weekday-only illustrative tape. The tested holding period is March 10–17.
  for (let ms = Date.UTC(2025, 0, 2); days.length < 253; ms += 86400000) {
    const date = new Date(ms);
    if (![0, 6].includes(date.getUTCDay())) days.push(date.toISOString().slice(0, 10));
  }
  const generatedUtc = '2026-02-01T18:30:00Z';
  return {
    asOf: days.at(-1), generatedUtc, omitted: [],
    rows: rows.map(({ ticker, sector, rank }) => ({
      ticker, sector, receivedUtc: generatedUtc, sha256: '0'.repeat(64),
      sourceUrl: 'https://query1.finance.yahoo.com/v8/finance/chart/' + ticker + '?fixture',
      bars: days.map(date => ({
        date, close: 100, volume: 1000,
        adj: date === '2025-03-17' ? (rank === 1 ? 180 : rank <= 6 ? 106 : 101) : 100,
      })),
    })),
  };
}

function openingCsv() {
  // A +2% trade and a skipped -2% trade across the spring DST transition.
  // The 09:35 open is intentionally wrong as an entry to catch look-ahead.
  const lines = ['symbol,timestamp,open,high,low,close,volume'];
  for (const [start, direction] of [['2025-03-07T14:30:00Z', 1], ['2025-03-10T13:30:00Z', -1]]) {
    for (let i = 0; i < 390; i++) {
      const stamp = new Date(Date.parse(start) + i * 60000).toISOString();
      const open = i === 5 ? 95 : 100;
      const close = i === 4 ? 100 + direction : i === 389 ? 100 + direction * 2 : 100;
      lines.push(['TEST', stamp, open, 103, 94, close, 500].join(','));
    }
  }
  return lines.join('\n');
}

function jsonFile(data) {
  return { name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) };
}

async function intercept(page, errors) {
  let wrongRun = true;
  await page.routeWebSocket(/.*/, socket => socket.close());
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const reject = () => {
      errors.push(request.method() + ' ' + url.pathname + url.search);
      return route.abort();
    };
    if (request.method() !== 'GET' || url.origin !== origin) return reject();
    const reply = json => route.fulfill({ json });
    if (url.pathname === '/api/auth/check') return reply({ auth_required: false, authenticated: true });
    if (url.pathname === '/api/dashboard-data' && url.search === '?view=overview') {
      return reply({
        score_status: 'saved', top_ideas: rows.slice(0, 20),
        pipeline: { run_id: run.run_id, status: 'completed', universe_size: 48, last_run: '2025-03-07T20:00:00Z' },
      });
    }
    if (url.pathname === '/api/research/rankings') {
      if (url.search === '?limit=1&offset=0&run_id=' + run.run_id) {
        const current = wrongRun ? { ...run, run_id: 'different-run' } : run;
        wrongRun = false;
        return reply({ runs: [current], next_offset: null });
      }
      if (url.search === '?limit=20&offset=0') return reply(history);
      return reject();
    }
    if (url.pathname.startsWith('/api/')) return reject();
    const file = resolve(dist, extname(url.pathname) ? '.' + url.pathname : 'index.html');
    if (!file.startsWith(resolve(dist) + sep) || !existsSync(file)) return reject();
    return route.fulfill({ body: readFileSync(file), contentType: types[extname(file)] || 'application/octet-stream' });
  });
}

for (const width of [1380, 390]) test('Saved ranks, shared prices and opening replay at ' + width, async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SIGIL_CHROMIUM_EXECUTABLE || undefined });
  try {
    const page = await browser.newPage({ viewport: { width, height: 950 }, serviceWorkers: 'block' });
    const errors = [];
    page.setDefaultTimeout(7500);
    page.on('pageerror', err => errors.push(err.message));
    await intercept(page, errors);
    const check = async (name, selector) => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, name + ' page overflow');
      assert.equal(await page.locator(selector).evaluate(el => el.scrollWidth > el.clientWidth + 2), false, name + ' overflow');
      if (dir) await page.screenshot({ path: resolve(dir, name + '-' + width + '.png') });
    };
    const click = name => page.getByRole('button', { name, exact: true }).click();

    await page.goto(origin + '/');
    const tiles = page.locator('.market-tile');
    await tiles.nth(19).waitFor();
    assert.equal(await tiles.count(), 20);
    await click('All saved ranks');
    await page.getByText(/Showing top ideas only/).waitFor();
    assert.equal(await tiles.count(), 20, 'unrelated run must never replace the summary');
    await click('Retry');
    await tiles.nth(47).waitFor();
    assert.equal(await tiles.count(), 48);
    await check('all-ranks', '.stock-home');
    await page.locator('.market-filters input').fill('X48');
    assert.match(await tiles.innerText(), /X48/);
    await click('Reset');
    await click('Equity returns');
    const tape = dailyPrices();
    await page.locator('.tape input[type=file]').setInputFiles(jsonFile(tape));
    await page.locator('.tape-group button').nth(47).waitFor();
    await page.getByRole('link', { name: 'Test saved ranks' }).click();

    const study = page.locator('#ranking-study');
    await study.getByText(/1 of 2 runs measurable/).waitFor();
    assert.match(await study.innerText(), /older run/);
    assert.equal(await study.locator('.rs-list summary strong').innerText(), '+5.00 pp');
    await study.locator('.rs-list summary').first().press('Enter');
    await study.locator('.rs-pair').first().waitFor();
    assert.equal(await study.locator('.rs-pair').count(), 5);
    assert.match(await study.locator('.rs-pair').first().innerText(), /#2 X02/);
    assert.match(await study.innerText(), /2025-03-10 → 2025-03-17 · Picks \+5\.90% · Peers \+0\.90%/);
    await study.getByLabel('Round trip').selectOption('25');
    assert.match(await study.innerText(), /Picks \+5\.75% · Peers \+0\.75%/);
    await check('matched-ranks', '#ranking-study');
    await study.getByLabel('Hold').selectOption('1');
    assert.match(await study.innerText(), /2025-03-11 · Picks -0\.25% · Peers -0\.25%/);
    await study.getByLabel('Load saved runs').setInputFiles(jsonFile({
      runs: [{ ...run, rows: rows.slice(0, 20) }], next_offset: null,
    }));
    await study.getByRole('alert').waitFor();
    assert.equal(await study.locator('.rs-pair').count(), 0);
    await study.getByLabel('Load saved runs').setInputFiles(jsonFile(history));
    await study.getByText(/unverified origin/).waitFor();
    await click('Clear prices');
    await study.getByText('Load adjusted prices').waitFor();
    await study.getByLabel('Load prices').setInputFiles(jsonFile({ ...tape, rows: tape.rows.slice(0, -1) }));
    await study.getByText(/Missing prices for X48/).waitFor();
    assert.equal(await study.locator('.rs-list summary strong').count(), 0);

    await page.goto(origin + '/experiments');
    await page.locator('a[href="/experiments/rankings"]').filter({ hasText: /Saved rankings/i }).first().click();
    await study.getByText('Load adjusted prices').waitFor();
    await page.goBack();
    await page.locator('a[href="/experiments/opening"]').filter({ hasText: /First five minutes/i }).first().click();
    const opening = page.locator('.opening-study');
    await opening.getByText(/No minute data loaded/).waitFor();
    await click('Run synthetic example');
    await opening.getByText('Synthetic example', { exact: true }).waitFor();
    assert.match(await opening.locator('.os-source').innerText(), /6 complete symbol-days/);
    const csv = openingCsv();
    const loadCsv = data => opening.locator('input[type=file]').setInputFiles({
      name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(data),
    });
    await loadCsv(csv);
    await opening.getByText(/Local CSV/).waitFor();
    const stats = opening.locator('.os-stats dd');
    assert.deepEqual(await stats.allTextContents(), ['+0.950%', '-0.100%', '+1.050 pp']);
    await opening.getByRole('button', { name: '25 bp', exact: true }).click();
    assert.deepEqual(await stats.allTextContents(), ['+0.875%', '-0.250%', '+1.125 pp']);
    await opening.getByText(/Inspect entries/).click();
    const entries = opening.getByRole('region', { name: 'Opening study sessions' }).locator('tbody tr');
    await entries.last().waitFor();
    assert.match(await entries.last().innerText(), /Cash/);
    const matched = opening.getByRole('region', { name: 'Matched rule results' });
    const thirty = matched.locator('tbody tr').last();
    assert.deepEqual(await thirty.locator('td').allTextContents(),
      ['Prior close to 10:00', '15:30', '0', '0.000%', '-2.250%', '+2.250 pp']);
    await opening.getByText(/Check the prior close/).click();
    const prices = opening.getByRole('region', { name: 'Morning and closing prices' });
    assert.deepEqual(await prices.locator('tbody tr td').allTextContents(),
      ['2025-03-10', 'TEST', '2025-03-07', '102', '100', '-1.961%', '100', '98', '-2.000%']);
    await check('opening-study', '.opening-study');
    await loadCsv(csv + '\n' + csv.split('\n')[1]);
    await opening.getByRole('alert').waitFor();
    assert.equal(await stats.count(), 0, 'bad import clears prior results');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
