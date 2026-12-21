import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
// Compile the pure display helper with the project's existing compiler; no server or broker.
const source = readFileSync(new URL('../src/lib/dashboardProvenance.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
const { dashboardProvenance } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const snapshot = (last_run) => ({portfolio:{is_demo:false},pipeline:{run_id:'fixture-run',last_run,status:'completed'}});

test('overview describes configuration without claiming account values were read', () => {
 for (const demo of [true, false, undefined]) {
  const label=dashboardProvenance({view:'overview',portfolio:{is_demo:demo}});
  assert.match(label.account,/Configured account mode:/);
  assert.match(label.account,/Account values were not fetched/);
 }
});

test('demo values cannot be represented as a broker account', () => {
 const label=dashboardProvenance({portfolio:{is_demo:true}});
 assert.match(label.account,/synthetic demo balances/); assert.match(label.pipeline,/No completed/);
});
test('missing provenance remains unverified rather than defaulting to paper', () => {
 assert.match(dashboardProvenance({}).account,/unverified/);
});
test('broker flag describes paper account without implying freshness', () => {
 assert.match(dashboardProvenance(snapshot('2024-08-15T10:59:32Z')).account,/broker-backed paper/);
 assert.match(dashboardProvenance(snapshot('2024-08-15T10:59:32Z')).account,/does not verify/);
});
test('old completed data keeps its actual source date after page refresh', () => {
 const label=dashboardProvenance(snapshot('2024-08-15T10:59:32Z'));
 assert.match(label.pipeline,/2024-08-15T10:59:32.000Z/);
 assert.match(label.caveat,/does not refresh the underlying research/);
});
test('timezone offset is normalized; naive datetime is explicitly ambiguous', () => {
 assert.match(dashboardProvenance(snapshot('2024-11-19T06:59:42-05:00')).pipeline,/2024-11-19T11:59:42.000Z/);
 assert.match(dashboardProvenance(snapshot('2024-11-19T06:59:42')).pipeline,/timezone unspecified/);
});
test('missing run or malformed timestamp never claims a current snapshot', () => {
 assert.match(dashboardProvenance({pipeline:{last_run:'2024-01-01T00:00:00Z'}}).pipeline,/No completed/);
 assert.match(dashboardProvenance(snapshot('garbage')).pipeline,/timestamp unavailable/);
});
test('display classification does not mutate payloads', () => {
 const data=snapshot('2024-08-15T10:59:32Z');const before=structuredClone(data);
 dashboardProvenance(data);assert.deepEqual(data,before);
});

test('age uses pipeline time, and future or ambiguous dates cannot imply freshness', () => {
 const now=Date.parse('2024-08-17T10:59:32Z');
 assert.match(dashboardProvenance(snapshot('2024-08-15T10:59:32Z'),now).pipeline,/Run age: 48 hours/);
 assert.match(dashboardProvenance(snapshot('2024-08-18T10:59:32Z'),now).pipeline,/in the future/);
 assert.match(dashboardProvenance(snapshot('2024-08-15T10:59:32'),now).pipeline,/Age unavailable/);
});

// Model target exposure is shown only when a completed run backs the regime.
const { completedRunExposure } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const backed = (regime_id, exposure, pipeline = {run_id:'fixture-run',last_run:'2024-08-15T10:59:32Z'}) => ({pipeline, regime:{regime_id, exposure}});

test('no completed run: the API default regime and policy exposure are not a model target', () => {
 // What /api/dashboard-data returns before any completed run: run_id and last_run null, risk_on at 0.75.
 assert.equal(completedRunExposure(backed('risk_on', 0.75, {run_id:null,last_run:null})), undefined);
 assert.equal(completedRunExposure({regime:{regime_id:'risk_on',exposure:0.75}}), undefined);
 assert.equal(completedRunExposure(backed('risk_on', 0.75, {run_id:'fixture-run',last_run:null})), undefined);
 assert.equal(completedRunExposure(backed('risk_on', 0.75, {run_id:null,last_run:'2024-08-15T10:59:32Z'})), undefined);
});
test('a malformed run timestamp withholds the target', () => {
 assert.equal(completedRunExposure(backed('risk_on', 0.75, {run_id:'fixture-run',last_run:'garbage'})), undefined);
});
test('an unrecognized or missing regime withholds the target', () => {
 for (const regime_id of ['', 'unknown', 'RISK_ON', null, undefined]) assert.equal(completedRunExposure(backed(regime_id, 0.75)), undefined, String(regime_id));
});
test('out-of-range or non-numeric exposure withholds the target', () => {
 for (const exposure of [-0.1, 1.5, Number.NaN, Infinity, null, undefined, '0.75']) assert.equal(completedRunExposure(backed('risk_on', exposure)), undefined, String(exposure));
});
test('a backed regime keeps its exposure, and a genuine zero stays zero', () => {
 assert.equal(completedRunExposure(backed('risk_on', 0.75)), 0.75);
 assert.equal(completedRunExposure(backed('trend_growth', 0.9)), 0.9);
 assert.equal(completedRunExposure(backed('risk_off', 0)), 0);
 assert.equal(completedRunExposure(backed('high_vol', 1)), 1);
});
test('Overview passes only the completed-run exposure to the portfolio panel', () => {
 const overview = readFileSync(new URL('../src/pages/Overview.tsx', import.meta.url), 'utf8');
 assert.match(overview, /exposure=\{completedRunExposure\(data\)\}/);
 assert.doesNotMatch(overview, /exposure=\{data\.regime\.exposure\}/);
});
