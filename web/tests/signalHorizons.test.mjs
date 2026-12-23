import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allExpired, failedGates, fetchHorizons, formatInstant, horizonKey, horizonLabel, horizonView, isInstant, matchesSymbol,
  instantMicros, parseHorizons, ruleCoverage, ruleOverview, ruleScope,
} from '../src/lib/signalHorizons.ts';

const DECISION = '2026-11-10T14:30:00+00:00';
const row = (rank, ticker, extra = {}) => ({ rank, ticker, final_score: 1 - rank / 10, confidence: 0.5, signal_scores: { momentum: 0.4 }, eligible: false, gate_flags: { research_only: true, signal_evidence: true }, sector: 'Rail', market_cap: null, ...extra });
const record = (ticker, extra = {}) => ({ name: 'momentum', ticker, available_at: '2026-11-10T14:00:00Z', expires_at: '2026-11-17T21:00:00Z', ...extra });
const group = (extra = {}) => ({ unit: 'session', count: 5, rows: [row(1, 'CSX'), row(2, 'UNP')], signals: [record('CSX'), record('UNP')], ...extra });
const response = (extra = {}) => ({ run_id: 'run-1', decision_at: DECISION, score_status: 'saved', groups: [group()], rejected: {}, ...extra });
const research = (extra = {}, name = 'momentum') => ({ name, scope: { mode: 'research', unit: 'session', count: 5, tickers: null, ...extra } });
const malformed = (value, path) => assert.throws(() => parseHorizons(value), error => error.kind === 'malformed' && error.message.includes(path), path);

test('a realistic research-only response keeps every rank, score, clock and zone', () => {
  const payload = {
    run_id: '7f0c2a4e', decision_at: '2026-11-10T14:30:00.123456+00:00', score_status: 'saved', rejected: { expired: 2, not_yet_available: 1 },
    groups: [
      { unit: 'session', count: 5, rows: [
        row(1, 'CSX', { final_score: 0.62, signal_scores: { rail_dwell: 0.7, carloads: 0.54 }, market_cap: 68400000000 }),
        row(2, 'UNP', { final_score: -0.1, signal_scores: { rail_dwell: -0.1 } }),
      ], signals: [
        { name: 'rail_dwell', ticker: 'CSX', available_at: '2026-11-10T09:30:00.123456-05:00', expires_at: '2026-11-17T16:00:00-05:00' },
        { name: 'carloads', ticker: 'CSX', available_at: '2026-11-09T21:00:00+00:00', expires_at: '2026-11-10T14:30:00.123457+00:00' },
        { name: 'rail_dwell', ticker: 'UNP', available_at: '2026-11-10T12:00:00+00:00', expires_at: '2026-11-17T21:00:00+00:00' },
      ] },
      { unit: 'calendar_day', count: 5, rows: [row(1, 'CSX', { signal_scores: { crop: 0 }, final_score: 0 })], signals: [record('CSX', { name: 'crop' })] },
    ],
  };
  const parsed = parseHorizons(JSON.parse(JSON.stringify(payload)));
  assert.deepEqual(parsed, payload);
  const view = horizonView(parsed.groups[0], [research({ tickers: ['CSX', 'UNP'] }, 'rail_dwell'), research({ tickers: ['CSX'] }, 'carloads')]);
  assert.deepEqual(view.ranked.map(item => item.ticker), ['CSX', 'UNP']);
  assert.deepEqual(view.withheld, []);
});

test('a good response parses, ordered by unit then count without merging units', () => {
  const units = [['calendar_day', 1], ['session', 20], ['minute', 1440], ['session', 1], ['session', 5]];
  const parsed = parseHorizons(response({ groups: units.map(([unit, count]) => group({ unit, count })), rejected: { expired: 2 } }));
  assert.deepEqual(parsed.groups.map(horizonKey), ['minute:1440', 'session:1', 'session:5', 'session:20', 'calendar_day:1']);
  assert.deepEqual(parsed.rejected, { expired: 2 });
  assert.equal(horizonLabel('session', 1), '1 trading session');
  assert.equal(horizonLabel('calendar_day', 5), '5 calendar days');
});

