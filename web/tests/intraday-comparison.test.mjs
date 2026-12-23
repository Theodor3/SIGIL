import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOpeningCSV, syntheticOpeningCSV, openingStudy } from '../src/lib/openingStudy.ts';
import { intradayComparison } from '../src/lib/intradayComparison.ts';

const asOf = Date.parse('2026-12-31T23:00:00Z');
const parse = (...rows) => parseOpeningCSV(['symbol,timestamp,open,high,low,close,volume', ...rows.flat()].join('\n'), asOf);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' vs ' + b);

function session(date, { symbol = 'FAKE', utc = '13:30', count = 390, five = 101, ten = 102, late = 100, close = 100 } = {}) {
  const start = Date.parse(date + 'T' + utc + ':00Z');
  return Array.from({ length: count }, (_, i) => {
    const stamp = new Date(start + i * 60000).toISOString();
    // Trap common timing mistakes. 10:00 bar closes at 10:01 and 15:29 is too early.
    const open = i === 359 ? 70 : i === 360 ? late : 100;
    const end = i === 4 ? five : i === 29 ? ten : i === 30 ? 55 : i === count - 1 ? close : 100;
    return [symbol, stamp, open, 160, 50, end, 100].join(',');
  });
}

test('Previous session to 10:00 includes overnight changes, same ticker and DST transition', () => {
  const friday = session('2025-03-07', { utc: '14:30', close: 110 });
  const monday = session('2025-03-10', { ten: 105, late: 110, close: 121 });
  const panel = parse(monday.reverse(), friday.reverse());
  const { pairs, short, noPrior, thirty, fiveLate, lastAfterUp, lastAfterFlatOrDown } = intradayComparison(panel, 10);
  assert.deepEqual([pairs.length, short, noPrior], [1, 0, 1]);
  const [p] = pairs;
  assert.deepEqual([p.day, p.priorDay, p.previousClose, p.tenClose, p.lateOpen, p.exit],
    ['2025-03-10', '2025-03-07', 110, 105, 110, 121]);
  assert.equal(p.buyThirty, false);
  assert.equal(p.buyFive, true);
  near(p.first, -5 / 110);
  near(p.last, .1);
  near(thirty.strategy, 0);
  near(thirty.always, .099);
  near(fiveLate.strategy, .099);
  assert.equal(lastAfterUp, null);
  near(lastAfterFlatOrDown, .1);
});

test('Same-date comparison with flat signals, skipped cash and one cost per deployed trade', () => {
  const panel = parse(
    session('2025-04-15'),
    session('2025-04-16', { five: 98, ten: 102, late: 100, close: 104 }),
    session('2025-04-17', { five: 103, ten: 104, late: 100, close: 98 }),
  );
  const { five, fiveLate, thirty, pairs, lastAfterUp, lastAfterFlatOrDown } = intradayComparison(panel, 25);
  assert.deepEqual(pairs.map(p => p.buyThirty), [true, false]);
  assert.deepEqual(pairs.map(p => p.buyFive), [false, true]);
  near(thirty.strategy, (.04 - .0025) / 2);
  near(thirty.always, .01 - .0025);
  near(thirty.gap, .0225 / 2);
  near(fiveLate.strategy, (-.02 - .0025) / 2);
  near(fiveLate.always, thirty.always);
  near(five.strategy, fiveLate.strategy);
  near(lastAfterUp, .04);
  near(lastAfterFlatOrDown, -.02);
  assert.throws(() => intradayComparison(panel, -10), /cost/);
});

test('No stale closes across gaps, incomplete days, other symbols or a shortened session', () => {
  const first = session('2025-06-30');
  const next = session('2025-07-01');
  const third = session('2025-07-02');
  for (const panel of [
    parse(first, third),
    parse(first, next.slice(1), third),
    parse(first, session('2025-07-01', { symbol: 'OTHER' }), third),
  ]) {
    const result = intradayComparison(panel, 10);
    assert.equal(result.pairs.length, 0);
    assert.equal(result.thirty.strategy, null);
    assert.equal(result.thirty.always, null);
    assert.equal(result.thirty.gap, null);
  }
  const afterHoliday = parse(third, session('2025-07-03', { count: 210 }), session('2025-07-07'), session('2025-07-08'));
  const result = intradayComparison(afterHoliday, 10);
  assert.equal(result.short, 1);
  assert.equal(result.noPrior, 2);
  assert.deepEqual(result.pairs.map(p => p.day), ['2025-07-08']);
  assert.equal(openingStudy(afterHoliday, 10).matched.count, 4);
});

test('True holiday counts as a calendar break and the full six-day example retains five matched pairs', () => {
  const result = intradayComparison(parse(session('2025-04-17'), session('2025-04-21')), 10);
  assert.equal(result.pairs[0].priorDay, '2025-04-17'); // Good Friday plus weekend.
  const sample = parseOpeningCSV(syntheticOpeningCSV(), asOf);
  assert.equal(intradayComparison(sample, 10).pairs.length, 5);
  assert.equal(openingStudy(sample, 10).matched.count, 6);
});
