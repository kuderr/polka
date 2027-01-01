import assert from 'node:assert/strict'
import { launchBrowser, pressTab } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { inkPath } from '../src/board/scene.ts'

// A fresh fixture only. Run after the integrated server/frontend build.
const db = await start(await fresh())
let browser
let release
try {
  await db.rpc('previews', { done: false })
  const initial = await db.rpc('state')
  const generation = initial.generation ?? initial.identity
  const save = (file) => db.rpc('saveBoard', { ...file, generation, board_format: 4 })
  const read = (id) => db.rpc('board', { id, generation })
  const note = (id, text = id, x = 0) => ({ id, kind: 'note', text, x, y: 0, w: 220, h: 150 })
  const link = (id, board, node) => ({ ...note(id), link: { board, ...(node ? { node } : {}) } })
  const a = (await save({ name: 'Destination', scene: { nodes: [note('anchor')], edges: [] } })).id
  const b = (
    await save({
      name: 'Source',
      scene: {
        nodes: Array.from({ length: 65 }, (_, i) => ({
          ...link('source-' + String(i).padStart(2, '0'), a, i % 2 ? undefined : 'anchor'),
          x: i === 63 ? -1e6 : i === 64 ? 1e6 : (i % 8) * 280,
          y: Math.floor(i / 8) * 190,
        })),
        edges: [],
      },
    })
  ).id
  const ink = {
    id: 'one-point-ink',
    kind: 'ink',
    x: 1e6,
    y: 2100,
    w: 32,
    h: 32,
    tone: 'ink',
    weight: 12,
    points: [[16, 16]],
  }
  const linkedSource = await read(b)
  linkedSource.scene.nodes.push({ ...link('self', b, 'source-00'), x: 320, y: 1900 }, ink)
  await save(linkedSource)
  const { ids } = await db.rpc('add', { items: [{ title: 'Local photo', body: 'Generated test material' }] })
  const example = await fetch(db.base + '/examples/morning.jpg')
  assert.ok(example.ok)
  const uploaded = await fetch(db.base + '/api/file?name=example.jpg&folder=0&plan=0&cover=' + ids[0], {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
    body: await example.arrayBuffer(),
    redirect: 'error',
  })
  assert.ok(uploaded.ok)
  const photo = (
    await save({
      name: 'Single photo',
      scene: { nodes: [{ id: 'photo', kind: 'card', item: ids[0], x: 0, y: 0, w: 240, h: 160 }], edges: [] },
    })
  ).id
  const source = await read(a)
  source.scene.nodes.push({ ...link('outgoing', b), x: 320 })
  await save(source)
  // A minimum-width board whose height constrains compact fit: the outside
  // self lane cannot hide inside horizontal spare space or a huge far scene.
  const narrow = (
    await save({ name: 'Narrow loop', scene: { nodes: [{ ...note('anchor'), h: 420 }], edges: [] } })
  ).id
  const loop = await read(narrow)
  loop.scene.nodes.push({
    ...link('loop', narrow),
    x: 40,
    y: 336,
    w: 140,
    h: 64,
  })
  await save(loop)
  const baselines = await Promise.all([a, b, photo, narrow].map(read))
  assert.equal(baselines[1].scene.nodes.find((node) => node.id === 'source-63').x, -1e6)
  assert.equal(baselines[1].scene.nodes.find((node) => node.id === 'source-64').x, 1e6)
  // The add-only capture credential must never authorize reading backlinks.
  const denied = await fetch(db.base + '/api/rpc', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.clip, 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'boardBacklinks', id: a, generation }),
  })
  assert.equal(denied.status, 401)

  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  await page.addInitScript(() => {
    let text = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: async () => text,
        writeText: async (value) => {
          text = value
        },
      },
    })
    const fetch = window.fetch.bind(window)
    window.fetch = async (input, options) => {
      if (
        typeof input !== 'string' ||
        !input.endsWith('/api/rpc') ||
        typeof options?.body !== 'string' ||
        JSON.parse(options.body).op !== 'boardBacklinks'
      )
        return fetch(input, options)
      const request = { signal: options.signal, error: '', args: JSON.parse(options.body) }
      ;(window.backlinkFetches ??= []).push(request)
      if (request.args.mode !== 'counts') window.backlinkFetch = request
      try {
        return await fetch(input, options)
      } catch (error) {
        request.error = error.name
        throw error
      }
    }
  })
  const errors = []
  const reads = []
  const incomingReads = []
  const outgoing = []
  const localOrigin = new URL(db.base).origin
  let fail = true,
    hold = false,
    heldStarted,
    failImage = false,
    beforeBoardRead,
    holdCounts,
    failCounts = false
  await page.route('**/api/media/*', (route) =>
    failImage ? route.fulfill({ status: 404, json: { error: 'Missing fixture image' } }) : route.continue()
  )
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.protocol !== 'data:' &&
      (!['http:', 'https:', 'blob:'].includes(url.protocol) || url.origin !== localOrigin)
    )
      outgoing.push(request.url())
  })
  await page.route('**/api/rpc', async (route) => {
    const args = route.request().postDataJSON()
    if (args.op === 'board') {
      reads.push(args.id)
      if (beforeBoardRead) {
        const run = beforeBoardRead
        beforeBoardRead = undefined
        await run(args.id)
      }
    }
    if (args.op === 'boardBacklinks') incomingReads.push(args)
    if (args.op === 'boardBacklinks' && args.mode === 'counts' && failCounts) {
      failCounts = false
      return route.fulfill({ status: 503, json: { error: 'Temporary count error' } })
    }
    if (args.op === 'boardBacklinks' && args.mode === 'counts' && holdCounts?.id === args.id) {
      const held = holdCounts
      holdCounts = undefined
      const pending = new Promise((resolve) => {
        release = resolve
      })
      held.started()
      await pending
      release = undefined
      await route.fulfill({ json: { counts: { anchor: 999 } } }).catch(() => {})
      held.finished()
      return
    }
    if (args.op === 'boardBacklinks' && args.mode !== 'counts' && fail) {
      fail = false
      return route.fulfill({ status: 503, json: { error: 'Temporary fixture error' } })
    }
    if (args.op === 'boardBacklinks' && args.mode !== 'counts' && hold) {
      const pending = new Promise((resolve) => {
        release = resolve
      })
      heldStarted(route.request())
      await pending
      release = undefined
    }
    await route.continue().catch(() => {})
  })
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const active = (name) => button('Выбрать доску · ' + name).waitFor()
  const camera = () => page.locator('.work-area .react-flow__viewport').getAttribute('style')
  async function checkOverviewRoutes(compact) {
    await page.waitForFunction(
      () => document.querySelectorAll('.overview-stage .react-flow__edge-path').length === 3
    )
    const routes = await dialog.locator('.overview-stage').evaluate(
      (stage, { a, b }) => {
        const edge = (id) => stage.querySelector(`.react-flow__edge[data-id="${id}"] .react-flow__edge-path`)
        const paths = [edge(a + '-' + b), edge(b + '-' + a), edge(b + '-' + b)]
        const self = paths[2]
        const inverse = self.getScreenCTM().inverse()
        const rect = stage.querySelector(`.react-flow__node[data-id="${b}"]`).getBoundingClientRect()
        const corner = new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse)
        const points = Array.from({ length: 129 }, (_, i) =>
          self.getPointAtLength((self.getTotalLength() * i) / 128)
        )
        return {
          paths: paths.map((path) => {
            const middle = path.getPointAtLength(path.getTotalLength() / 2)
            return {
              d: path.getAttribute('d'),
              marker: path.getAttribute('marker-end'),
              middle: [middle.x, middle.y],
            }
          }),
          outsideX: Math.max(...points.map((p) => p.x)) - corner.x,
          outsideY: Math.max(...points.map((p) => p.y)) - corner.y,
        }
      },
      { a, b }
    )
    assert.equal(
      new Set(routes.paths.map(({ d }) => d)).size,
      3,
      'Reciprocal and self paths must be distinct'
    )
    assert.notDeepEqual(
      routes.paths[0].middle,
      routes.paths[1].middle,
      'Reciprocal paths must occupy different lanes'
    )
    assert.ok(
      (compact ? routes.outsideY : routes.outsideX) >= 40,
      'Self-link must loop outside its board bounds'
    )
    for (const path of routes.paths)
      assert.match(path.marker, /^url\(/, 'Every directed route must have an arrow')
  }
  async function checkOverviewFocus() {
    const block = (id) =>
      dialog.locator(`.overview-group[data-board="${b}"] .overview-block[data-node="${id}"]`)
    async function focusedInside(id) {
      await page.waitForFunction(
        ({ board, id }) => {
          const stage = document.querySelector('.overview-stage')
          const target = stage?.querySelector(
            `.overview-group[data-board="${board}"] .overview-block[data-node="${id}"]`
          )
          if (!target || document.activeElement !== target) return false
          const area = stage.getBoundingClientRect()
          const rect = target.getBoundingClientRect()
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            rect.left >= area.left &&
            rect.right <= area.right &&
            rect.top >= area.top &&
            rect.bottom <= area.bottom
          )
        },
        { board: b, id }
      )
      assert.equal(await block(id).evaluate((target) => document.activeElement === target), true)
    }
    await block('source-63').focus()
    await focusedInside('source-63')
    await pressTab(page)
    await focusedInside('source-64')
    await block(ink.id).focus()
    await focusedInside(ink.id)
    const path = block(ink.id).locator('svg > path')
    assert.equal(await path.count(), 1, 'A one-point stroke must have a filled ink outline')
    assert.equal(await path.getAttribute('d'), inkPath(ink.points, ink.weight))
    const painted = await path.evaluate((path) => {
      const rect = path.getBoundingClientRect()
      return {
        width: rect.width,
        height: rect.height,
        fill: getComputedStyle(path).fill,
        containsPoint: path.isPointInFill(new DOMPoint(16, 16)),
      }
    })
    assert.ok(painted.width > 4 && painted.height > 4, 'A one-point stroke must have visible area')
    assert.equal(painted.containsPoint, true, 'The single ink point must lie inside its painted outline')
    assert.ok(!['none', 'transparent', 'rgba(0, 0, 0, 0)'].includes(painted.fill))
  }
  async function checkNarrowFitAndPointer() {
    await button('Выбрать доску · Destination').click()
    await page.getByRole('menuitem', { name: 'Narrow loop', exact: true }).click()
    await active('Narrow loop')
    await action('Развернуть всё')
    await dialog.locator('.overview-status').getByText('Доски · 1', { exact: true }).waitFor()
    const stage = dialog.locator('.overview-stage')
    const block = stage.locator('.overview-block[data-node="anchor"]')
    const path = stage.locator('.react-flow__edge-path')
    await path.waitFor()
    const paint = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      )
    assert.equal(
      await stage.locator('.react-flow__node').evaluate((node) => parseFloat(node.style.width)),
      332
    )
    for (const fit of ['all', 'board']) {
      if (fit === 'all') await button('Общая карта', dialog).click()
      else {
        await dialog.getByRole('combobox', { name: 'Доски', exact: true }).click()
        await page.getByRole('option', { name: 'Narrow loop · #' + narrow, exact: true }).click()
      }
      await paint()
      const visible = await path.evaluate((path) => {
        const clip = path.closest('.overview-stage').querySelector('.react-flow').getBoundingClientRect()
        // getBoundingClientRect covers the entire curve, not a few samples or
        // its midpoint. Include the actual painted stroke, with no tolerance.
        const rect = path.getBoundingClientRect()
        const matrix = path.getScreenCTM()
        const stroke = (parseFloat(getComputedStyle(path).strokeWidth) * Math.hypot(matrix.a, matrix.b)) / 2
        return {
          left: rect.left - stroke >= clip.left,
          right: rect.right + stroke <= clip.right,
          top: rect.top - stroke >= clip.top,
          bottom: rect.bottom + stroke <= clip.bottom,
        }
      })
      assert.deepEqual(
        visible,
        { left: true, right: true, top: true, bottom: true },
        `The entire self path must be visible after ${fit} fit at 360px`
      )
      assert.match(await path.getAttribute('marker-end'), /^url\(/)
    }

    // Pan using real pointer input until half the block is clipped. Do not
    // call focus(), click() with force, or change the viewport transform in JS.
    const area = await stage.boundingBox()
    const rect = await block.boundingBox()
    const start = { x: area.x + area.width - 8, y: area.y + 8 }
    assert.equal(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('react-flow__pane'),
        start
      ),
      true
    )
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + area.x - rect.x - rect.width / 2, start.y, { steps: 8 })
    await page.mouse.up()
    await paint()
    const point = await block.evaluate((target) => {
      const rect = target.getBoundingClientRect()
      const clip = target.closest('.overview-stage').querySelector('.react-flow').getBoundingClientRect()
      const x = (Math.max(rect.left, clip.left) + Math.min(rect.right, clip.right)) / 2
      const y = (Math.max(rect.top, clip.top) + Math.min(rect.bottom, clip.bottom)) / 2
      return {
        x,
        y,
        clipped: rect.left < clip.left && rect.right > clip.left && rect.right < clip.right,
        hit: document.elementFromPoint(x, y)?.closest('.overview-block') === target,
      }
    })
    assert.equal(point.clipped, true, 'The real click must start on a partially clipped block')
    assert.equal(point.hit, true, 'The visible part of the block must receive the pointer')
    const viewport = stage.locator('.react-flow__viewport')
    const before = await viewport.getAttribute('style')
    await page.evaluate(() => {
      window.overviewPointer = []
      for (const type of ['pointerdown', 'pointerup', 'click']) {
        document.addEventListener(
          type,
          (event) => {
            window.overviewPointer.push({
              type: event.type,
              trusted: event.isTrusted,
              node: event.target.closest('.overview-block')?.dataset.node,
              viewport: document
                .querySelector('.overview-stage .react-flow__viewport')
                ?.getAttribute('style'),
            })
          },
          { capture: true, once: true }
        )
      }
    })
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    await paint()
    assert.equal(
      await viewport.getAttribute('style'),
      before,
      'Pointer focus must not move the camera before pointerup'
    )
    await page.mouse.up()
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(
      await page.evaluate(() => window.overviewPointer),
      ['pointerdown', 'pointerup', 'click'].map((type) => ({
        type,
        trusted: true,
        node: 'anchor',
        viewport: before,
      })),
      'A real click must keep its target and viewport through pointerup and click'
    )
    await active('Narrow loop')
    await page.locator('.work-area .react-flow__node.selected[data-id="anchor"]:focus').waitFor()
    await button('Выбрать доску · Narrow loop').click()
    await page.getByRole('menuitem', { name: 'Destination', exact: true }).click()
    await active('Destination')
  }
  const action = async (name) => {
    await button('Действия с доской').click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }
  await page.goto(db.url)
  await button('Доска').click()
  await active('Destination')
  // The picker is ready before the fresh canvas's deferred initial fit.
  // Snapshot the fitted camera, not React Flow's temporary identity viewport.
  await page.waitForFunction(() => {
    const viewport = document.querySelector('.work-area .react-flow__viewport')
    const renderer = document.querySelector('.work-area .react-flow__renderer')
    return (
      viewport &&
      renderer &&
      !renderer.__transition &&
      !new DOMMatrix(getComputedStyle(viewport).transform).isIdentity
    )
  })
  const before = await camera()
  await page
    .locator('.react-flow__node[data-id="anchor"] .block-incoming')
    .filter({ hasText: '33' })
    .waitFor()
  assert.equal(incomingReads.filter((r) => r.id === a && r.mode === 'counts').length, 1)
  assert.equal(
    incomingReads.filter((r) => r.id === a && r.mode !== 'counts').length,
    0,
    'Badges must not fetch any source pages to count'
  )
  const readCount = reads.length
  await action('Входящие ссылки')
  await dialog.getByRole('alert').filter({ hasText: 'Temporary fixture error' }).waitFor()
  await button('Повторить', dialog).click()
  await dialog.getByRole('status').filter({ hasText: 'Входящие ссылки · 65' }).waitFor()
  assert.equal(await dialog.locator('.backlinks-list li').count(), 60)
  assert.equal(reads.length, readCount, 'Incoming list must not fetch source scenes')
  await button('Показать ещё', dialog).click()
  await dialog.locator('.backlinks-list li').filter({ hasText: 'source-64' }).waitFor()
  assert.equal(await dialog.locator('.backlinks-list li').count(), 5)
  await button('Назад', dialog).click()
  const first = dialog.locator('.backlinks-list li').filter({ hasText: 'source-00' }).getByRole('button')
  let arrivalRefresh = 0
  async function refreshArrivalSource() {
    await db.rpc('folder', { name: 'Arrival refresh ' + ++arrivalRefresh })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    // This is the actual Backlinks catalog reload: it removes the clicked row,
    // and Radix FocusScope (not the test) chooses the owned content fallback.
    await page.waitForFunction(
      () => !window.arrivalSource.isConnected && document.activeElement === window.arrivalContent
    )
  }
  await first.focus()
  await first.evaluate((node) => {
    window.arrivalSource = node
    window.arrivalContent = node.closest('[data-slot="dialog-content"]')
  })
  beforeBoardRead = async (id) => {
    assert.equal(id, b)
    await refreshArrivalSource()
  }
  await page.keyboard.press('Enter')
  await active('Source')
  await page.locator('.work-area .react-flow__node.selected[data-id="source-00"]:focus').waitFor()
  assert.deepEqual(
    await page
      .locator('.work-area .react-flow__node.selected')
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.id)),
    ['source-00'],
    'Incoming link must select and focus its source block, not the destination anchor'
  )
  await page.locator('.board-back').click()
  await active('Destination')
  await page.waitForFunction(
    (style) => document.querySelector('.work-area .react-flow__viewport')?.getAttribute('style') === style,
    before
  )
  assert.equal(await camera(), before, 'Back must restore the source camera')

  // A genuinely newer keyboard/focus action during the same async reload
  // cancels arrival focus, even if focus later returns to the owned fallback.
  await action('Входящие ссылки')
  const again = dialog.locator('.backlinks-list li').filter({ hasText: 'source-00' }).getByRole('button')
  await again.focus()
  await again.evaluate((node) => {
    window.arrivalSource = node
    window.arrivalContent = node.closest('[data-slot="dialog-content"]')
  })
  beforeBoardRead = async (id) => {
    assert.equal(id, b)
    await refreshArrivalSource()
    await pressTab(page)
    await dialog.evaluate((node) => node.focus())
  }
  await page.keyboard.press('Enter')
  await active('Source')
  await page.locator('.work-area .react-flow__node.selected[data-id="source-00"]').waitFor()
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  assert.equal(
    await page
      .locator('.work-area .react-flow__node.selected[data-id="source-00"]')
      .evaluate((node) => node === document.activeElement),
    false,
    'Arrival stole focus after a newer user action'
  )
  await page.locator('.board-back').click()
  await active('Destination')
  await page.waitForFunction(
    (style) => document.querySelector('.work-area .react-flow__viewport')?.getAttribute('style') === style,
    before
  )
  assert.equal(await camera(), before, 'Async fallback navigation must preserve the Back camera')

  // A one-node board shows its real local cover; choosing the current board
  // instead reuses the already open scene. No general board-scene prefetch.
  const base = reads.length
  await button('Ссылка на доску').click()
  await dialog.getByLabel('Найти доску').fill('#' + photo)
  await dialog.getByLabel('Найти доску').press('Enter')
  assert.equal(reads.length, base)
  await button('К блоку', dialog).click()
  await dialog.locator('.anchor-preview').waitFor()
  await page.waitForFunction(() => document.querySelector('.anchor-preview img')?.naturalWidth > 0)
  assert.equal(await dialog.locator('.anchor-preview path').count(), 2)
  assert.equal(await dialog.locator('.anchor-preview img').count(), 1)
  assert.match(await dialog.locator('figcaption').innerText(), /Local photo.*photo/)
  assert.deepEqual(reads.slice(base), [photo])
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  failImage = true
  await button('Ссылка на доску').click()
  await dialog.getByLabel('Найти доску').fill('#' + photo)
  await dialog.getByLabel('Найти доску').press('Enter')
  const missingImage = page.waitForResponse(
    (response) => response.url().includes('/api/media/') && response.status() === 404
  )
  await button('К блоку', dialog).click()
  await missingImage
  assert.equal(await dialog.locator('.anchor-image > span').innerText(), 'Local photo')
  assert.equal(await dialog.locator('.anchor-image img').evaluate((img) => img.naturalWidth), 0)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  failImage = false
  const localBase = reads.length
  await button('Ссылка на доску').click()
  await dialog.getByLabel('Найти доску').fill('#' + a)
  await dialog.getByLabel('Найти доску').press('Enter')
  await button('К блоку', dialog).click()
  await dialog.locator('.link-nodes').waitFor()
  assert.equal(reads.length, localBase)
  await page.keyboard.press('Escape')

  const overviewCamera = await camera()
  await action('Развернуть всё')
  await dialog.locator('.overview-status').getByText('Доски · 2', { exact: true }).waitFor()
  await checkOverviewRoutes(false)
  await checkOverviewFocus()
  await dialog.locator('.overview-links summary').click()
  // Native details toggle is queued; wait for its lazily mounted React list.
  await dialog.locator('.overview-links li').nth(60).waitFor()
  assert.equal(await dialog.locator('.overview-links li').count(), 61) // First 60 + more.
  assert.match(await dialog.locator('.overview-links').innerText(), /Destination.*Source/s)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await camera(), overviewCamera, 'Overview focus must not move the editor camera')

  await page.setViewportSize({ width: 360, height: 760 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' })
  await page.evaluate(() => document.documentElement.classList.add('reduce'))
  const compactCamera = await camera()
  await action('Развернуть всё')
  await dialog.locator('.overview-status').getByText('Доски · 2', { exact: true }).waitFor()
  await checkOverviewRoutes(true)
  await checkOverviewFocus()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await camera(), compactCamera, 'Compact overview focus must not move the editor camera')
  await checkNarrowFitAndPointer()
  await action('Входящие ссылки')
  await dialog.locator('.backlinks-list button').first().waitFor()
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.keyboard.press('Escape')
  hold = true
  const started = new Promise((resolve) => {
    heldStarted = resolve
  })
  await action('Входящие ссылки')
  const heldRequest = await started
  await page.waitForFunction(() => document.querySelector('.backlinks-loading') !== null)
  assert.equal(typeof release, 'function', 'Close must race an already held request')
  assert.equal(await page.evaluate(() => window.backlinkFetch.signal.aborted), false)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  // Intercepted routes do not report requestfailed before continue in every
  // engine. The real fetch must nevertheless reject on abort before release.
  await page.waitForFunction(
    () => window.backlinkFetch.signal.aborted && window.backlinkFetch.error === 'AbortError'
  )
  assert.equal(typeof release, 'function', 'Cancellation must happen while the response is still held')
  const failure = heldRequest.failure()
  if (failure) assert.match(failure.errorText, /abort|cancel|NS_BINDING_ABORTED/i)
  release()
  hold = false
  for (const baseline of baselines) {
    const current = await read(baseline.id)
    assert.deepEqual(current.scene, baseline.scene, 'Read-only views must preserve every fixture scene')
    assert.equal(current.version, baseline.version, 'Read-only views must preserve every fixture version')
  }
  // Independent fixture: more than two exact-block pages, whole-board links,
  // another block, ink, a stale anchor and direction/Focus exclusions.
  const alpha = (await db.rpc('createTag', { generation, name: 'Incoming alpha' })).id
  const beta = (await db.rpc('createTag', { generation, name: 'Incoming beta' })).id
  const target = (
    await save({
      name: 'Incoming blocks',
      scene: {
        nodes: [
          { id: 'anchor', kind: 'card', item: ids[0], tagIds: [alpha], x: 0, y: 0, w: 220, h: 150 },
          { ...note('outside', 'Other target', 320), tagIds: [alpha] },
          { ...note('excluded', 'Other direction'), y: 240, tagIds: [beta] },
          { ...note('missing', 'Will be removed'), y: 480 },
          { ...ink, id: 'ink-target', x: 320, y: 240, tagIds: [alpha] },
        ],
        edges: [],
        pins: [{ tag: alpha }, { tag: beta }],
      },
    })
  ).id
  const blockSource = (
    await save({
      name: 'Incoming sources',
      scene: {
        nodes: Array.from({ length: 137 }, (_, i) => ({
          ...link(
            'block-source-' + String(i).padStart(3, '0'),
            target,
            i < 125
              ? 'anchor'
              : i < 127
                ? 'outside'
                : i === 127
                  ? 'excluded'
                  : i === 128
                    ? 'ink-target'
                    : i === 129
                      ? 'missing'
                      : undefined
          ),
          x: (i % 8) * 280,
          y: Math.floor(i / 8) * 190,
        })),
        edges: [],
      },
    })
  ).id
  const targetBeforeRemoval = await read(target)
  targetBeforeRemoval.scene.nodes = targetBeforeRemoval.scene.nodes.filter((n) => n.id !== 'missing')
  await save(targetBeforeRemoval)
  const blockBaselines = await Promise.all([target, blockSource].map(read))
  assert.deepEqual(await db.rpc('boardBacklinks', { id: target, generation, mode: 'counts' }), {
    counts: { anchor: 125, outside: 2, excluded: 1, 'ink-target': 1 },
  })
  const deniedCounts = await fetch(db.base + '/api/rpc', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.clip, 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'boardBacklinks', id: target, generation, mode: 'counts' }),
  })
  assert.equal(deniedCounts.status, 401)
  const node = (id) => page.locator('.work-area .react-flow__node[data-id="' + id + '"]')
  const badge = (id) => node(id).locator('.block-incoming')
  const selection = () =>
    page
      .locator('.work-area .react-flow__node.selected')
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.id).sort())
  const total = (n) =>
    dialog
      .getByRole('status')
      .filter({ hasText: 'Входящие ссылки · ' + n })
      .waitFor()
  async function visit(name) {
    await page.locator('.board-chooser').click()
    await page.locator('.board-switcher').getByRole('menuitem', { name, exact: true }).click()
    await active(name)
  }
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await visit('Incoming blocks')
  await badge('anchor').filter({ hasText: '125' }).waitFor()
  assert.equal(
    await page.locator('.work-area .block-incoming').count(),
    4,
    'Whole-board and missing-anchor links must not produce arbitrary node badges'
  )
  assert.equal(incomingReads.filter((r) => r.id === target && r.mode === 'counts').length, 1)
  assert.equal(incomingReads.filter((r) => r.id === target && r.mode !== 'counts').length, 0)
  assert.equal(await badge('outside').innerText(), '2')
  const scenesBeforeBadges = reads.length
  const summariesBeforeBadges = incomingReads.filter((r) => r.mode === 'counts').length
  await node('outside').click()
  const chosen = await selection()
  const blockCamera = await camera()
  await badge('anchor').focus()
  await page.keyboard.press('Space')
  await total(125)
  assert.equal(await dialog.locator('.backlinks-list li').count(), 60)
  assert.deepEqual(await selection(), chosen, 'Badge activation must not select the target block')
  assert.equal(await camera(), blockCamera, 'Badge activation must not pan or fit the canvas')
  assert.equal(reads.length, scenesBeforeBadges, 'Opening sources must not read source scenes')
  assert.match(await dialog.locator('.backlinks-anchor').innerText(), /anchor/)
  await button('Показать ещё', dialog).click()
  await dialog.locator('.backlinks-list li').filter({ hasText: 'block-source-060' }).waitFor()
  assert.equal(await dialog.locator('.backlinks-list li').count(), 60)
  await button('Показать ещё', dialog).click()
  await dialog.locator('.backlinks-list li').filter({ hasText: 'block-source-124' }).waitFor()
  assert.equal(await dialog.locator('.backlinks-list li').count(), 5)
  assert.equal(await button('Показать ещё', dialog).count(), 0)
  assert.deepEqual(
    incomingReads
      .filter((r) => r.id === target && r.mode !== 'counts')
      .map((r) => [r.node, r.offset, r.limit]),
    [
      ['anchor', 0, 60],
      ['anchor', 60, 60],
      ['anchor', 120, 60],
    ],
    'Each bounded page must be filtered by the exact stable target ID on the server'
  )
  assert.equal(
    incomingReads.filter((r) => r.mode === 'counts').length,
    summariesBeforeBadges,
    'Selection, badges and source pagination must reuse the board aggregate'
  )
  await page.keyboard.press('Escape')
  await page.waitForFunction(() =>
    document.activeElement?.matches('.work-area .react-flow__node[data-id="anchor"] .block-incoming')
  )
  await badge('outside').click()
  await total(2)
  assert.equal(await dialog.locator('.backlinks-list li').count(), 2)
  assert.match(await dialog.locator('.backlinks-list').innerText(), /block-source-125.*block-source-126/s)
  assert.equal(await dialog.locator('.backlinks-list').getByText('Вся доска', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await badge('ink-target').click()
  await total(1)
  await dialog.locator('.backlinks-list li').filter({ hasText: 'block-source-128' }).waitFor()
  await page.keyboard.press('Escape')

  // A real drag beginning on the badge must not move the node or camera.
  const dragCamera = await camera()
  const startBadge = await badge('anchor').boundingBox()
  await page.mouse.move(startBadge.x + startBadge.width / 2, startBadge.y + startBadge.height / 2)
  await page.mouse.down()
  await page.mouse.move(startBadge.x + startBadge.width / 2 + 24, startBadge.y + startBadge.height / 2 + 12, {
    steps: 4,
  })
  await page.mouse.up()
  if (await dialog.isVisible()) await page.keyboard.press('Escape')
  assert.equal(await camera(), dragCamera)

  // Direction exclusions are fully inert; Focus exclusions keep only their
  // geometry as a root target, never the old badge's hit area or Tab stop.
  await page.locator('.board-view-trigger').click()
  const progress = page.getByRole('switch', { name: 'Показывать прогресс' })
  if ((await progress.getAttribute('aria-checked')) !== 'true') await progress.click()
  await page.keyboard.press('Escape')
  await node('anchor').locator('.board-progress').waitFor()
  await page.locator('.direction-trigger').click()
  await button('Incoming alpha', page.locator('.direction-switcher')).click()
  await node('excluded').locator('.board-node-content[inert]').waitFor({ state: 'attached' })
  assert.equal(await node('excluded').getAttribute('inert'), '')
  await badge('excluded').evaluate((el) => el.focus())
  assert.equal(await badge('excluded').evaluate((el) => el === document.activeElement), false)
  await node('anchor').click()
  await page.keyboard.press('f')
  const focusBar = page.locator('.board-focus')
  await button('Выбранное', focusBar).click()
  await node('outside').locator('.board-node-content[inert]').waitFor({ state: 'attached' })
  assert.match(await node('outside').getAttribute('class'), /focus-target/)
  // Focus fits its root. Reset zoom so the unrelated badge is genuinely on screen.
  await page.locator('.board-zoom .zoom-value').click()
  const focusedCamera = await camera()
  const outsideBadge = await badge('outside').boundingBox()
  assert.ok(outsideBadge.x >= 0 && outsideBadge.x + outsideBadge.width <= 1280)
  assert.ok(outsideBadge.y >= 0 && outsideBadge.y + outsideBadge.height <= 840)
  await page.mouse.click(outsideBadge.x + outsideBadge.width / 2, outsideBadge.y + outsideBadge.height / 2)
  assert.equal(await dialog.isVisible(), false)
  assert.equal(await node('anchor').evaluate((el) => el.classList.contains('focus-root')), true)
  assert.equal(await camera(), focusedCamera)
  await badge('outside').evaluate((el) => el.focus())
  assert.equal(await badge('outside').evaluate((el) => el === document.activeElement), false)
  await button('Скрыть остальные', focusBar).click()
  assert.equal(await badge('outside').isVisible(), false)
  await button('Приглушить остальные', focusBar).click()
  const marked = await node('anchor').locator('.board-progress').getAttribute('aria-pressed')
  await badge('anchor').focus()
  await page.keyboard.press('Enter')
  await total(125)
  const firstSource = dialog
    .locator('.backlinks-list li')
    .filter({ hasText: 'block-source-000' })
    .getByRole('button')
  await firstSource.focus()
  await page.keyboard.press('Enter')
  await active('Incoming sources')
  await page.locator('.work-area .react-flow__node.selected[data-id="block-source-000"]:focus').waitFor()
  await page.locator('.board-back').click()
  await active('Incoming blocks')
  await page.locator('.work-area .react-flow__node.focus-root[data-id="anchor"]').waitFor()
  assert.equal(
    await page
      .locator('.direction-trigger')
      .innerText()
      .then((s) => s.includes('Incoming alpha')),
    true
  )
  assert.equal(await node('anchor').locator('.board-progress').getAttribute('aria-pressed'), marked)
  await page.waitForFunction(
    (style) => document.querySelector('.work-area .react-flow__viewport')?.getAttribute('style') === style,
    focusedCamera
  )
  await button('Выйти из фокуса', page.locator('.board-focus')).click()
  await page.locator('.direction-trigger').click()
  await button('Вся карта', page.locator('.direction-switcher')).click()

  await page.setViewportSize({ width: 360, height: 760 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await button('Вместить доску').click()
  await badge('anchor').tap()
  await total(125)
  assert.ok(await badge('anchor').evaluate((el) => parseFloat(getComputedStyle(el).minHeight) >= 44))
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.keyboard.press('Escape')
  await action('Входящие ссылки')
  await total(137)
  await button('Показать ещё', dialog).click()
  await dialog.locator('.backlinks-list li').filter({ hasText: 'block-source-060' }).waitFor()
  await button('Показать ещё', dialog).click()
  await dialog.locator('.backlinks-list li').filter({ hasText: 'block-source-136' }).waitFor()
  assert.equal(await dialog.locator('.backlink-target').getByText('Вся доска', { exact: true }).count(), 7)
  await page.keyboard.press('Escape')

  // A newer library revision cancels counts already in flight. Late data
  // must not overwrite fresh counts, nor leak to another board with the same block ID.
  async function heldSummary(name) {
    let started, finished
    const ready = new Promise((resolve) => {
      started = resolve
    })
    const done = new Promise((resolve) => {
      finished = resolve
    })
    holdCounts = { id: target, started, finished }
    await db.rpc('folder', { name })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await ready
    await page.evaluate(() => {
      window.heldCounts = window.backlinkFetches.filter((r) => r.args.mode === 'counts').at(-1)
    })
    return {
      finish: () => {
        release()
        return done
      },
    }
  }
  await badge('anchor').focus()
  const heldRevision = await heldSummary('Incoming revision one')
  assert.ok(await badge('anchor').evaluate((el) => el === document.activeElement))
  assert.equal(await badge('anchor').getAttribute('aria-busy'), 'true')
  await db.rpc('folder', { name: 'Incoming revision two' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await badge('anchor').filter({ hasText: '125' }).waitFor()
  await page.waitForFunction(
    () => window.heldCounts.signal.aborted && window.heldCounts.error === 'AbortError'
  )
  await heldRevision.finish()
  assert.equal(await badge('anchor').innerText(), '125')
  assert.ok(await badge('anchor').evaluate((el) => el === document.activeElement))
  const heldBoard = await heldSummary('Incoming board switch')
  await visit('Destination')
  await badge('anchor').filter({ hasText: '33' }).waitFor()
  await page.waitForFunction(
    () => window.heldCounts.signal.aborted && window.heldCounts.error === 'AbortError'
  )
  await heldBoard.finish()
  assert.equal(await badge('anchor').innerText(), '33')

  // A failed refresh keeps the focused snapshot; opening the source list
  // retries the aggregate without requiring another library revision.
  const summariesBeforeFailure = incomingReads.filter((r) => r.id === a && r.mode === 'counts').length
  failCounts = true
  const failedSummary = page.waitForResponse((response) => {
    if (!response.url().endsWith('/api/rpc') || response.status() !== 503) return false
    const args = response.request().postDataJSON()
    return args.op === 'boardBacklinks' && args.mode === 'counts' && args.id === a
  })
  await badge('anchor').focus()
  await db.rpc('folder', { name: 'Incoming count retry' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await failedSummary
  await page.waitForFunction(() => {
    const badge = document.querySelector('.work-area .react-flow__node[data-id="anchor"] .block-incoming')
    return badge && !badge.hasAttribute('aria-busy') && badge === document.activeElement
  })
  assert.equal(await badge('anchor').innerText(), '33')
  await action('Входящие ссылки')
  await total(65)
  await page.waitForFunction(() => {
    const badge = document.querySelector('.work-area .react-flow__node[data-id="anchor"] .block-incoming')
    return badge && !badge.hasAttribute('aria-busy')
  })
  assert.equal(
    incomingReads.filter((r) => r.id === a && r.mode === 'counts').length,
    summariesBeforeFailure + 2
  )
  await page.keyboard.press('Escape')
  for (const baseline of blockBaselines) {
    const current = await read(baseline.id)
    assert.deepEqual(current.scene, baseline.scene, 'Badge gestures and navigation must not write the scene')
    assert.equal(current.version, baseline.version, 'Incoming lookups must not advance board versions')
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(outgoing, [], 'Previews must not request public images')
  console.log(
    'Board backlinks: board-wide and exact-block bounded pages; aggregate counts without source prefetch; keyboard, pointer, ink and touch badges; direction/Focus guards, progress isolation and source navigation/Back; stale revision/board cancellation; read-only scenes/versions/camera; local previews, overview routing and mobile layout passed'
  )
} finally {
  release?.()
  await browser?.close()
  await db.stop()
}
