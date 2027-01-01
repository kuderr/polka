// Run against a temporary library and loopback only. --load adds contention,
// delta correctness and generous CI guardrails, not a hardware performance claim.
import { launchBrowser, pasteText } from './browser.mjs'
import { start, fresh, wait, result } from './fixture.mjs'
import { filterItems } from '../src/model.ts'
import { send as clip } from '../extension/bridge.js'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const covers = process.argv.includes('--covers')
const longNotes = process.argv.includes('--long-notes')
const large = process.argv.includes('--large')
const stressed = large || process.argv.includes('--load')
assert.ok(!covers || !stressed, 'Run the ZIP/load profile separately from --covers')
assert.ok(!longNotes || covers, 'Use --long-notes with --covers')
const pictures = covers ? await import('./benchmark-covers.mjs') : undefined
let server = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1250, height: 840 },
  reducedMotion: covers ? 'no-preference' : 'reduce',
  deviceScaleFactor: 1,
})
page.setDefaultTimeout(15000)
const total = large ? 100000 : Number(process.env.POLKA_BENCH_ITEMS || 10000)
const measure = async (f) => {
  const t = performance.now()
  await f()
  return +(performance.now() - t).toFixed(1)
}
const median = (samples) => {
  const values = samples.slice().sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return values.length % 2 ? values[middle] : Math.round((values[middle - 1] + values[middle]) * 5) / 10
}
const sample = (i) => ({
  title: 'Урок ' + i + ' · ' + ['Blueprints', 'Материалы', 'Интерфейс', 'Проекты'][i % 4],
  url: (covers ? 'https://example.test/lesson/' : 'https://example.org/lesson/') + i,
  body:
    'Повторить задание ' +
    i +
    ' и проверить отражение на мокром асфальте. Берём проект без стартового контента и настраиваем камеру. ' +
    (i === 8374 ? 'ориентир' : ''),
})
const bench = { items: total }
try {
  assert.ok(
    Number.isInteger(total) && total >= 10000 && total <= 100000,
    'Use 10,000 to 100,000 synthetic items'
  )
  await server.rpc('previews', { done: false })
  const collection = Array.from({ length: total }, (_, i) => sample(i))
  const folder = (await server.rpc('folder', { name: 'Программа' })).id
  const write = async (items) => {
    const r = await server.rpc('add', { items, folder })
    assert.equal(r.count, items.length)
  }
  const turns = []
  for (let i = 0; i < 100; i += 10) turns.push(await measure(() => write(collection.slice(i, i + 10))))
  bench.add10Ms = median(turns)
  const batches = []
  for (let i = 100; i < total; i += 500)
    batches.push(await measure(() => write(collection.slice(i, i + 500))))
  bench.add500Ms = median(batches)
  if (covers) {
    server = await pictures.coverLibrary(server, total, longNotes)
    bench.chromium = browser.version()
    bench.longNotes = longNotes ? Math.floor(total / 10) : 0
  }
  let library
  bench.stateMs = await measure(async () => {
    library = await server.rpc('state', { incremental: true })
  })
  assert.equal(library.items.length, total)
  if (covers) assert.equal(library.previews, true)
  bench.stateBytes = Buffer.byteLength(JSON.stringify(library))
  const queries = []
  for (let i = 0; i < 15; i++)
    queries.push(
      await measure(() => {
        const hits = filterItems(
          library.items,
          longNotes ? 'ориентир' : 'отражение ориентир',
          library.folders
        )
        assert.equal(hits.length, 1)
        assert.equal(hits[0].title, sample(8374).title)
      })
    )
  bench.firstSearchMs = queries.shift()
  bench.searchMatchingMs = median(queries)
  let visible
  bench.openToFirstCardMs = await measure(async () => {
    await page.goto(server.url)
    // Locator retries back off in large steps. Sample the live viewport on
    // animation frames instead and allow the first visible card to paint.
    await page.waitForFunction(() => {
      const first = document.querySelector('.material')
      if (!first) return false
      const box = first.getBoundingClientRect()
      return (
        box.width > 0 &&
        box.bottom > 0 &&
        box.top < innerHeight &&
        getComputedStyle(first).visibility === 'visible'
      )
    })
    if (covers) visible = pictures.visibleCovers(page)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    )
  })
  if (covers) Object.assign(bench, await visible)
  bench.cardsInDOM = await page.locator('.material').count()
  assert.ok(bench.cardsInDOM < 200)
  await page.keyboard.press('ControlOrMeta+k')
  const q = page.locator('.quick-search input')
  await q.waitFor()
  const paint = async () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  const settle = () =>
    page.evaluate(() =>
      Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect?.target?.matches('.material,.mat-exit'))
          .map((a) => a.finished)
      ).then(() => undefined)
    )
  const delay = []
  for (let i = 0; i < 6; i++) {
    await q.fill('')
    await paint()
    delay.push(
      await measure(async () => {
        await q.fill('оРиЕнТиР')
        await page.getByRole('button', { name: sample(8374).title, exact: true }).waitFor()
        if (longNotes)
          await page.waitForFunction(
            () =>
              !document.querySelector('.quick-search[aria-busy="true"]') &&
              document.querySelectorAll('article[data-itemid]').length === 1
          )
        await paint()
      })
    )
    if (covers && i === 0) await settle()
  }
  bench.searchEndToEndMs = median(delay)
  bench.firstQueryEndToEndMs = delay[0]
  bench.repeatSearchEndToEndMs = median(delay.slice(1))
  await page.keyboard.press('Escape')
  await paint()
  if (covers) await settle()
  const updates = []
  for (let i = 0; i < 5; i++) {
    updates.push(
      await measure(async () => {
        await pasteText(page, 'Быстрая заметка ' + i)
        await page.getByRole('button', { name: 'Быстрая заметка ' + i, exact: true }).waitFor()
        await paint()
      })
    )
    if (covers && i === 0) await settle()
  }
  bench.newNoteEndToEndMs = median(updates)
  const delta = async (since) => server.rpc('state', { incremental: true, since, instance: library.instance })
  const notes = await delta(library.rev)
  assert.equal(notes.delta, true)
  assert.equal(notes.items.length, 5, 'A small edit must not refetch the whole library')
  bench.fiveNoteBytes = Buffer.byteLength(JSON.stringify(notes))
  assert.ok(bench.fiveNoteBytes < 32768)
  assert.deepEqual(await delta(notes.rev), { rev: notes.rev })
  if (stressed) {
    await contention(server, folder, delta, notes.rev, bench)
    // The extension writes through its own scoped connection. Measure the
    // foreground window receiving the new cards without reloading or refocusing.
    const remote = []
    const batch = 40
    for (let i = 0; i < 5; i++) {
      const items = Array.from({ length: batch }, (_, j) => ({
        title: 'Clip ' + i + '-' + j,
        url: 'https://example.test/clip/' + i + '/' + j,
      }))
      remote.push(
        await measure(async () => {
          assert.equal((await clip(items, server)).count, batch)
          await page.waitForFunction(
            (title) => Array.from(document.querySelectorAll('.material-body')).some((b) => b.title === title),
            items[batch - 1].title
          )
          await paint()
        })
      )
    }
    bench.clipAdds = batch * remote.length
    bench.clipToScreenMs = median(remote)
  }
  const expected = total + 5 + (bench.concurrentAdds || 0) + (bench.clipAdds || 0)
  const before = await server.rpc('state')
  assert.equal(before.items.length, expected)
  if (stressed) await checkArchive(before)
  const filename = covers
    ? longNotes
      ? 'benchmark-long-notes'
      : 'benchmark-covers'
    : large
      ? 'benchmark-large'
      : stressed
        ? 'benchmark-load'
        : 'benchmark'
  await fs.writeFile(path.join(result, filename + '.json'), JSON.stringify(bench, null, 2) + '\n')
  console.log(JSON.stringify(bench))
  if (stressed) await report(bench, filename)
} finally {
  await browser.close()
  await server.stop()
}