test('empty states are valid and stay distinct', () => {
  for (const score_status of ['no_run', 'legacy_unavailable', 'invalid_snapshot', 'serialization_unavailable', 'unscoped']) {
    assert.equal(parseHorizons(response({ run_id: null, decision_at: null, score_status, groups: [] })).score_status, score_status);
    malformed(response({ score_status }), 'groups');
  }
  assert.deepEqual(parseHorizons(response({ groups: [] })).groups, []);
});

test('top-level boundary values are rejected', () => {
  for (const value of [null, undefined, [], 'saved', 1]) malformed(value, 'response');
  malformed(response({ score_status: 'new_status' }), 'score_status');
  malformed(response({ run_id: null }), 'run_id');
  malformed(response({ run_id: ' ' }), 'run_id');
  malformed(response({ decision_at: null }), 'decision_at');
  malformed(response({ decision_at: '2026-11-10T14:30:00' }), 'decision_at');
  malformed(response({ groups: {} }), 'groups');
  malformed(response({ groups: [group(), group()] }), 'repeated horizon');
  for (const rejected of [null, [], { a: -1 }, { a: 1.5 }, { a: '1' }]) malformed(response({ rejected }), 'rejected');
});

test('group, row and record boundary values are rejected with their path', () => {
  const bad = (extra, path) => malformed(response({ groups: [group(extra)] }), path);
  for (const unit of [null, 'day', 'constructor']) bad({ unit }, 'groups[0].unit');
  for (const count of [0, -1, 1.5, '5', null, NaN]) bad({ count }, 'groups[0].count');
  for (const rows of [null, []]) bad({ rows, signals: [] }, 'groups[0].rows');
  bad({ signals: undefined }, 'groups[0].signals');
  const fields = {
    rank: [0, 1.5, '1', null], ticker: ['', ' ', null, 7], final_score: [null, NaN, Infinity, '0.4'], confidence: [-0.01, 1.01, null],
    signal_scores: [null, [], {}, { momentum: null }, { momentum: '1' }], eligible: [null, 0, 'false', true], gate_flags: [null, ['confidence'], { confidence: 'no' }],
    sector: [undefined, 3], market_cap: [undefined, -1, '10'],
  };
  for (const [field, values] of Object.entries(fields)) for (const value of values) bad({ rows: [row(1, 'CSX', { [field]: value })] }, `groups[0].rows[0].${field}`);
  bad({ rows: [row(1, 'CSX'), row(2, 'csx ')] }, 'repeated ticker');
  for (const ranks of [[1, 1], [1, 3], [2, 3], [2, 1]]) bad({ rows: [row(ranks[0], 'CSX', { final_score: 0 }), row(ranks[1], 'UNP', { final_score: 0 })] }, '.rank');
  bad({ rows: [row(1, 'CSX', { final_score: 0.1 }), row(2, 'UNP', { final_score: 0.2 })] }, 'rank disagrees with score');
  const flags = { research_only: true, signal_evidence: true };
  for (const flag of ['research_only', 'signal_evidence']) for (const value of [false, undefined]) {
    const gate_flags = { ...flags, [flag]: value };
    if (value === undefined) delete gate_flags[flag];
    bad({ rows: [row(1, 'CSX', { gate_flags })] }, `gate_flags.${flag}`);
  }
  const edge = parseHorizons(response({ groups: [group({ rows: [row(1, 'CSX', { confidence: 0, final_score: -1 }), row(2, 'UNP', { confidence: 1, final_score: -1 })] })] }));
  assert.equal(edge.groups[0].rows.length, 2);
});

test('timestamps need a real date and an explicit zone', () => {
  for (const value of ['2026-11-10T14:30:00Z', '2026-11-10T14:30:00.123456+00:00', '2026-11-10T09:30:00-05:00']) assert.ok(isInstant(value), value);
  for (const value of ['2026-11-10', '2026-11-10T14:30:00', '2026-02-30T00:00:00Z', '2026-11-10T24:00:00Z', '2026-13-01T00:00:00Z', 0, null]) assert.ok(!isInstant(value), String(value));
  for (const value of ['2026-11-10T14:30:00+24:00', '2026-11-10T14:30:00.1234567Z', '2026-11-10T14:30:00+0000']) assert.ok(!isInstant(value), value);
  assert.equal(formatInstant('2026-11-10T09:30:00-05:00'), '2026-11-10 09:30:00 UTC-05:00');
  assert.equal(formatInstant('2026-11-10T14:30:00.000001+00:00'), '2026-11-10 14:30:00.000001 UTC');
});

