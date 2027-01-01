// Alternate complete standalone builds on identical generated libraries.
// node tests/performance.mjs --rounds=20 old=/path/to/server new=/path/to/server
// --sizes=10000,50000,100000  --boards=116,3000  --rich  --tags
// --idle=300 --sizes=100000 --boards=3000 --rounds=1
// --split-json times text decoding and JSON.parse separately. Keep these
// diagnostic runs separate from the usual native Response.json() timings.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFile, readFile, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { exe, result } from './fixture.mjs'
import { fixtures } from './performance-fixture.mjs'
import { measure } from './performance-browser.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sizes: { type: 'string' },
    rounds: { type: 'string', default: '20' },
    boards: { type: 'string' },
    idle: { type: 'string', default: '0' },
    rich: { type: 'boolean' },
    tags: { type: 'boolean' },
    'split-json': { type: 'boolean' },
    out: { type: 'string', default: path.join(result, 'performance-' + Date.now()) },
  },
})
const rounds = Number(values.rounds)
const idleSeconds = Number(values.idle)
const boards = values.boards ? values.boards.split(',').map(Number) : [0]
const sizes = (values.sizes ?? (values.boards ? '10000' : '10000,50000,100000')).split(',').map(Number)
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 100)
assert.ok(Number.isInteger(idleSeconds) && idleSeconds >= 0 && idleSeconds <= 3600)
assert.ok(sizes.every((n) => Number.isInteger(n) && n >= 10000 && n <= 100000))
assert.ok(boards.every((n) => n === 0 || n === 116 || n === 3000))

const builds = []
for (const spec of positionals.length ? positionals : ['local=' + exe('polka-server')]) {
  const match = spec.match(/^([\w.-]+)=(.+)$/)
  assert.ok(match, 'Expected a build name and a binary path joined by =')
  const [, name, file] = match
  assert.ok(!builds.some((build) => build.name === name), 'Duplicate build name')
  const binary = path.resolve(file)
  const sha256 = createHash('sha256')
    .update(await readFile(binary))
    .digest('hex')
  builds.push({ name, binary, sha256 })
}
const rich = !!values.rich
const tags = !!values.tags
const splitJSON = !!values['split-json']
const out = values.out
const about = {
  platform: os.platform(),
  arch: os.arch(),
  release: os.release(),
  processor: os.cpus()[0].model,
  ramGiB: os.totalmem() / 2 ** 30,
  node: process.version,
  start: new Date().toISOString(),
  builds: builds.map(({ name, sha256 }) => ({ name, sha256 })),
  rounds,
  sizes,
  boards,
  idleSeconds,
  rich,
  tags,
  splitJSON,
}
await mkdir(out, { recursive: true })
await writeFile(path.join(out, 'run.json'), JSON.stringify(about, null, 2) + '\n', { flag: 'wx' })
const digits = (n) => +n.toFixed(2)
function summary(samples) {
  const measures = {}
  for (const field of Object.keys(samples[0].stats)) {
    const data = samples.map((s) => s.stats[field]).sort((a, b) => a - b)
    assert.ok(data.every(Number.isFinite), field)
    const mid = Math.floor(data.length / 2)
    const p50 = data.length % 2 ? data[mid] : (data[mid - 1] + data[mid]) / 2
    measures[field] = { p50: digits(p50), p95: digits(data[Math.ceil(data.length * 0.95) - 1]) }
  }
  return measures
}
const summaries = []
for (const size of sizes) {
  for (const board of boards) {
    const options = { size, board, rich, tags, idleSeconds, splitJSON }
    const trial = await fixtures(builds, options)
    const samples = []
    for (let round = 1; round <= rounds; round++) {
      const order = round % 2 ? builds : [...builds].reverse()
      for (const { name, binary } of order) {
        const load = os.loadavg()[0]
        const data = await trial(binary, (db) => measure(db, options))
        const sample = { ...options, name, round, load, ...data }
        samples.push(sample)
        await appendFile(path.join(out, 'samples.jsonl'), JSON.stringify(sample) + '\n')
        const { openMs, boardOpenMs, searchMs } = data.stats
        console.log(
          size,
          board,
          round,
          name,
          'open',
          digits(openMs),
          board ? 'board' : 'search',
          digits(boardOpenMs ?? searchMs)
        )
      }
    }
    for (const { name } of builds) {
      const rows = samples.filter((s) => s.name === name)
      summaries.push({ size, board, name, rounds, chromium: rows[0].chromium, ...summary(rows) })
    }
    await writeFile(path.join(out, 'summary.json'), JSON.stringify(summaries, null, 2) + '\n')
  }
}
console.log('Measurements saved in', out)