// Import the app's own ZIP. Its catalog is newest-first, so this also
// covers the cost of rebuilding the SQLite tables in a fresh profile.
async function checkArchive(before) {
  let archive
  bench.backupMs = await measure(async () => {
    const response = await fetch(server.base + '/api/backup', {
      headers: { Authorization: 'Bearer ' + server.key },
    })
    assert.equal(response.status, 200)
    archive = await response.arrayBuffer()
  })
  const copy = await start(await fresh())
  try {
    bench.restoreMs = await measure(async () => {
      const response = await fetch(copy.base + '/api/restore', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + copy.key },
        body: archive,
      })
      assert.equal(response.status, 200)
      assert.equal((await response.json()).count, before.items.length)
    })
    const after = await copy.rpc('state')
    assert.deepEqual(after.folders, before.folders)
    assert.equal(after.items.length, before.items.length)
    for (const [index, item] of before.items.entries()) {
      assert.deepEqual(after.items[index], item, 'Restored card at index ' + index)
    }
  } finally {
    await copy.stop()
  }
}

async function contention(server, folder, delta, rev, bench) {
  const workers = 8
  const rounds = 10
  const batch = 25
  const writes = []
  const ids = new Set()
  let current = rev
  const received = new Set()
  const poll = async () => {
    const d = await delta(current)
    if (d.rev === current) return
    assert.ok(d.rev > current && d.delta, 'A second client must receive incremental updates')
    current = d.rev
    for (const item of d.items) {
      assert.ok(!received.has(item.id), 'A card appeared twice in the stream')
      received.add(item.id)
    }
  }
  bench.writers = workers
  bench.concurrentMs = await measure(async () => {
    // Each wave includes the same URL in eight transactions. Exactly one
    // transaction may create that link. The other seven must see a duplicate.
    for (let n = 0; n < rounds; n++) {
      const group = Array.from({ length: workers }, (_, i) => async () => {
        const items = Array.from({ length: batch }, (_, j) => ({
          body: 'Window ' + i + ' · ' + n + ' · ' + j,
        }))
        items.push({ url: 'https://example.test/common/' + n })
        let r
        writes.push(
          await measure(async () => {
            r = await server.rpc('add', { items, folder })
          })
        )
        assert.equal(r.count + r.duplicates.length, batch + 1)
        assert.ok(r.ids.length === batch || r.ids.length === batch + 1)
        for (const id of r.ids) ids.add(id)
        return r
      })
      const results = await Promise.all([...group.map((fn) => fn()), poll()])
      results.pop()
      const duplicates = results.flatMap((r) => r.duplicates)
      assert.equal(duplicates.length, workers - 1)
      assert.equal(new Set(duplicates).size, 1)
      assert.ok(ids.has(duplicates[0]))
    }
    await poll()
  })
  bench.writeP95Ms = writes.sort((a, b) => a - b)[Math.ceil(writes.length * 0.95) - 1]
  bench.concurrentAdds = ids.size
  assert.equal(ids.size, rounds * (batch * workers + 1))
  assert.deepEqual(received, ids)
  const quick = await server.rpc('navigation', { incremental: true })
  assert.equal(quick.items.length, 0)
  bench.navigationBytes = Buffer.byteLength(JSON.stringify(quick))
  assert.ok(bench.navigationBytes < 16384)
  // This invalid entry is deliberately second. The first insert must roll
  // back without becoming visible in the incremental stream or full state.
  await assert.rejects(
    server.rpc('add', { folder, items: [{ body: 'rollback check' }, {}] }),
    /Напишите текст/
  )
  assert.deepEqual(await delta(current), { rev: current })
  assert.ok(
    (await server.rpc('state', { since: current, instance: 'another-process', incremental: true })).items
      .length > bench.concurrentAdds,
    'After an instance change, the second client must receive a full snapshot'
  )
}

