// Offline adapter for Sigil's paired Yahoo {symbol}.json and {symbol}.receipt archives.
// No provider requests, application startup, database, key or broker dependencies.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkTape, MAX_TAPE_BYTES, MAX_TAPE_SYMBOLS } from '../../web/src/lib/equityTape.ts';
import { parseRankings } from '../../web/src/lib/savedRankings.ts';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const strictDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const validUtc = value => typeof value === 'string' && strictDay(value.slice(0, 10))
  && /T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?(Z|\+00:00)$/.test(value)
  && Number.isFinite(Date.parse(value));
function requireThat(condition, message) {
  if (!condition) throw Error(message);
}

function readBounded(path, maxBytes) {
  const stat = lstatSync(path);
  requireThat(stat.isFile() && stat.size > 0 && stat.size <= maxBytes, 'Expected a bounded regular file');
  return readFileSync(path);
}

// Never infer a roster from the files which happen to have complete data.
export function rosterFrom(document, runId) {
  let rows;
  if (document?.runs !== undefined) {
    const run = parseRankings(document).runs.find(item => item.run_id === runId);
    requireThat(run?.score_status === 'saved', 'Select a saved run with --run-id');
    rows = run.rows;
  } else {
    requireThat(runId === undefined, '--run-id applies only to a saved rankings export');
    if (Array.isArray(document)) rows = document;
    else {
      const tape = checkTape(document);
      requireThat(tape.omitted.length === 0, 'Use the original full roster for a tape with omissions');
      rows = tape.rows;
    }
  }
  requireThat(rows.length > 0 && rows.length <= MAX_TAPE_SYMBOLS, 'Roster must contain 1–' + MAX_TAPE_SYMBOLS + ' equities');
  const seen = new Set(['SPY']);
  return rows.map(row => {
    const { ticker, sector } = row ?? {};
    requireThat(typeof ticker === 'string' && /^[A-Z][A-Z0-9.-]{0,11}$/.test(ticker)
      && !/^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)/.test(ticker) && !seen.has(ticker),
    'Expected unique, safe US equity symbols excluding the SPY benchmark');
    requireThat(typeof sector === 'string' && sector.trim() && sector.length <= 60, 'Missing sector for ' + ticker);
    seen.add(ticker);
    return { ticker, sector };
  });
}

function receiptData(folder, symbol) {
  const base = join(folder, symbol);
  const rawFile = base + '.json';
  const receipt = base + '.receipt';
  const hasData = lstatSync(rawFile, { throwIfNoEntry: false });
  const hasReceipt = lstatSync(receipt, { throwIfNoEntry: false });
  if (!hasData && !hasReceipt) return null;
  requireThat(hasData && hasReceipt, symbol + ' has a partial receipt pair');
  return verifyReceipt(symbol, readBounded(rawFile, 1_500_000), JSON.parse(readBounded(receipt, 8_192)));
}

export function verifyReceipt(symbol, raw, { sourceUrl, receivedUtc, sha256, size }) {
  const baseUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/' + symbol + '?';
  requireThat(typeof sourceUrl === 'string' && sourceUrl.startsWith(baseUrl)
    && /^(?:range=2y|period1=\d{1,11}&period2=\d{1,11})&interval=1d$/.test(sourceUrl.slice(baseUrl.length))
    && size === raw.length && hash(raw) === sha256 && validUtc(receivedUtc),
  'Invalid source or receipt for ' + symbol);
  return { payload: JSON.parse(raw), source: { sourceUrl, receivedUtc, sha256 } };
}

export function readSeries(payload, symbol) {
  const { result, error } = payload?.chart ?? {};
  requireThat(error === null && Array.isArray(result) && result.length === 1, 'Expected one valid chart for ' + symbol);
  const { meta, timestamp, indicators } = result[0];
  requireThat(meta?.symbol === symbol && meta.currency === 'USD' && meta.dataGranularity === '1d'
    && meta.exchangeTimezoneName === 'America/New_York' && meta.instrumentType === (symbol === 'SPY' ? 'ETF' : 'EQUITY'),
  'Unexpected market metadata for ' + symbol);
  requireThat(indicators?.quote?.length === 1 && indicators.adjclose?.length === 1, 'Ambiguous prices for ' + symbol);
  const { close, volume } = indicators.quote[0];
  const adj = indicators.adjclose[0].adjclose;
  requireThat(Array.isArray(timestamp) && timestamp.length > 0
    && [close, volume, adj].every(values => Array.isArray(values) && values.length === timestamp.length),
  'Unaligned columns for ' + symbol);
  const series = new Map();
  let last = '';
  for (const [i, ts] of timestamp.entries()) {
    requireThat(Number.isSafeInteger(ts) && ts > 0 && ts < 1e11, 'Invalid timestamp for ' + symbol);
    const utc = new Date(ts * 1000);
    const date = utc.toISOString().slice(0, 10);
    requireThat(last < date && utc.getUTCDay() % 6 !== 0, 'Duplicate, out-of-order or weekend date for ' + symbol);
    series.set(date, { date, close: close[i], adj: adj[i], volume: volume[i] });
    last = date;
  }
  return series;
}

