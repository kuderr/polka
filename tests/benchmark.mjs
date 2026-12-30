// Relative performance smoke test. Never touches the normal profile or public network.
import { chromium } from 'playwright-core'
import { start, fresh, wait, result } from './fixture.mjs'
import { filterItems } from '../src/model.ts'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const server = await start(await fresh())
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1250, height: 840 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(15000)
const total = 10000
const measure = async (f) => {
  const t = performance.now()
  await f()
  return +(performance.now() - t).toFixed(1)
}
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]
const sample = (i) => ({
  title: 'Урок ' + i + ' · ' + ['Blueprints', 'Материалы', 'Интерфейс', 'Проекты'][i % 4],
  url: 'https://example.org/lesson/' + i,
  body:
    'Повторить задание ' +
    i +
    ' и проверить отражение на мокром асфальте. Берём проект без стартового контента и настраиваем камеру. ' +
    (i === 8374 ? 'ориентир' : ''),
})
const bench = { items: total }
try {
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
  let library
  bench.stateMs = await measure(async () => {
    library = await server.rpc('state')
  })
  assert.equal(library.items.length, total)
  const queries = []
  for (let i = 0; i < 15; i++)
    queries.push(
      await measure(() => {
        const hits = filterItems(library.items, 'отражение ориентир', library.folders)
        assert.equal(hits.length, 1)
        assert.equal(hits[0].title, sample(8374).title)
      })
    )
  bench.searchMatchingMs = median(queries)
  bench.openToFirstCardMs = await measure(async () => {
    await page.goto(server.url)
    await page.locator('.material').first().waitFor()
  })
  bench.cardsInDOM = await page.locator('.material').count()
  assert.ok(bench.cardsInDOM < 200)
  await page.keyboard.press('Control+k')
  const q = page.locator('.quick-search input')
  await q.waitFor()
  const paint = async () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  const delay = []
  for (let i = 0; i < 6; i++) {
    await q.fill('')
    await paint()
    delay.push(
      await measure(async () => {
        await q.fill('оРиЕнТиР')
        await page.getByRole('button', { name: sample(8374).title, exact: true }).waitFor()
        await paint()
      })
    )
  }
  bench.searchEndToEndMs = median(delay)
  await page.keyboard.press('Escape')
  await paint()
  const updates = []
  for (let i = 0; i < 3; i++) {
    updates.push(
      await measure(async () => {
        await page.evaluate((n) => {
          const data = new DataTransfer()
          data.setData('text/plain', 'Быстрая заметка ' + n)
          document.body.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
          )
        }, i)
        await page.getByRole('button', { name: 'Быстрая заметка ' + i, exact: true }).waitFor()
        await paint()
      })
    )
  }
  bench.newNoteEndToEndMs = median(updates)
  assert.equal((await server.rpc('state')).items.length, total + 3)
  await fs.writeFile(path.join(result, 'benchmark.json'), JSON.stringify(bench, null, 2))
  console.log(JSON.stringify(bench))
} finally {
  await browser.close()
  await server.stop()
}
