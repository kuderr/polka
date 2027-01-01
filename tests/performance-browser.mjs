import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { pasteText } from './browser.mjs'
import { wait } from './fixture.mjs'
import { hit, memory } from './performance-fixture.mjs'

const now = () => performance.now()
async function timed(action) {
  const started = now()
  await action()
  return now() - started
}

function observe({ splitJSON, idleSeconds, rich }) {
  const started = performance.now.bind(performance)
  const probe = (window.probe = { state: 0, watch: 0, navigation: 0, hiddenTicks: 0 })
  if (idleSeconds) {
    // The old watch checked document.hidden inside its interval callback.
    // Count those wakeups separately from actual requests to the server.
    const interval = window.setInterval.bind(window)
    window.setInterval = (fn, delay, ...args) => {
      if (typeof fn !== 'function' || (delay !== 3800 && delay !== 1200)) return interval(fn, delay, ...args)
      return interval(
        function (...values) {
          if (document.hidden) probe.hiddenTicks++
          return fn.apply(this, values)
        },
        delay,
        ...args
      )
    }
  }
  if (rich) {
    const decoded = new Set()
    document.addEventListener(
      'load',
      (event) => {
        const img = event.target
        if (!(img instanceof HTMLImageElement && img.matches('.material .remote'))) return
        const src = img.src
        img
          .decode()
          .then(() => {
            decoded.add(src)
            if (decoded.size === 6) probe.decoded ??= started()
          })
          .catch(() => {})
      },
      true
    )
  }
  const fetch = window.fetch
  window.fetch = async (input, init) => {
    if (rich && String(input).includes('/api/media/')) probe.media ??= started()
    if (!String(input).endsWith('/api/rpc')) return fetch(input, init)
    const { op } = JSON.parse(init.body)
    if (['state', 'watch', 'navigation'].includes(op)) probe[op]++
    if (op !== 'state' || probe.state !== 1) return fetch(input, init)
    probe.request = started()
    const result = await fetch(input, init)
    probe.headers = started()
    const parse = result.json.bind(result)
    result.json = async () => {
      // Separate diagnostic mode only. Normal timing keeps Response.json().
      const text = splitJSON && (await result.text())
      if (splitJSON) probe.text = started()
      const data = splitJSON ? JSON.parse(text) : await parse()
      probe.parsed = started()
      probe.items = data.items.length
      probe.tags = data.tags?.length ?? 0
      probe.memberships = data.itemTags?.length ?? 0
      return data
    }
    return result
  }
  window.paint = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  function sample() {
    const card = document.querySelector('.material')
    const box = card?.getBoundingClientRect()
    if (
      !box ||
      !box.width ||
      box.bottom <= 0 ||
      box.top >= innerHeight ||
      getComputedStyle(card).visibility !== 'visible'
    ) {
      requestAnimationFrame(sample)
      return
    }
    probe.visible = started()
    window.paint().then(() => {
      probe.painted = started()
    })
  }
  requestAnimationFrame(sample)
}

async function open(page, url, size) {
  const openMs = await timed(async () => {
    if (url) await page.goto(url, { waitUntil: 'commit' })
    else await page.reload({ waitUntil: 'commit' })
    await page.waitForFunction(() => window.probe?.painted)
  })
  const metrics = await page.evaluate(() => {
    const p = window.probe
    const requests = performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/api/rpc'))
    const entry = requests.find((e) => e.startTime >= p.request - 0.1 && e.startTime <= p.headers)
    return {
      items: p.items,
      tags: p.tags,
      memberships: p.memberships,
      cards: document.querySelectorAll('.material').length,
      responseBytes: entry?.decodedBodySize,
      requestAtMs: p.request,
      headersMs: p.headers - p.request,
      fetchMs: entry?.responseEnd - p.request,
      jsonAfterTransferMs: p.parsed - entry?.responseEnd,
      ...(p.text ? { textAfterTransferMs: p.text - entry.responseEnd, parseMs: p.parsed - p.text } : {}),
      fetchToParsedMs: p.parsed - p.request,
      parsedToVisibleMs: p.visible - p.parsed,
      visibleMs: p.visible,
      paintedMs: p.painted,
    }
  })
  assert.ok(metrics.responseBytes > 0 && metrics.cards > 0 && metrics.cards < 200)
  assert.equal(metrics.items, size)
  return { ...metrics, openMs }
}

