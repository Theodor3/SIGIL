import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { validateDynamics } from "../src/components/QuantTerminal/validation.ts"

const dates = Array.from({ length: 300 }, (_, i) =>
  new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10))
const run = (closes, horizon = 1, costBps = 0) =>
  validateDynamics(dates.slice(0, closes.length), closes, horizon, costBps)
const close = (x, y, tolerance = 1e-12) =>
  assert.ok(Math.abs(x - y) < tolerance, `Expected ${x} near ${y}`)

test("alternating ±log(1.1) has known volatility, cost-adjusted tails and Brier scores", () => {
  const result = run(Array.from({ length: 65 }, (_, i) => i % 2 ? 110 : 100), 1, 100)
  const [row] = result.rows
  assert.equal(result.n, 1)
  assert.equal(result.wins, 0)
  assert.equal(result.winRate, 0)
  assert.equal(result.coinBrier, 0.25)
  close(row.netReturn, -10 / 110 - 0.01)
  close(row.flat.vol, Math.log(1.1) * 16)
  close(row.ewma.vol, Math.log(1.1) * Math.sqrt(252))
  close(row.flat.probability, 0.43974631087971683, 8e-8)
  close(row.ewma.probability, 0.4395719574694277, 8e-8)
  close(row.flat.p05, -0.16008992028363664)
  close(row.flat.p95, 0.1557871246270886)
  close(row.ewma.p05, -0.1589746055385305)
  close(row.ewma.p95, 0.1544271854011801)
  close(result.flat.brier, 0.19337681793232056, 8e-8)
  close(result.ewma.brier, 0.19322350579350434, 8e-8)
  assert.equal(result.flat.coverage, 1)
  assert.equal(result.ewma.coverage, 1)
  assert.equal(result.regime, "Typical")
})

test("walk-forward origins use completed history and skip an unfinished last horizon", () => {
  const prices = Array.from({ length: 76 }, (_, i) => 100 + i % 5)
  const base = run(prices, 5)
  assert.deepEqual(base.rows.map(r => [r.date, r.endDate]), [
    [dates[63], dates[68]], [dates[68], dates[73]],
  ])
  const revised = run(prices.map((v, i) => i === 68 ? 200 : v), 5)
  for (const model of ["flat", "ewma"]) {
    assert.deepEqual(base.rows[0][model], revised.rows[0][model])
    assert.notDeepEqual(base.rows[1][model], revised.rows[1][model])
  }
  assert.equal(base.rows[0].pastProbability, revised.rows[0].pastProbability)
  assert.equal(base.rows[1].pastProbability, 10 / 21)
  assert.equal(revised.rows[1].pastProbability, 11 / 21)
  assert.equal(revised.rows[0].win, true)
  assert.equal(revised.rows[1].win, false)
  assert.equal(revised.winRate, 0.5)
  assert.equal(revised.flat.coverage, 0)
  close(revised.ewma.brier, ((1 - revised.rows[0].ewma.probability) ** 2 +
    revised.rows[1].ewma.probability ** 2) / 2)
  assert.deepEqual(run(prices.slice(0, 74), 5).rows, base.rows)
  assert.deepEqual(run(prices.concat(200, 75, 62), 5).rows.slice(0, 2), base.rows)
})

test("past-win forecast uses completed net wins and cumulative Brier gaps match both models", () => {
  const prices = [...Array(64).fill(100), 102, 105, 104, 105]
  const result = run(prices, 1, 100)
  const probabilities = [1/2, 11/21, 12/22, 12/23]
  assert.deepEqual(result.rows.map(r => r.win), [true, true, false, false])
  assert.deepEqual(result.rows.map(r => r.pastProbability), probabilities)
  close(result.pastBrier, (0.25 + (10/21)**2 + (12/22)**2 + (12/23)**2) / 4)
  for (const name of ["flat", "ewma"]) {
    let gap = 0
    result.rows.forEach((row, i) => {
      const outcome = i < 2 ? 1 : 0
      gap += (row[name].probability - outcome)**2 - (probabilities[i] - outcome)**2
      close(row.cumulativeLossGap[name], gap)
    })
    close(gap, (result[name].brier - result.pastBrier) * result.n)
  }
  const revised = run(prices.slice(0,-1).concat([120, 131]), 1, 100)
  assert.deepEqual(revised.rows.slice(0, 3), result.rows.slice(0, 3))
  assert.equal(revised.rows[3].pastProbability, result.rows[3].pastProbability)
  assert.equal(revised.rows[4].pastProbability, 13/24)
})

