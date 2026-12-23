import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evidenceFamilies, evidenceGroupId, groupStudies, predictiveNote, readEvidenceGroup, recordedStatusLabel, toggleEvidenceGroup,
} from '../src/lib/evidenceGroups.ts';

const study = (id, extra = {}) => ({ id, title: id, ticker: 'ABC', status: 'in_progress', stage: 'feasibility', hypothesis: 'Question', createdAt: '2026-10-01', nextAction: 'Collect evidence', sourceSamples: 0, findings: [], predictiveResultsAvailable: false, ...extra });
const expected = {
  negative_result: 'negative', mixed_exploratory_result: 'mixed', limited_weather_result: 'mixed',
  descriptive_result: 'descriptive', resolved_single_case: 'descriptive', timing_blocked: 'timing',
  blocked_missing_labels: 'labels', blocked_duration_labels: 'labels', blocked_entity_and_revenue_labels: 'labels',
  feasibility_blocked: 'feasibility', source_audit: 'unverified', unconfirmed_lead: 'unverified',
  pending_outcome: 'pending', ready: 'active', in_progress: 'active',
};

test('every known status maps to its practical group', () => {
  for (const [status, group] of Object.entries(expected)) assert.equal(evidenceGroupId(status), group, status);
});

test('unfamiliar statuses fall back to unknown without partial matching', () => {
  for (const status of ['', ' ', 'negative', 'NEGATIVE_RESULT', 'negative_result ', 'positive_result', 'blocked_new_reason', 'constructor', '__proto__'])
    assert.equal(evidenceGroupId(status), 'unknown', JSON.stringify(status));
});

test('each study appears exactly once, in display order, without empty groups', () => {
  const records = [...Object.keys(expected), 'new_state'].map((status, i) => study(`s${i}`, { status }));
  const groups = groupStudies(records);
  assert.deepEqual(groups.map(group => group.id), ['negative', 'mixed', 'descriptive', 'timing', 'labels', 'feasibility', 'unverified', 'pending', 'active', 'unknown']);
  assert.deepEqual(groups.flatMap(group => group.studies.map(s => s.id)).sort(), records.map(s => s.id).sort());
  const families = evidenceFamilies.map(family => family.id);
  assert.ok(groups.every(group => families.includes(group.family)));
  assert.deepEqual(groupStudies([study('one')]).map(group => group.id), ['active']);
  assert.deepEqual(groupStudies([]), []);
});

test('studies sort newest first with an ID tiebreak and the input is not mutated', () => {
  const records = Object.freeze([study('b'), study('a'), study('new', { createdAt: '2026-11-10' })]);
  assert.deepEqual(groupStudies(records)[0].studies.map(s => s.id), ['new', 'a', 'b']);
  assert.equal(records[0].id, 'b');
});

test('findings and result flags never change the group', () => {
  const [group] = groupStudies([study('x', { status: 'new_state', predictiveResultsAvailable: true, findings: [{ id: 'f', status: 'negative_result', summary: 'Lost to baseline' }] })]);
  assert.equal(group.id, 'unknown');
});

test('labels keep missing and unrecognized statuses explicit', () => {
  assert.equal(recordedStatusLabel(''), 'No status recorded');
  assert.equal(recordedStatusLabel('new_state'), 'Unrecognized: new state');
  assert.equal(recordedStatusLabel('timing_blocked'), 'Blocked: publication timing');
});

test('available predictive results are never described as profitable', () => {
  assert.match(predictiveNote({ predictiveResultsAvailable: true }), /may be negative.*Not evidence of profit/);
  assert.equal(predictiveNote({ predictiveResultsAvailable: false }), 'Predictive value not established.');
});

test('group selection toggles in the URL and preserves catalog filters', () => {
  const start = new URLSearchParams('q=rail&status=ready');
  const on = toggleEvidenceGroup(start, 'timing');
  assert.equal(on.toString(), 'q=rail&status=ready&evidence=timing');
  assert.equal(toggleEvidenceGroup(on, 'labels').get('evidence'), 'labels');
  assert.equal(toggleEvidenceGroup(on, 'timing').toString(), 'q=rail&status=ready');
  assert.equal(readEvidenceGroup(start), null);
  assert.equal(start.has('evidence'), false);
});
