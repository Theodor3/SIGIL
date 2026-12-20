import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Render the real page with a synthetic dashboard hook. No server or live data.
const bundle = await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
  entryPoints: ["src/pages/Overview.tsx"],
  jsx: "automatic",
  bundle: true,
  write: false,
  platform: "node",
  packages: "external",
  format: "cjs",
  outfile: "test.cjs",
  plugins: [{
    name: "synthetic-dashboard",
    setup(build) {
      build.onResolve({ filter: /^\.\.\/hooks\/useDashboard$/ }, () => ({ path: "dashboard", namespace: "fixture" }));
      build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
        contents: "export const useDashboard = (view) => { if (view !== 'overview') throw Error('Wrong view'); return {data: globalThis.overviewFixture, refetch() {}}; };",
      }));
    },
  }],
});
const mod = { exports: {} };
const require = createRequire(import.meta.url);
new Function("module", "require", bundle.outputFiles.find(file => file.path.endsWith(".cjs")).text)(mod, require);
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const render = ({ regime = {}, pipeline = {}, wholePage = false } = {}) => {
  globalThis.window = { location: { hostname: "localhost" } };
  globalThis.overviewFixture = {
    signals: [], top_ideas: [], recent_runs: [], view: "overview",
    regime: { regime_id: "risk_on", confidence: 0.5, exposure: 0.75, ...regime },
    pipeline: { run_id: "fixture", last_run: "2026-12-19T14:30:00Z", status: "completed", ...pipeline },
  };
  try {
    const html = renderToStaticMarkup(createElement(mod.exports.default));
    if (wholePage) return html;
    return html
      .match(/(<h2[^>]*>\s*Market Regime\s*<\/h2>[\s\S]*?)<div[^>]*>Indicators<\//)?.[1]
      ?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") ?? "";
  } finally {
    delete globalThis.window;
    delete globalThis.overviewFixture;
  }
};

test("fallback exposure is not a completed model decision", () => {
  const out = render({ pipeline: { run_id: null, last_run: null, status: "no_runs_yet" } });
  assert.match(out, /Market Regime/);
  assert.match(out, /Gross exposure: Unknown/);
  assert.match(out, /Confidence unavailable/);
  assert.doesNotMatch(out, /75%|50% confidence/);
});

test("nullable completed regime renders without fabricating zero confidence", () => {
  const out = render({ regime: { regime_id: null, confidence: null } });
  assert.match(out, /Regime unavailable/);
  assert.match(out, /Confidence unavailable/);
  assert.match(out, /Gross exposure: Unknown/);
  assert.doesNotMatch(out, /0% confidence/);
});

test("exposure keeps a backed zero and a normal backed percentage", () => {
  assert.match(render({ regime: { exposure: 0 } }), /Gross exposure: 0%/);
  assert.match(render(), /Gross exposure: 75%/);
  assert.match(render(), /50% confidence/);
});

test("out-of-range exposure and invalid run time are not displayed as percentages", () => {
  assert.match(render({ regime: { exposure: 1.5 } }), /Gross exposure: Unknown/);
  assert.match(render({ pipeline: { last_run: "not a timestamp" } }), /Gross exposure: Unknown/);
});

test("a newer running pipeline does not hide the saved completed regime", () => {
  assert.match(render({ pipeline: { status: "running" } }), /Gross exposure: 75%/);
});

test("unknown regime IDs and missing confidence are not labeled as model data", () => {
  assert.match(render({ regime: { regime_id: "unrecognized" } }), /Regime unavailable/);
  const out = render({ regime: { confidence: null } });
  assert.match(out, /Confidence unavailable/);
  assert.match(out, /Gross exposure: 75%/);
});

test("fallback tilts are hidden without removing independently saved history", () => {
  const regime = {
    factor_tilts: { fixture_growth: 1.25 },
    history: [{ date: "12/18", regime_id: "risk_off", confidence: 0.6 }],
  };
  const out = render({ regime, pipeline: { run_id: null, last_run: null }, wholePage: true });
  assert.match(out, /Factor tilts unavailable/);
  assert.doesNotMatch(out, /fixture_growth/);
  assert.match(out, /12\/18: risk_off \(60%\)/);
  assert.match(render({ regime, wholePage: true }), /fixture_growth/);
});