test("EQT explicitly uses SPY's separate 30-session sample and shows the losing Brier comparison", async () => {
  const bundle = await build({
    absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
    entryPoints: ["src/components/QuantTerminal/ValidationPanel.tsx"],
    // Effects do not run during server rendering. Browser tests cover the real inline worker.
    plugins: [{name:"inline-worker",setup(build) {
      build.onResolve({filter:/paths\.worker\?worker&inline$/},()=>({path:"worker",namespace:"stub"}))
      build.onLoad({filter:/.*/,namespace:"stub"},()=>({contents:"export default class {}"}))
    }}],
    bundle: true, write: false, platform: "node", format: "cjs", packages: "external",
    jsx: "automatic", loader: { ".css": "empty" },
  })
  const mod = { exports: {} }
  new Function("module", "require", bundle.outputFiles[0].text)(mod, createRequire(import.meta.url))
  const html = renderToStaticMarkup(createElement(mod.exports.default, {
    asset: { id: "EQT", ticker: "EQT", group: "Catalyst", closes: [48.57], dates: ["2025-04-22"] },
    sessions: 30, costBps: 10,
  }))
  assert.match(html, /Testing SPY separately from EQT/)
  assert.match(html, /55 of 81 profitable/)
  assert.match(html, /Past win rate<\/th><td>0\.2286/)
  assert.match(html, /63-session<\/th><td>0\.2579/)
  assert.match(html, /EWMA<\/th><td>0\.2576/)
  assert.match(html, /Below zero is better/)
  assert.match(html, /Exploratory results only/)
  assert.match(html, /63-session \+2\.3718 .* EWMA \+2\.3495/)
  assert.equal((html.match(/<polyline/g) ?? []).length, 2)
  assert.doesNotMatch(html, /NaN|undefined|Infinity/)
})

test("EWMA remembers a past shock after it rolls out of the short and long samples", () => {
  const prices = [...Array(63).fill(100), 110]
  const shock = run(prices)
  const weight = (1 - 0.94 ** 63) / (1 - 0.94)
  close(shock.ewmaVol, Math.log(1.1) * Math.sqrt(252 / weight))
  close(shock.vol63, Math.log(1.1) * Math.sqrt(252 / 63))
  close(shock.ratio, Math.sqrt(3))
  assert.equal(shock.regime, "Elevated")
  const calm = run(prices.concat(Array(21).fill(110)))
  assert.equal(calm.regime, "Subdued")
  assert.equal(calm.ratio, 0)
  const older = run(prices.concat(Array(63).fill(110)))
  assert.equal(older.vol63, 0)
  assert.equal(older.ratio, null)
  assert.ok(older.ewmaVol > 0 && older.ewmaVol < calm.ewmaVol)
})

test("zero variance has a point mass and exact break-even does not count as a win", () => {
  const prices = Array(65).fill(100)
  const unchanged = run(prices)
  assert.equal(unchanged.regime, "Unavailable")
  assert.equal(unchanged.wins, 0)
  for (const model of ["flat", "ewma"]) {
    assert.equal(unchanged.rows[0][model].probability, 0)
    assert.deepEqual(unchanged[model], { brier: 0, coverage: 1 })
  }
  prices[64] = 101
  const gross = run(prices)
  assert.equal(gross.wins, 1)
  assert.deepEqual(gross.flat, { brier: 1, coverage: 0 })
  const net = run(prices, 1, 100)
  assert.equal(net.wins, 0)
  assert.equal(net.rows[0].netReturn, 0)
  assert.equal(net.rows[0].flat.p05, -0.01)
  assert.equal(net.rows[0].flat.p95, -0.01)
})

test("insufficient observations never fabricate a score or completed forecast", () => {
  for (const n of [0, 1, 21, 22, 63, 64, 68]) {
    const result = run(Array(n).fill(100), 5)
    assert.deepEqual(result.rows, [])
    assert.equal(result.n, 0)
    assert.equal(result.winRate, null)
    assert.equal(result.coinBrier, null)
    assert.equal(result.pastBrier, null)
    assert.deepEqual(result.flat, { brier: null, coverage: null })
    assert.deepEqual(result.ewma, result.flat)
    assert.equal(result.vol21, n >= 22 ? 0 : null)
    assert.equal(result.vol63, n >= 64 ? 0 : null)
    assert.equal(result.ewmaVol, result.vol63)
  }
  assert.equal(run(Array(69).fill(100), 5).n, 1)
})

test("bad dates, closes, costs and horizons fail closed", () => {
  assert.throws(() => validateDynamics([], [1], 1))
  for (const pair of [["a", "a"], ["b", "a"], ["", "b"]])
    assert.throws(() => validateDynamics(pair, [1, 2], 1))
  for (const value of [NaN, Infinity, -1, 0]) assert.throws(() => run([value]))
  for (const horizon of [NaN, Infinity, -1, 0, 2.5]) assert.throws(() => run([], horizon))
  for (const cost of [NaN, Infinity, -1]) assert.throws(() => run([], 1, cost))
})
