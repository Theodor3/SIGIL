// Offline tests use Node >= 22.18. Set SIGIL_ATLAS_OUTPUT to test a fresh archive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(process.env.SIGIL_WEB_ROOT || join(here, '../../web'));
const paths = join(process.env.SIGIL_MAP_COMPONENT || join(web,'src/components/PlantingMap'), 'paths.json');
const geo = JSON.parse(readFileSync(paths));
const { cornPlanting: report } = await import(pathToFileURL(join(web,'src/data/cornPlanting.ts')).href);
const dataFile = join(web, 'public/research/corn-planting/data.json');
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const archiveDir = process.env.SIGIL_ATLAS_OUTPUT;

test('All USDA observations have state codes, unique coordinates and consistent gaps', () => {
  assert.deepEqual(report, JSON.parse(readFileSync(dataFile)));
  assert.equal(report.observation,'2024-05-12');
  assert.equal(geo.states.length,48);
  assert.equal(new Set(geo.states.map(s => s.code)).size,48);
  assert.equal(report.rows.length,18);
  const areas = geo.states.filter(s => s.x || s.y);
  assert.deepEqual(areas.map(s=>s.state).sort(),report.rows.map(r=>r.state).sort());
  assert.equal(new Set(areas.map(s => [s.x,s.y].join())).size,18);
  for (const area of areas) {
    assert.ok(area.x>0 && area.x<geo.width && area.y>0 && area.y<geo.height);
    assert.match(area.path,/^M[0-9MZ,. -]+Z$/);
    const r = report.rows.find(r => r.state === area.state);
    assert.equal(r.gap,r.current-r.average);
    assert.equal(r.change,r.current-r.priorWeek);
  }
  assert.deepEqual([Math.min(...report.rows.map(r=>r.gap)),Math.max(...report.rows.map(r=>r.gap))],[-14,12]);
});

test('PMTiles v3 header and metadata agree with the SVG and original USDA report', {skip:!archiveDir}, () => {
  const pm = join(archiveDir,'planting.pmtiles');
  const receipt = JSON.parse(readFileSync(join(archiveDir,'receipt.json')));
  const raw = readFileSync(pm);
  assert.equal(sha(pm),receipt.sha256);
  assert.equal(sha(paths),receipt.paths_sha256);
  assert.equal(raw.toString('ascii',0,7),'PMTiles');
  assert.equal(raw[7],3);
  const u64 = i=>Number(raw.readBigUInt64LE(i));
  assert.equal(u64(72),54);
  assert.deepEqual([...raw.subarray(97,102)],[2,1,2,2,6]); // gzip directory, raw PNG, zoom 2–6
  const metadata = JSON.parse(gunzipSync(raw.subarray(u64(24),u64(24)+u64(32))));
  assert.deepEqual(metadata,receipt.metadata);
  assert.equal(metadata.source_sha256,sha(dataFile));
  assert.equal(metadata.report_date,report.reportDate);
  assert.deepEqual(metadata.colors,geo.colors);
  assert.deepEqual(metadata.states,Object.fromEntries(report.rows.map(r => [
    geo.states.find(s => s.state === r.state).code,r.gap
  ])));
});
