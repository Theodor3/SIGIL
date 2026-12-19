import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadModel, parseTable, simulate } from './model.mjs'

const model = loadModel()
const csv = readFileSync(new URL('../../api/research/data/bea_use_summary.csv', import.meta.url), 'utf8')
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-14, a + ' != ' + b)

test('pinned export has 71 matched industries and preserves quoted names', () => {
  assert.equal(model.industries.length, 71)
  assert.equal(model.industries[1].name, 'Forestry, fishing, and related activities')
  assert.equal(model.shares[0][2], 0)
  assert.equal(model.shares[0][1], 163 / 67211)
})

test('reject corrupt export, unknown values, duplicate rows and zero output', () => {
  for (const changed of [
    csv.replace('144746,163', '144746'),
    csv.replace('144746', '(D)'),
    csv.replace('113FF,"Forestry', '111CA,"Forestry'),
    csv.replace('572741', '0'),
    csv.replace('"Forestry', 'Forestry'),
  ]) assert.throws(() => parseTable(changed))
})

test('farm shock reaches food services through food manufacturing', () => {
  const row = simulate(model, '111CA', .1, .5).find(r => r.code === '722')
  close(row.direct, .1 * 8441 / 1279013)
  assert.equal(row.paths[0].code, '311FT')
  close(row.paths[0].value, .05 * 377534 / 1238463 * 122903 / 1279013)
  close(row.total, .0021328016710058326)
})

test('exclude source feedback, account for buyer self-use and stop after two edges', () => {
  const tiny = {
    industries: ['a', 'b', 'c'].map(code => ({ code, name: code })),
    shares: [[.5, .3, .1], [.2, 0, .4], [0, .2, .1]],
  }
  const [a, b, c] = simulate(tiny, 'a', -.2, .5)
  assert.equal(a.total, 0)
  assert.deepEqual(a.paths, [])
  close(b.total, -.06 - .002)
  close(c.direct, -.02)
  close(c.indirect, -.012 - .001)
  assert.deepEqual(c.paths.map(p => p.code), ['b', 'c'])
})

test('all 71 scenarios reconcile, reverse and scale with pass-through', () => {
  for (const {code} of model.industries) {
    const raw = simulate(model, code, .1, 0)
    const full = simulate(model, code, .1, 1)
    const reverse = simulate(model, code, -.1, .5)
    full.forEach((row, i) => {
      assert.equal(raw[i].paths.length, 0)
      close(raw[i].total, row.direct)
      close(reverse[i].total, -row.direct - row.indirect / 2)
      close(row.total, row.paths.reduce((sum,p) => sum + p.value, row.direct))
    })
  }
})

test('invalid inputs fail closed', () => {
  for (const args of [['T001', .1, .5], ['722', NaN, .5], ['722', -2, .5], ['722', .1, 1.1]])
    assert.throws(() => simulate(model, ...args), RangeError)
})