async function report(bench, filename) {
  const scale = bench.items / 10000
  // Shared VMs and ASAN/debug hosts can vary substantially. Fail on clear
  // regressions, keep the raw numbers for smaller changes in either direction.
  const metrics = [
    ['add10Ms', 'Add 10 cards · median', 250],
    ['add500Ms', 'Add 500 cards · median', 2000],
    ['stateMs', 'Full snapshot', Math.min(8000, 3000 * scale)],
    ['openToFirstCardMs', 'Open to first card', Math.min(12000, 5000 * scale)],
    ['firstSearchMs', 'First in-memory search', 500 * scale],
    ['searchMatchingMs', 'Repeated in-memory search · median', 125 * scale],
    ['searchEndToEndMs', 'Search through two animation frames · median', 500 * scale],
    ['newNoteEndToEndMs', 'Paste to painted note · median', 750 * scale],
    ['clipToScreenMs', '40 extension cards to screen · median', 2000 * scale],
    ['writeP95Ms', 'Eight simultaneous writers · p95 per batch', 1500],
    ['concurrentMs', 'All concurrent writes and delta checks', 20000],
    ['backupMs', 'Download a ZIP after all writes', 5000 * scale],
    ['restoreMs', 'Restore the ZIP into an empty profile', Math.min(20000, 5000 * scale)],
  ]
  const rows = metrics.map(([key, label, limit]) => '| ' + label + ' | ' + bench[key] + ' | ' + limit + ' |')
  const md = [
    '## Polka load check · ' + bench.items + ' cards',
    '',
    bench.items +
      ' generated cards · ' +
      bench.cardsInDOM +
      ' initial cards in the DOM · ' +
      bench.concurrentAdds +
      ' new cards from ' +
      bench.writers +
      ' writers and one reader · ' +
      bench.clipAdds +
      ' extension cards.',
    '',
    '| Scenario | ms | CI limit (ms) |',
    '| --- | ---: | ---: |',
    ...rows,
    '',
    'Snapshot ' +
      bench.stateBytes +
      ' bytes · five-note delta ' +
      bench.fiveNoteBytes +
      ' bytes · quick-capture navigation ' +
      bench.navigationBytes +
      ' bytes.',
    '',
    'The limits flag large regressions. Hosted-runner timings vary.',
    '',
  ].join('\n')
  await fs.writeFile(path.join(result, filename + '.md'), md)
  if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, md)
  const failures = metrics.filter(([key, , limit]) => !(bench[key] <= limit))
  assert.equal(
    failures.length,
    0,
    failures.map(([key, label, limit]) => label + ' ' + bench[key] + ' ms > ' + limit + ' ms').join(', ')
  )
}
