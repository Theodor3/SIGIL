import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build } from "esbuild";
import { actionsFor, matches, readBoard } from "../src/lib/devBoard.ts";

const card = {
  id: "fixture-1", kind: "work", title: "Add units", owner: "UI-1",
  status: "claimed", scope: ["web/Graph.tsx"], revision: 2,
  history: [{ actor: "UI-0", at: "2026-12-20", action: "handoff", note: "Check rounding" }],
  note: "Review labels", updated_at: "2026-12-21",
};
const board = { version: 1, tasks: [card], archive: [], runs: [] };

test("only explicit, valid local snapshots open as files", () => {
  assert.deepEqual(readBoard(board).tasks, [card]);
  assert.throws(() => readBoard(board, true));
  assert.deepEqual(readBoard({ ...board, format: "sigil.dev-board" }, true).tasks, [card]);
  for (const invalid of [{ kind: "__proto__" }, { status: "all" }, { history: [null] },
    { scope: [42] }, { revision: 0.5 }, { title: {} }]) {
    assert.throws(() => readBoard({ ...board, tasks: [{ ...card, ...invalid }] }));
  }
  assert.throws(() => readBoard({ ...board, runs: [{ results: [{}] }] }));
  assert.throws(() => readBoard({ ...board, archive: [{}] }));
});

test("search finds past owners, handoffs, and scoped paths", () => {
  for (const term of ["ui-0", "UI-1", " RounDing ", "Graph.tsx", "fixture-1"]) {
    assert.ok(matches(card, term), term);
  }
  assert.equal(matches(card, "other"), false);
});

test("actions respect ownership, handoff, stuck and closed cards", () => {
  assert.deepEqual(actionsFor(card, "UI-2"), []);
  assert.deepEqual(actionsFor({ ...card, status: "queued", owner: "" }, "UI-2"), ["take"]);
  assert.deepEqual(actionsFor({ ...card, status: "done" }, "UI-1"), []);
  assert.deepEqual(actionsFor({ ...card, status: "blocked", stuck: true }, "UI-1"),
    ["resolve", "handoff", "done"]);
  assert.ok(actionsFor(card, "UI-1").includes("block"));
});

test("the initial board allows snapshot inspection but no writes before a successful read", async () => {
  const bundle = await build({
    absWorkingDir: fileURLToPath(new URL("../", import.meta.url)), entryPoints: ["src/pages/DevBoard.tsx"],
    jsx: "automatic", bundle: true, write: false, platform: "node", packages: "external",
    format: "cjs", outfile: "board-test.cjs",
  });
  const module = { exports: {} };
  const code = bundle.outputFiles.find(x => x.path.endsWith(".cjs")).text;
  new Function("module", "require", code)(module, createRequire(import.meta.url));
  const html = renderToStaticMarkup(createElement(module.exports.default));
  assert.match(html, /<h1>Dev Board<\/h1>/);
  assert.match(html, /Open snapshot/);
  assert.match(html, /<button[^>]*disabled[^>]*>\+ New card/);
  assert.doesNotMatch(html, /Save card/);
});
