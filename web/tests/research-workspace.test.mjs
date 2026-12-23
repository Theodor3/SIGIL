import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { parseReport, names } from '../src/components/OptionScenarios/report.ts';
import { parsePanel } from '../src/components/ResearchDesk/holdings.ts';
import { deskJSON, holdingsTable, optionsTable, historyTable } from '../src/lib/deskTables.ts';
import { readOdds } from '../src/lib/replayOdds.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const json = path => JSON.parse(readFileSync(new URL('../src/' + path + '.json', import.meta.url)));

// Exercise the real components with a memory router. React effects do not run on the server.
const source = [
  'export {default as Desk} from "./src/components/ResearchDesk/index.tsx";',
  'export {default as Strategy} from "./src/pages/StrategyDesk.tsx";',
  'export {default as Replay} from "./src/pages/Replay.tsx";',
  'export {StudyLinks} from "./src/components/StudyLinks.tsx";',
].join('\n');
const output = await build({
  stdin: { contents: source, resolveDir: root }, platform: 'node', format: 'cjs',
  packages: 'external', jsx: 'automatic', outfile: 'test.cjs', bundle: true, write: false,
});
const mod = { exports: {} };
new Function('module', 'require', output.outputFiles.find(file => file.path.endsWith('.cjs')).text)(mod, require);
const { Desk, Strategy, Replay, StudyLinks } = mod.exports;
const render = (element, path = '/experiments') => renderToStaticMarkup(
  h(MemoryRouter, {initialEntries: [path]}, h(Routes, null,
    h(Route, {path: path.includes('/replay/') ? '/experiments/replay/:track' : '*', element}))));

test('study launchers open the holdings, options, workspace and strategy components', () => {
  const links = render(h(StudyLinks));
  for (const [desk, marker] of [['filings', 'IVV / PUBLIC SEC FILINGS'], ['options', 'Show QuantLib example'],
    ['workspace', 'Export factor history']]) {
    assert.ok(links.includes('href="/experiments?desk=' + desk + '"'));
    assert.ok(render(h(Desk, {desk})).includes(marker));
  }
  for (const tool of ['rankings','opening','concentration','sector-risk']) {
    assert.ok(links.includes('href="/experiments/' + tool + '"'));
    assert.match(render(h(Strategy, {tool, offline: true})), /<h1/);
  }
});

test('workspace exports the bundled reports in the expected units and row counts', () => {
  const holdings = parsePanel(json('components/ResearchDesk/ivv'));
  const options = parseReport(json('components/OptionScenarios/quantlib-example'));
  const factors = json('data/factorPanel');
  for (const [args, count] of [[holdingsTable(holdings), 507], [optionsTable(options, names), 72],
    [historyTable(factors), 212 * 99]]) {
    const table = JSON.parse(deskJSON(args));
    assert.equal(table.schema, 'sigil.desk.v1');
    assert.equal(table.rows.length, count);
  }
});

test('every replay renders with derived results and no embedded contract quotes or books', async () => {
  for (const track of ['corn', 'cross', 'fed', 'sterling', 'transit', 'volume', 'odds']) {
    const html = render(h(Replay), '/experiments/replay/' + track);
    assert.match(html, /<h1/);
    assert.doesNotMatch(html, /Study unavailable|NaN|KXFED-\d{2}[A-Z]{3}-T/);
  }
  const summary = json('data/crossReplay');
  assert.equal('quotes' in summary, false);
  assert.equal('priorVolume' in summary.windows[0], false);
  assert.deepEqual(summary.odds.captures[1].sizes[0], {requested:10, full:9, atBest:8});
  const files = ['crossMarket.json', 'fedDepth.json'].map(name => new File(['{}'], name));
  await assert.rejects(readOdds(files, summary.odds), /Unrecognized/);
});
