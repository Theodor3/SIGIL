import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { challenge } from "../src/components/QuantTerminal/challenge.ts";
import { competitors, forecastGap } from "../src/components/QuantTerminal/gap.ts";

const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `Expected ${x} near ${y}`);
const dates = Array.from({length:400}, (_, i) => new Date(Date.UTC(2020, 0, i+1)).toISOString().slice(0, 10));
const point = x => ({p05:x, p50:x, p95:x});
function fixture(n = 25) {
  // Point predictions against a zero outcome have mean pinball = half |x|.
  const rows = Array.from({length:n}, (_, i) => ({
    startIndex:252 + 5*i, date:dates[252 + 5*i], endDate:dates[257 + 5*i], actual:0,
    predictions:{
      historical:point(0),
      ...Object.fromEntries(competitors.map((k,j) => [k,point(7*((i+1)*(j+3)%13)/5000)])),
    },
  }));
  return { rows, skipped:0, available:n, required:258 };
}

test("per-window loss differences have the same sign and scale as the challenge table", () => {
  const prices = dates.map((_, i) => 100 + .02*i + Math.sin(i/5));
  const result = challenge(dates, prices, 5);
  const snapshot = structuredClone(result);
  const gaps = forecastGap(result);
  assert.equal(gaps.status, "ok");
  assert.equal(gaps.reference, "historical");
  assert.equal(gaps.n, 29);
  assert.deepEqual(competitors, ["flat","gbm","ou","heston","merton"]);
  for (const key of competitors) {
    const g = gaps.gaps[key];
    close(g.meanBps, result.scores[key].pinballBps - result.scores.historical.pinballBps);
    close(g.upperBps - g.meanBps, gaps.radiusBps);
    close(g.meanBps - g.lowerBps, gaps.radiusBps);
    assert.equal(g.pairedBps.length, gaps.n);
  }
  assert.deepEqual(forecastGap(result), gaps);
  assert.deepEqual(result, snapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(gaps)), gaps);
});

test("all five comparisons share each circular draw, including a partial final block", () => {
  const g = forecastGap(fixture(25));
  assert.equal(g.status, "ok");
  assert.equal(g.blockLength, 3);
  assert.equal(g.draws, 4000);
  assert.equal(g.seed, 20261229);
  // Reference calculation from integer loss columns. Draw nine starts per
  // replicate, wrap, truncate to 25, take the 3800th ordered maximum.
  close(g.radiusBps, 9.52);
  for (const key of competitors) {
    close(g.gaps[key].meanBps, 43.68);
    close(g.gaps[key].lowerBps, 34.16);
    close(g.gaps[key].upperBps, 53.2);
  }
  assert.equal(forecastGap(fixture(24)).status, "ok");
});

test("shared draws preserve perfectly correlated errors across alternatives", () => {
  const result = fixture();
  for (const row of result.rows) {
    for (const k of competitors) row.predictions[k] = row.predictions.gbm;
  }
  const same = forecastGap(result);
  for (const row of result.rows) {
    for (const k of competitors) if (k !== "gbm") row.predictions[k] = point(0);
  }
  close(forecastGap(result).radiusBps, same.radiusBps);
});

test("negative means lower loss, and the historical forecast is paired at each origin", () => {
  const result = fixture();
  for (const [i,row] of result.rows.entries()) {
    row.actual = i % 2 ? -.04 : .06;
    row.predictions.heston = point(row.actual);
    row.predictions.historical = { p05:-.05, p50:0, p95:.05 };
  }
  const g = forecastGap(result).gaps.heston;
  close(g.pairedBps[0], -10_000*(.05*.11 + .5*.06 + .95*.01)/3);
  close(g.pairedBps[1], -10_000*(.05*.01 + .5*.04 + .05*.09)/3);
  assert.ok(g.meanBps < 0);
});

test("short, skipped, noncontiguous and constant samples never receive bands", () => {
  const empty = forecastGap(fixture(0));
  assert.equal(empty.gaps.ou.meanBps, null);
  const gap = fixture(), jump = fixture(), constant = fixture();
  gap.rows[11].date = "2023-01-01";
  jump.rows[15].startIndex++;
  for (const row of constant.rows) for (const k of competitors) row.predictions[k] = point(.02);
  for (const [input, reason] of [
    [fixture(23), "short"], [{...fixture(), skipped:1}, "skipped"], [gap,"gapped"],
    [jump,"gapped"], [constant,"degenerate"],
  ]) {
    const output = forecastGap(input);
    assert.equal(output.status, reason);
    assert.equal(output.radiusBps, null);
    for (const g of Object.values(output.gaps)) {
      assert.equal(g.upperBps, null);
      assert.equal(g.lowerBps, null);
      assert.ok(Number.isFinite(g.meanBps));
    }
  }
});

test("reject incomplete outcomes and crossing quantiles", () => {
  const a = fixture(), b = fixture();
  a.rows[0].actual = NaN;
  b.rows[0].predictions.ou.p95 = -1;
  assert.throws(() => forecastGap(a), RangeError);
  assert.throws(() => forecastGap(b), RangeError);
});

test("panel names both sides, respects focus and discloses a withheld band", async () => {
  const bundle = await build({
    entryPoints:[fileURLToPath(new URL("../src/components/QuantTerminal/ForecastGap.tsx",import.meta.url))],
    platform:"node", format:"cjs", jsx:"automatic", external:["react","react/jsx-runtime"],
    bundle:true, loader:{".css":"empty"}, write:false,
  });
  const mod = { exports:{} };
  new Function("require","module","exports",bundle.outputFiles[0].text)(createRequire(import.meta.url), mod, mod.exports);
  const render = props => renderToStaticMarkup(createElement(mod.exports.default,props));
  const html = render({ result:fixture(), focus:"historical" });
  assert.match(html, /Heston minus history/);
  assert.equal((html.match(/role="listitem"/g)||[]).length, 5);
  assert.match(render({ result:fixture(), focus:"ou" }), /Log OU minus history/);
  const short = render({ result:fixture(10) });
  assert.match(short, /at least 24 consecutive/);
  assert.doesNotMatch(short, /simultaneous bands/);
});
