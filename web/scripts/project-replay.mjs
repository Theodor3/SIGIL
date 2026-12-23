// Publish only derived study data. Original quotes and books stay on the workstation.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw Error('Pass the folder containing crossMarket.json and fedDepth.json.');
function read(name) {
  const bytes = readFileSync(join(dir, name));
  return [JSON.parse(bytes.toString('utf8')), createHash('sha256').update(bytes).digest('hex')];
}
const [market, marketHash] = read('crossMarket.json');
const [depth, depthHash] = read('fedDepth.json');
const { sources, positions, boundaryExclusions, windows, periods, cropEvents, skips, cropResults } = market;
const meetings = [...new Set(market.quotes.map(q => q.event))].map(event => {
  const rows = market.quotes.filter(q => q.event === event);
  return { event, total: rows.length, twoSided: rows.filter(q => q.twoSided).length,
    dayVolume: rows.reduce((sum, q) => sum + q.dayVolume, 0) };
});
const captures = depth.snapshots.map(({ startedUtc, rows }) => ({
  startedUtc, total: rows.length,
  sizes: [10, 100].map(requested => {
    const fills = rows.map(row => row.fills.find(f => f.requested === requested));
    const full = fills.filter(f => f.filled === requested);
    return { requested, full: full.length, atBest: full.filter(f => f.impactCents === 0).length };
  })
}));
const output = {
  sources, positions, boundaryExclusions, periods, cropEvents, skips, cropResults,
  windows: windows.map(({ decision, fxDate, trend, fx, both, entry, exit, CORN }) =>
    ({ decision, fxDate, trend, fx, both, entry, exit, CORN })),
  odds: { meetings, captures, marketHash, depthHash },
};
writeFileSync(new URL('../src/data/crossReplay.json', import.meta.url), JSON.stringify(output) + '\n');