async function exercise(page, stats, snapshot, { tags, rich, size }) {
  const paint = () => page.evaluate(() => window.paint())
  const q = page.locator('.quick-search input')
  if (rich) {
    await page.waitForFunction(() => window.probe.decoded)
    stats.coversMs = await page.evaluate(() => window.probe.decoded - window.probe.media)
  }
  const search = (query) =>
    timed(async () => {
      await q.fill(query)
      await page.waitForFunction(
        (id) =>
          !document.querySelector('.quick-search[aria-busy="true"]') &&
          document.querySelectorAll('article[data-itemid]').length === 1 &&
          document.querySelector('article[data-itemid]')?.dataset.itemid === String(id),
        hit + 1
      )
      await paint()
    })
  const clear = async () => {
    await q.fill('')
    await page.waitForFunction(() => document.querySelectorAll('article[data-itemid]').length > 1)
    await paint()
  }
  stats.firstSearchMs = await search('оРиЕнТиР')
  await clear()
  stats.searchMs = await search('оРиЕнТиР')
  if (tags) {
    await q.fill('#topic' + ((hit + 1) % 200) + ' ориентир')
    await page.waitForFunction(
      () =>
        !document.querySelector('.quick-search[aria-busy="true"]') &&
        document.querySelectorAll('article[data-itemid]').length === 0
    )
    await clear()
    stats.tagSearchMs = await search('#topic' + (hit % 200) + ' ориентир')
  }
  await snapshot('afterSearch')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.quick-search input'))
  await paint()
  stats.scrollMs = await timed(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForFunction(() => {
      const box = document.querySelector('[data-itemid="1"]')?.getBoundingClientRect()
      return box && box.top < innerHeight && box.bottom > 0
    })
    await paint()
  })
  assert.ok((await page.locator('article[data-itemid]').count()) < 200)
  await snapshot('afterScroll')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForFunction((id) => document.querySelector('.material')?.dataset.itemid === String(id), size)
  await paint()
  stats.pasteMs = await timed(async () => {
    await pasteText(page, 'Быстрая заметка')
    await page.waitForFunction(
      (id) => document.querySelector('.material')?.dataset.itemid === String(id),
      size + 1
    )
    await paint()
  })
}

async function boardScenario(page, stats, snapshot, count) {
  const paint = () => page.evaluate(() => window.paint())
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  stats.boardOpenMs = await timed(async () => {
    await button('Доска').click()
    await page.waitForFunction(
      () =>
        document.querySelector('.node-card .live-card') &&
        document.querySelector('.react-flow__edge-path') &&
        !document.querySelector('.react-flow__viewport')?.style.transform.includes('scale(1)')
    )
    await paint()
  })
  stats.mountedBlocks = await page.locator('.node-card').count()
  await snapshot('boardOpen')
  const columns = Math.ceil(Math.sqrt(count))
  const center = Math.floor(count / columns / 2) * columns + Math.floor(columns / 2)
  const target = page.locator('.node-card[data-id="m' + center + '"]')
  await target.click()
  const focus = page.locator('.board-focus[role="toolbar"]')
  stats.focusMs = await timed(async () => {
    await button('Фокус', page.locator('.board-options')).click()
    await focus.waitFor()
    await paint()
  })
  await page.keyboard.press('Escape')
  await focus.waitFor({ state: 'hidden' })
  await paint()
  await button('Действия с доской').click()
  stats.pngMs = await timed(async () => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Сохранить в PNG', exact: true }).click(),
    ])
    const buffer = await readFile(await download.path())
    assert.equal(buffer.subarray(1, 4).toString(), 'PNG')
    assert.ok(buffer.length > 15000)
    const pixels = buffer.readUInt32BE(16) * buffer.readUInt32BE(20)
    assert.ok(pixels > 0 && pixels < 16_020_000)
    stats.pngBytes = buffer.length
    await download.delete()
  })
  stats.closeMs = await timed(async () => {
    await button('Полка').click()
    await page.waitForFunction(
      () => !document.querySelector('.board-frame') && !!document.querySelector('.material')
    )
    await paint()
  })
  await snapshot('boardClosed')
}

