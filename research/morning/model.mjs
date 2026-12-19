import { readFileSync } from 'node:fs'

// This pinned export has one physical line per record. Reject drift in its
// schema rather than silently including totals or treating unknowns as zero.
function fields(line) {
  const cells = []
  const token = /(?:"((?:[^"]|"")*)"|([^",]*))(?:,|$)/y
  for (;;) {
    const match = token.exec(line)
    if (!match) throw new Error('Malformed BEA record')
    cells.push(match[1]?.replaceAll('""', '"') ?? match[2])
    if (!match[0].endsWith(',')) return cells
  }
}

export function parseTable(csv) {
  const lines = csv.trim().split(/\r?\n/)
  const start = lines.findIndex(line => line.startsWith(',Commodities/Industries,'))
  if (start < 0) throw new Error('Missing BEA header')
  const [header, names, ...records] = lines.slice(start).map(fields)
  const end = header.indexOf('T001')
  const codes = header.slice(2, end)
  if (end !== 73 || new Set(codes).size !== codes.length ||
      codes.some(code => !/^[A-Z0-9]+$/.test(code)) || names?.[1] !== 'Name' ||
      [names, ...records].some(row => row.length !== header.length))
    throw new Error('Unexpected BEA layout')

  const rows = new Map(records.map(row => [row[0], row]))
  if (rows.size !== records.length || rows.get('T018')?.[1] !== 'Total industry output (basic prices)')
    throw new Error('Duplicate row or missing output')
  const industries = codes.map((code, i) => {
    const name = names[i + 2]
    if (!name || !rows.has(code)) throw new Error('Missing industry ' + code)
    return { code, name }
  })
  function amount(code, i) {
    const cell = rows.get(code)[i + 2]
    if (cell === '---' && code !== 'T018') return 0
    if (!/^\d+$/.test(cell) || !Number.isSafeInteger(+cell) || (code === 'T018' && +cell === 0))
      throw new Error('Invalid amount for ' + code + ' / ' + codes[i])
    return +cell
  }
  const output = codes.map((_, i) => amount('T018', i))
  const shares = codes.map(code => output.map((value, i) => amount(code, i) / value))
  return { industries, shares }
}

export function loadModel() {
  return parseTable(readFileSync(new URL('../../api/research/data/bea_use_summary.csv', import.meta.url), 'utf8'))
}

// Fractions of baseline output. Treat each commodity as supplied by its
// same-code industry. Only intermediaries pass on costs. Hold the initial
// price shock fixed so source self-use cannot amplify it a second time.
export function simulate({ industries, shares }, code, shock, pass) {
  const source = industries.findIndex(industry => industry.code === code)
  if (source < 0 || !Number.isFinite(shock) || shock < -1 ||
      !Number.isFinite(pass) || pass < 0 || pass > 1) throw new RangeError('Invalid scenario')
  const first = shares[source].map((weight, i) => i === source ? 0 : shock * weight || 0)
  return industries.map((industry, buyer) => {
    const direct = first[buyer]
    const paths = []
    if (buyer !== source) {
      first.forEach((impact, via) => {
        const value = impact * pass * shares[via][buyer]
        if (value) paths.push({ code: industries[via].code, value })
      })
    }
    paths.sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
    const indirect = paths.reduce((sum, path) => sum + path.value, 0)
    return { ...industry, direct, indirect, total: direct + indirect, paths }
  })
}
