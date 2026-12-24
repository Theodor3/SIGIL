import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

// Exercise real React markup without starting the dashboard or a browser.
const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/components/ReplayChart.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  fileName: 'ReplayChart.tsx',
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const chart = {};
new Function('exports', 'require', outputText)(chart, id => id.endsWith('.css') ? {} : require(id));
const props = {
  dates: ['2025-01-08', '2025-03-17', '2025-04-15'], unit: ' pp', description: 'Signed monthly moves',
  series: [{ name: 'Model', values: [-1, 2, -1.5] }, { name: 'Baseline', values: [1, -2, 0.5] }],
};
const render = (overrides = {}) => renderToStaticMarkup(createElement(chart.default, { ...props, ...overrides }));

test('Series use continuous lines with a native keyboard slider and full units', () => {
  const html = render();
  assert.equal(html.match(/<polyline /g).length, 2);
  assert.match(html, /type="range" min="0" max="2"/);
  assert.match(html, /aria-valuetext="2025-04-15 Model -1.5 pp, Baseline 0.5 pp"/);
  assert.match(html, /aria-label="Previous observation"/);
  assert.match(html, /aria-label="Next observation"[^>]* disabled=""/);
  assert.doesNotMatch(html, /rc-stem|rc-bar/);
});

test('Event markers have individual stems from zero, with no interpolation between dates', () => {
  const html = render({ kind: 'events' });
  assert.doesNotMatch(html, /<polyline|rc-bar/);
  const zero = html.match(/class="rc-zero" d="M\S+ (\S+) H/)[1];
  const starts = Array.from(html.matchAll(/class="rc-stem"[^>]*? y1="([^"]+)"/g), m => m[1]);
  assert.deepEqual(starts, Array(6).fill(zero));
});

test('Comparison bars share a zero baseline on both signs and forced positive domains', () => {
  const html = render({ kind: 'comparison' });
  assert.doesNotMatch(html, /<polyline|rc-stem/);
  const zero = Number(html.match(/class="rc-zero" d="M\S+ (\S+) H/)[1]);
  const bars = Array.from(html.matchAll(/class="rc-bar"[^>]*? y="([^"]+)" height="([^"]+)"/g));
  assert.equal(bars.length, 6);
  for (const [, start, height] of bars) {
    assert.ok(+start === zero || Math.abs(+start + +height - zero) < 1e-6);
  }
  assert.equal(chart.plotScale([8, 12], 'comparison', [5, 14]).min, 0);
  assert.equal(chart.plotScale([-12, -8], 'events', [-14, -5]).max, 0);
});

test('Zero, singleton, invalid data and clipped domains do not create fabricated marks', () => {
  const one = render({ dates: ['2025-01-15'], series: [{ name: 'Zero', values: [0] }] });
  assert.match(one, /2025-01-15 Zero 0 pp/);
  assert.doesNotMatch(one, /NaN|Infinity/);
  for (const bad of [{ dates: [] }, { series: [] }, { domain: [0, 100] }, { domain: [1, 1] },
    { series: [{ name: 'Short', values: [1] }] }, { series: [{ name: 'Missing', values: [0, null, 1] }] }]) {
    const message = render(bad);
    assert.match(message, /Chart unavailable/);
    assert.doesNotMatch(message, /<svg|type="range"|NaN|Infinity/);
  }
});
