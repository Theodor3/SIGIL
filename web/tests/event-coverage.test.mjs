import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const tape = require("../src/data/crossReplay.json");
const source = readFileSync(new URL("../src/pages/Replay.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  fileName: "Replay.tsx",
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});

// Only render the public summary. Neither file selection nor the dashboard is needed.
function render(archive) {
  const exports = {};
  new Function("exports", "require", outputText)(exports, id => {
    if (id === "../data/crossReplay.json") return { default: archive };
    if (id.startsWith(".")) return {};
    return require(id);
  });
  return renderToStaticMarkup(createElement(exports.Odds));
}

test("coverage counts include empty meetings before any private books are loaded", () => {
  const html = render(tape);
  assert.match(html, /36 of 100 thresholds showed both sides/);
  assert.equal(tape.odds.meetings.length, 7);
  for (const { event, total, twoSided } of tape.odds.meetings) {
    assert.ok(html.includes(event + ", " + twoSided + " of " + total + " thresholds two-sided"));
  }
  assert.match(html, /KXFED-27SEP, 0 of 4 thresholds two-sided/);
  assert.ok(html.indexOf("KXFED-27SEP") < html.indexOf('type="file"'));
  assert.match(html, /Separate order book snapshots/);
  assert.doesNotMatch(html, /NaN|Infinity|Fully fillable/);
});

test("receipt and capture timestamps convert offsets before displaying UTC", () => {
  const archive = structuredClone(tape);
  archive.sources["kalshi.json"].received = "2026-12-22T01:05:02.123456+04:00";
  archive.odds.captures[0].startedUtc = "2026-12-22T23:45:00-05:00";
  const html = render(archive);
  assert.match(html, /received 2026-12-21 21:05:02 UTC/);
  assert.match(html, /Capture began 2026-12-23 04:45:00 UTC/);
  archive.sources["kalshi.json"].received = "2026-12-22T01:05:02";
  assert.match(render(archive), /received Unknown/);
});