test('each scored rule and ticker has exactly one clock', () => {
  const bad = (signals, path) => malformed(response({ groups: [group({ signals })] }), path);
  bad([record('CSX')], 'missing clock');
  bad([], 'missing clock');
  bad([record('CSX'), record('UNP'), record('CSX')], 'signals[2] (repeated or orphan clock)');
  bad([record('CSX'), record('UNP'), record('NSC')], 'signals[2] (repeated or orphan clock)');
  bad([record('CSX'), record('UNP'), record('CSX', { name: 'other' })], 'signals[2] (repeated or orphan clock)');
  bad([record('csx'), record('UNP')], 'signals[0] (repeated or orphan clock)');
});

test('clocks must be active at decision time, compared to the microsecond across zones', () => {
  const parse = extra => parseHorizons(response({ decision_at: '2026-11-10T14:30:00.123456+00:00', groups: [group({ rows: [row(1, 'CSX')], signals: [record('CSX', extra)] })] }));
  const bad = (extra, field) => assert.throws(() => parse(extra), error => error.kind === 'malformed' && error.message.includes(`signals[0].${field}`), JSON.stringify(extra));
  assert.ok(parse({ available_at: '2026-11-10T09:30:00.123456-05:00' }));
  assert.ok(parse({ expires_at: '2026-11-10T20:00:00.123457+05:30' }));
  bad({ available_at: '2026-11-10T14:30:00.123457Z' }, 'available_at');
  bad({ expires_at: '2026-11-10T14:30:00.123456Z' }, 'expires_at');
  bad({ expires_at: '2026-11-10T09:30:00.123456-05:00' }, 'expires_at');
  for (const value of [null, '', '2026-11-10T14:00:00', '2026-11-10', 1762785000]) { bad({ available_at: value }, 'available_at'); bad({ expires_at: value }, 'expires_at'); }
  assert.equal(instantMicros('2026-11-10T14:30:00.1Z') - instantMicros('2026-11-10T14:30:00.099999Z'), 1n);
  assert.equal(instantMicros('1969-12-31T23:59:59.999999Z'), -1n);
});

test('other failed gates stay visible without hiding the rank', () => {
  const [parsed] = parseHorizons(response({ groups: [group({ rows: [row(1, 'CSX', { gate_flags: { research_only: true, signal_evidence: true, min_confidence: false } })], signals: [record('CSX')] })] })).groups;
  assert.deepEqual(failedGates(parsed.rows[0]), ['min confidence']);
  assert.equal(horizonView(parsed, []).ranked.length, 1);
});

test('ticker lists are enforced and unknown scopes are not treated as conflicts', () => {
  const withheld = signals => horizonView(group(), signals).withheld.map(item => item.row.ticker);
  assert.deepEqual(withheld([research({ tickers: ['csx'] })]), ['UNP']);
  assert.deepEqual(withheld([research({ tickers: [] })]), ['CSX', 'UNP']);
  assert.deepEqual(withheld([research()]), []);
  assert.deepEqual(withheld([]), []);
  assert.deepEqual(withheld([{ name: 'momentum' }]), []);
  assert.deepEqual(withheld([research({ count: 0 })]), []);
  assert.deepEqual(withheld([{ name: 'momentum', scope: { mode: 'legacy', unit: null, count: null, tickers: null } }]), []);
  assert.match(horizonView(group(), [research({ tickers: ['CSX'] })]).withheld[0].reasons[0], /momentum does not cover UNP/);
});

test('a rule now declared for another unit or count is withheld, leaving a rank gap', () => {
  const mixed = group({ rows: [row(1, 'CSX'), row(2, 'UNP', { signal_scores: { other: 1 } }), row(3, 'NSC')] });
  for (const extra of [{ unit: 'calendar_day' }, { unit: 'minute' }, { count: 6 }]) {
    const view = horizonView(mixed, [research(), research(extra, 'other')]);
    assert.deepEqual(view.ranked.map(item => item.rank), [1, 3]);
    assert.match(view.withheld[0].reasons[0], /other now declares .*, not 5 trading sessions/);
  }
});