async function idle(page, db, stats, snapshot, seconds) {
  // Synthetic visibility keeps Chromium timers running. Browser freezing would
  // otherwise hide unwanted polling even in a client missing the listener.
  const visibility = (hidden) =>
    page.evaluate((hidden) => {
      const { state, watch, navigation } = window.probe
      Object.defineProperties(document, {
        hidden: { configurable: true, value: hidden },
        visibilityState: { configurable: true, value: hidden ? 'hidden' : 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
      if (!hidden) window.dispatchEvent(new Event('focus'))
      return { state, watch, navigation }
    }, hidden)
  const before = await visibility(true)
  const t = now()
  for (const point of [...new Set([Math.min(seconds, 30), seconds])]) {
    await wait(Math.max(0, point * 1000 - (now() - t)))
    await snapshot('hidden' + point + 's')
  }
  const quiet = await page.evaluate(() => window.probe)
  stats.hiddenTicks = quiet.hiddenTicks
  for (const op of ['state', 'watch', 'navigation']) stats['hidden_' + op] = quiet[op] - before[op]
  const nav = await db.rpc('navigation', { incremental: true })
  const { ids } = await db.rpc('add', {
    generation: nav.generation ?? nav.identity,
    items: [{ body: 'Скрытое окно' }],
  })
  await wait(100)
  const after = await visibility(false)
  stats.hiddenAfterWrite = after.state - quiet.state
  await page.waitForFunction(
    (id) => document.querySelector('.material')?.dataset.itemid === String(id),
    ids[0]
  )
  await page.evaluate(() => window.paint())
  await wait(180)
  stats.returnReads = (await page.evaluate(() => window.probe.state)) - after.state
  await snapshot('returned')
  await snapshot('afterGC', true)
}

export async function measure(db, options) {
  const { board, idleSeconds, size } = options
  const started = now()
  const browser = await chromium.launch({
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  try {
    const stats = { serverMs: db.serverMs, browserMs: now() - started }
    const page = await browser.newPage({
      locale: 'ru-RU',
      viewport: { width: 1250, height: 840 },
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(60_000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(observe, options)
    const read = idleSeconds ? await memory(browser, page, db.pid) : undefined
    const snapshots = {}
    const snapshot = async (stage, collect) => {
      if (read) snapshots[stage] = await read(collect)
    }
    const first = await open(page, db.url, size)
    if (options.tags) {
      assert.equal(first.tags, 210)
      assert.equal(first.memberships, 2 * size)
    }
    Object.assign(stats, first)
    stats.coldMs = now() - started + db.serverMs
    await snapshot('started')
    if (!board || idleSeconds) {
      stats.searchReadyMs = await timed(async () => {
        await page.keyboard.press('ControlOrMeta+k')
        await page.waitForFunction(() => document.activeElement?.matches('.quick-search input'))
      })
      stats.inputReadyMs = stats.openMs + stats.searchReadyMs
      await page.evaluate(() => window.paint())
      if (!board && !idleSeconds) {
        stats.reopenMs = (await open(page, '', size)).openMs
        await page.keyboard.press('ControlOrMeta+k')
        await page.waitForFunction(() => document.activeElement?.matches('.quick-search input'))
        await page.evaluate(() => window.paint())
      }
      await exercise(page, stats, snapshot, options)
    }
    if (board) await boardScenario(page, stats, snapshot, board)
    if (idleSeconds) await idle(page, db, stats, snapshot, idleSeconds)
    assert.deepEqual(errors, [])
    return { stats, snapshots, chromium: browser.version() }
  } finally {
    await browser.close()
  }
}