function complete(b) {
  return b && Number.isFinite(b.close) && b.close > 0 && Number.isFinite(b.adj) && b.adj > 0
    && Number.isSafeInteger(b.volume) && b.volume > 0;
}

export function buildTape({ raw, roster, asOf, runId, now = new Date().toISOString() }) {
  const rosterBytes = readBounded(roster, MAX_TAPE_BYTES);
  return assembleTape({ rosterBytes, asOf, runId, now }, symbol => receiptData(raw, symbol));
}

export function assembleTape({ rosterBytes, asOf, runId, now }, lookup) {
  requireThat(strictDay(asOf) && validUtc(now), 'Specify a valid ISO date and UTC build time');
  const members = rosterFrom(JSON.parse(rosterBytes), runId);
  const reference = lookup('SPY');
  requireThat(reference, 'Missing SPY calendar receipt');
  function checkClock(source, ticker) {
    requireThat(source.receivedUtc.slice(0, 10) > asOf && Date.parse(source.receivedUtc) <= Date.parse(now),
      'Invalid receipt time for ' + ticker);
  }
  checkClock(reference.source, 'SPY');
  const spy = readSeries(reference.payload, 'SPY');
  const days = [...spy.keys()].filter(d => d <= asOf).slice(-253);
  requireThat(days.length === 253 && days.at(-1) === asOf && days.every(d => complete(spy.get(d))),
    'SPY must include 253 complete sessions ending exactly on the requested date');

  const rows = [], omitted = [];
  for (const { ticker, sector } of members) {
    const data = lookup(ticker);
    if (!data) {
      omitted.push({ ticker, reason: 'No local receipt or data file' });
      continue;
    }
    checkClock(data.source, ticker);
    const series = readSeries(data.payload, ticker);
    const fault = days.find(d => !complete(series.get(d)));
    if (fault) {
      omitted.push({ ticker, reason: 'First incomplete bar ' + fault });
      continue;
    }
    const actual = [...series.keys()].filter(day => day >= days[0] && day <= asOf);
    requireThat(actual.length === days.length, ticker + ' includes dates outside the SPY calendar');
    rows.push({ ticker, sector, ...data.source, bars: days.map(d => series.get(d)) });
  }
  requireThat(rows.length, 'No complete stocks from the requested roster');
  const tape = checkTape({
    asOf, generatedUtc: now, rows, omitted, calendar: { symbol: 'SPY', ...reference.source },
    source: 'Retrospective daily USD Yahoo charts. SPY alignment does not prove exchange completeness.',
    rosterSha256: hash(rosterBytes), run_id: runId ?? null,
  });
  requireThat(Buffer.byteLength(JSON.stringify(tape)) <= MAX_TAPE_BYTES, 'Tape exceeds the browser import size limit');
  return tape;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    raw: { type: 'string' }, roster: { type: 'string' }, 'as-of': { type: 'string' },
    'run-id': { type: 'string' }, output: { type: 'string' },
  } });
  requireThat(values.raw && values.roster && values['as-of'],
    'Usage: node research/integration/build-tape.mjs --raw <dir> --roster <json> --as-of YYYY-MM-DD [--run-id <id>] [--output <new external JSON>]');
  const tape = buildTape({ raw: values.raw, roster: values.roster, asOf: values['as-of'], runId: values['run-id'] });
  if (values.output) {
    const repo = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
    const dir = realpathSync(dirname(resolve(values.output)));
    const rel = relative(repo, dir);
    requireThat((rel === '..' || rel.startsWith('..' + sep)) && /\.json$/i.test(values.output),
      'Write private tape JSON outside this checkout');
    writeFileSync(values.output, JSON.stringify(tape), { flag: 'wx' });
  }
  console.log(JSON.stringify({ asOf: tape.asOf, included: tape.rows.length, omitted: tape.omitted,
    firstDate: tape.rows[0].bars[0].date, totalBars: tape.rows.length * 253,
    rosterSha256: tape.rosterSha256, written: !!values.output }, null, 2));
}