test('rule scopes never guess a horizon', () => {
  assert.deepEqual(ruleScope({ name: 'x' }), { kind: 'unreported' });
  assert.deepEqual(ruleScope({ name: 'x', scope: null }), { kind: 'unreported' });
  assert.deepEqual(ruleScope({ name: 'x', scope: { mode: 'future' } }), { kind: 'unreported' });
  assert.deepEqual(ruleScope({ name: 'x', scope: { mode: 'legacy', unit: 'session', count: 5, tickers: null } }), { kind: 'legacy' });
  for (const extra of [{ unit: null }, { count: 0 }, { count: '5' }, { tickers: undefined }, { tickers: 'CSX' }, { tickers: [''] }]) assert.equal(ruleScope(research(extra)).kind, 'incomplete');
  const overview = ruleOverview([research({ count: 20 }, 'slow'), research({}, 'a'), research({}, 'b'), research({ unit: 'calendar_day' }, 'c'), { name: 'old', scope: { mode: 'legacy' } }, { name: 'bare' }]);
  assert.deepEqual(overview.declared.map(item => [horizonKey(item), item.names]), [['session:5', ['a', 'b']], ['session:20', ['slow']], ['calendar_day:5', ['c']]]);
  assert.deepEqual([overview.legacy, overview.unreported], [['old'], ['bare']]);
});

test('coverage lists declared, saved and unknown rules', () => {
  const coverage = signals => Object.fromEntries(ruleCoverage(group(), signals).map(rule => [rule.name, rule]));
  const rules = coverage([research({ tickers: ['CSX'] }), research({}, 'idle'), research({ count: 9 }, 'other')]);
  assert.deepEqual(Object.keys(rules), ['idle', 'momentum']);
  assert.deepEqual(rules.momentum, { name: 'momentum', standing: 'Declared for this horizon', tickers: 'CSX', recordTickers: 2, scoredRows: 2 });
  assert.equal(rules.idle.scoredRows, 0);
  assert.equal(coverage([research({ count: 10 })]).momentum.standing, 'Now declares 10 trading sessions');
  assert.equal(coverage([research({}, 'idle')]).momentum.standing, 'Not in the current rule list');
  assert.equal(coverage([]).momentum.standing, 'Rule list unavailable');
});

test('symbol search and expiry are exact about their boundaries', () => {
  assert.ok(matchesSymbol('BRK.B', ' brk. '));
  assert.ok(matchesSymbol('CSX', ''));
  assert.ok(!matchesSymbol('CSX', 'c.x'));
  const expiry = Date.parse('2026-11-17T21:00:00Z');
  assert.equal(allExpired(group(), expiry - 1), false);
  assert.equal(allExpired(group(), expiry), true);
});

test('fetch is a same-origin GET that separates older, signed-out, failed and malformed servers', async () => {
  const calls = [];
  const reply = (body, init) => async (...args) => { calls.push(args); return new Response(body, init); };
  const json = { headers: { 'content-type': 'application/json' } };
  assert.equal((await fetchHorizons(undefined, reply(JSON.stringify(response()), json))).run_id, 'run-1');
  assert.equal(calls[0][0], '/api/research/horizons');
  assert.equal(calls[0][1].method, undefined);
  assert.equal(calls[0][1].mode, 'same-origin');
  const kind = (fetcher, expected) => assert.rejects(fetchHorizons(undefined, fetcher), error => error.kind === expected, expected);
  for (const status of [404, 405, 501]) await kind(reply('{}', { status, ...json }), 'unsupported');
  await kind(reply('<!doctype html>', { headers: { 'content-type': 'text/html' } }), 'unsupported');
  for (const status of [401, 403]) await kind(reply('{}', { status, ...json }), 'auth');
  await kind(reply('{}', { status: 500, ...json }), 'unavailable');
  await kind(async () => { throw new TypeError('offline'); }, 'unavailable');
  await kind(reply('{"run_id":', json), 'malformed');
  await kind(reply('{}', json), 'malformed');
});

test('an aborted request is passed through instead of becoming a server error', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(fetchHorizons(controller.signal, async () => { throw new DOMException('Aborted', 'AbortError'); }), { name: 'AbortError' });
});

test('the saved signal clocks must belong to the requested dashboard run', async () => {
  const fetcher = async url => {
    assert.equal(url, '/api/research/horizons?run_id=run%20%26%20two');
    return Response.json(response());
  };
  await assert.rejects(fetchHorizons(undefined, fetcher, 'run & two'), /different dashboard run/);
  assert.equal((await fetchHorizons(undefined, async () => Response.json(response()), 'run-1')).run_id, 'run-1');
});
