import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const { ids } = await db.rpc('add', { items: [{ title: 'Card', body: 'Keep in library' }] })
  const nodes = [...'abcdef'].map((id, i) => ({
    id,
    kind: 'note',
    text: id.toUpperCase(),
    x: (i % 3) * 295,
    y: Math.floor(i / 3) * 280,
    w: 190,
    h: 150,
  }))
  Object.assign(nodes[3], { kind: 'card', item: ids[0], text: undefined })
  const edges = [{ id: 'de', from: 'd', to: 'e', start: 'r', end: 'l', dashed: true, text: 'Keep' }]
  const board = await db.rpc('saveBoard', { name: 'Board input', scene: { nodes, edges } })
  const scene = async () => (await db.rpc('board', { id: board.id })).scene
  async function saved(test) {
    for (let i = 0; i < 80; i++) {
      const current = await scene()
      if (test(current)) return current
      await wait(50)
    }
    assert.fail('Unexpected scene after save: ' + JSON.stringify(await scene()))
  }
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => '', writeText: async () => {} },
    })
  })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const node = (id) => page.locator('.react-flow__node[data-id="' + id + '"]')
  const port = (id, side) => node(id).locator('.port[data-handleid="' + side + '"]')
  const matrix = () =>
    page.locator('.react-flow__viewport').evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform)
      return { x: m.e, y: m.f, zoom: m.a }
    })
  const center = async (target, dx = 0, dy = 0) => {
    const rect = await target.boundingBox()
    return [rect.x + rect.width / 2 + dx, rect.y + rect.height / 2 + dy]
  }
  async function drag(from, to, button = 'left') {
    await page.mouse.move(...from)
    await page.mouse.down({ button })
    await page.mouse.move(...to, { steps: 6 })
  }
  const undo = () => page.keyboard.press('ControlOrMeta+z')
  await page.goto(db.url)
  await button('Доска').click()
  await node('a').waitFor()
  await button('Вместить доску').click()
  const pane = page.locator('.react-flow__pane')
  const [clientX, clientY] = await center(pane)
  const wheel = (deltaX, deltaY, options = {}, target = pane) =>
    target.dispatchEvent('wheel', {
      deltaX,
      deltaY,
      clientX,
      clientY,
      ...options,
    })

  const before = await matrix()
  const first = await node('a').boundingBox()
  const second = await node('b').boundingBox()
  const start = [first.x - 20, first.y - 20]
  const end = [second.x + second.width + 20, second.y + second.height + 20]
  const box = page.locator('.react-flow__selection')
  const selected = () =>
    page.locator('.react-flow__node.selected').evaluateAll((els) => els.map((el) => el.dataset.id).sort())
  const cursor = () => pane.evaluate((el) => getComputedStyle(el, '::before').cursor)
  assert.equal(await button('Указатель').getAttribute('aria-pressed'), 'true')
  assert.equal(await button('Рука').isVisible(), false)
  assert.equal(await cursor(), 'default')
  await drag(start, end)
  await box.waitFor()
  assert.deepEqual(await selected(), ['a', 'b'])
  // Changing the gesture halfway through used to leave a stuck rectangle.
  await page.keyboard.down('Space')
  await page.mouse.up()
  await page.keyboard.up('Space')
  await box.waitFor({ state: 'hidden' })
  assert.deepEqual(await selected(), ['a', 'b'])
  assert.deepEqual(await matrix(), before)
  await page.mouse.click(...start)
  assert.deepEqual(await selected(), [])
  // Shift also lets the selection start over a block instead of moving it.
  await page.keyboard.down('Shift')
  await drag(await center(node('a')), end)
  await page.mouse.up()
  await page.keyboard.up('Shift')
  assert.deepEqual(await selected(), ['a', 'b'])
  await page.mouse.click(...start)
  await node('c').click()
  for (const cancel of ['Escape', 'blur']) {
    await drag(start, end)
    await box.waitFor()
    if (cancel === 'Escape') await page.keyboard.press('Escape')
    else await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await box.waitFor({ state: 'hidden' })
    await page.mouse.up()
    await page.mouse.move(...start)
    assert.deepEqual(await selected(), ['c'])
  }
  await page.keyboard.press('Escape')

  // Space and middle-button drags must also work when starting on a block.
  for (const buttonName of ['left', 'middle']) {
    const from = await center(node('a'))
    await node('a').focus()
    if (buttonName === 'left') await page.keyboard.down('Space')
    await drag(from, [from[0] + 37, from[1] + 24], buttonName)
    await page.mouse.up({ button: buttonName })
    if (buttonName === 'left') await page.keyboard.up('Space')
    assert.deepEqual(await matrix(), { ...before, x: before.x + 37, y: before.y + 24 })
    assert.equal(await cursor(), 'default')
    await button('Вместить доску').click()
    assert.deepEqual(await node('a').boundingBox(), first)
    assert.deepEqual(await matrix(), before)
  }
  await page.keyboard.down('Space')
  assert.equal(await cursor(), 'grab')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal(await cursor(), 'default')
  await page.keyboard.up('Space')
  assert.equal((await db.rpc('board', { id: board.id })).version, board.version)

  await page.mouse.move(clientX, clientY)
  await page.mouse.wheel(21, -37)
  await page.waitForFunction((initialX) => {
    const viewport = document.querySelector('.react-flow__viewport')
    return new DOMMatrix(getComputedStyle(viewport).transform).e !== initialX
  }, before.x)
  const after = await matrix()
  assert.equal(after.zoom, before.zoom)
  assert.ok(Math.abs(after.x - before.x + 21) < 0.1 && Math.abs(after.y - before.y - 37) < 0.1)
  await wheel(0, -4, { ctrlKey: true })
  const pinched = await matrix()
  assert.ok(pinched.zoom > after.zoom)
  await wheel(0, 3, { deltaMode: 1 })
  const rolled = await matrix()
  assert.ok(rolled.zoom < pinched.zoom)
  // WebKit's desktop pinch reports scale relative to the gesture start.
  const gesture = (type, scale) =>
    pane.evaluate(
      (el, args) => {
        const event = new Event(args.type, { bubbles: true, cancelable: true })
        Object.assign(event, { scale: args.scale, clientX: args.clientX, clientY: args.clientY })
        el.dispatchEvent(event)
        return event.defaultPrevented
      },
      { type, scale, clientX, clientY }
    )
  assert.ok(await gesture('gesturestart', 1))
  assert.ok(await gesture('gesturechange', 1.05))
  await wheel(0, -3, { ctrlKey: true })
  assert.ok(await gesture('gesturechange', 1.1))
  await gesture('gestureend', 1.1)
  const apple = await matrix()
  assert.ok(Math.abs(apple.zoom - rolled.zoom * 1.1) < 0.0001)
  // React Flow emits the end of the earlier pan 150 ms after the last wheel event.
  await wait(220)
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('polka.camera.'))))
  )
  assert.ok(Math.abs(stored.zoom - apple.zoom) < 0.0001)
  await page.keyboard.press('p')
  const paint = page.locator('.paint-layer')
  await wheel(14, -25, {}, paint)
  const panned = await matrix()
  assert.equal(panned.zoom, apple.zoom)
  assert.ok(Math.abs(panned.x - apple.x + 14) < 0.1 && Math.abs(panned.y - apple.y - 25) < 0.1)
  await wheel(0, -4, { ctrlKey: true }, paint)
  const paintZoom = await matrix()
  assert.ok(Math.abs(paintZoom.zoom / panned.zoom - pinched.zoom / after.zoom) < 0.0001)
  await page.mouse.move(clientX, clientY)
  await page.mouse.down()
  await wheel(-45, 70, {}, paint)
  assert.deepEqual(await matrix(), paintZoom)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await button('Вместить доску').click()
  await node('a').dblclick()
  const editor = page.locator('.board-editor')
  await editor.waitFor()
  const editing = await matrix()
  await wheel(0, 38, {}, editor)
  await wheel(0, -3, { deltaMode: 1 }, editor)
  assert.deepEqual(await matrix(), editing)
  await page.keyboard.press('Escape')
  await editor.waitFor({ state: 'hidden' })

  const marker = page.locator('.snap-port')
  const source = () => center(port('a', 'r'))
  const target = () => center(node('b'), -45)
  await drag(await source(), await target())
  await marker.waitFor()
  const expected = await center(port('b', 'l'))
  const actual = await center(marker)
  assert.ok(Math.hypot(expected[0] - actual[0], expected[1] - actual[1]) < 2)
  await page.mouse.up()
  const linked = await saved((s) => s.edges.length === 2)
  const wire = linked.edges.find((e) => e.from === 'a')
  assert.deepEqual([wire.from, wire.start, wire.to, wire.end], ['a', 'r', 'b', 'l'])
  await drag(await source(), await target())
  await page.mouse.up()
  assert.equal(await page.locator('.react-flow__edge').count(), 2)
  await undo()
  await saved((s) => s.edges.length === 1)
  await drag(await source(), await center(port('b', 'b')))
  await marker.waitFor()
  await page.keyboard.press('Escape')
  await marker.waitFor({ state: 'hidden' })
  await page.mouse.up()
  await drag(await source(), await center(port('b', 't')))
  await page.mouse.up()
  await saved(
    (s) => s.edges.length === 2 && s.edges.some((e) => e.from === 'a' && e.to === 'b' && e.end === 't')
  )
  await undo()
  await saved((s) => s.edges.length === 1)

  const anchor = (type) => page.locator('.react-flow__edge[data-id="de"] .react-flow__edgeupdater-' + type)
  // Reconnect either end. The fixed end, id, label and style must survive.
  for (const [type, block] of [
    ['target', 'c'],
    ['source', 'a'],
  ]) {
    const sourceEnd = type === 'source'
    await drag(await center(anchor(type), sourceEnd ? 5 : -5), await center(node(block), 0, 25))
    await marker.waitFor()
    await page.mouse.up()
    const changed = await saved(
      (s) => s.edges.length === 1 && s.edges[0][sourceEnd ? 'from' : 'to'] === block
    )
    const edge = changed.edges[0]
    assert.equal(edge.id, 'de')
    assert.equal(edge.dashed, true)
    assert.equal(edge.text, 'Keep')
    assert.deepEqual(
      [edge.from, edge.start, edge.to, edge.end],
      sourceEnd ? ['a', 'b', 'e', 'l'] : ['d', 'r', 'c', 'b']
    )
    await undo()
    await saved((s) => s.edges.length === 1 && s.edges[0].from === 'd' && s.edges[0].to === 'e')
  }

  // Enclose a and d, clip b and e. The attached wire is included in the preview.
  await page.keyboard.press('e')
  await page.locator('.work-area.tool-erase').waitFor()
  const a = await node('a').boundingBox()
  const e = await node('e').boundingBox()
  const startBox = [a.x - 20, a.y - 20]
  const endBox = [e.x + 25, e.y + e.height + 16]
  const preview = page.locator('[data-erasing]')
  // The wire itself can be enclosed without erasing either endpoint.
  await drag([a.x + a.width - 15, e.y - 15], [e.x + 15, e.y + e.height + 15])
  await page.mouse.up()
  await saved((s) => s.nodes.length === 6 && !s.edges.length)
  await undo()
  await saved((s) => s.nodes.length === 6 && s.edges.length === 1)
  await drag(startBox, endBox)
  await page.locator('.erase-box').waitFor()
  await wheel(9, -12)
  await page.locator('.erase-box').waitFor({ state: 'hidden' })
  await page.mouse.up()
  assert.equal(await page.locator('.react-flow__node').count(), 6)
  await wheel(-9, 12)
  await drag(startBox, endBox)
  await pane.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 99, isPrimary: false })
  await page.locator('.erase-box').waitFor({ state: 'hidden' })
  await page.mouse.up()
  assert.equal(await page.locator('.react-flow__node').count(), 6)
  await drag(startBox, endBox)
  await page.locator('.erase-box').waitFor()
  assert.deepEqual(await preview.evaluateAll((els) => els.map((el) => el.dataset.id).sort()), [
    'a',
    'd',
    'de',
  ])
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.equal(await preview.count(), 0)
  assert.equal(await page.locator('.react-flow__node').count(), 6)
  await page.keyboard.press('e')
  await drag(endBox, startBox)
  await page.mouse.up()
  const erased = await saved((s) => s.nodes.length === 4 && !s.edges.length)
  assert.deepEqual(erased.nodes.map((n) => n.id).sort(), ['b', 'c', 'e', 'f'])
  assert.equal((await db.rpc('state')).items.length, 1)
  await undo()
  await saved((s) => s.nodes.length === 6 && s.edges.length === 1)
  await node('c').click()
  await saved((s) => s.nodes.length === 5 && s.nodes.every((n) => n.id !== 'c'))
  await undo()
  await saved((s) => s.nodes.length === 6)
  // Dimmed blocks are navigation targets only, even when fully enclosed.
  await page.keyboard.press('v')
  await node('d').click()
  await page.keyboard.press('f')
  await page.locator('.board-focus[role="toolbar"]').waitFor()
  await button('Соседи').click()
  await node('a').and(page.locator('.outside-focus')).waitFor()
  for (let i = 0; i < 4; i++) await button('Уменьшить').click()
  await page.keyboard.press('e')
  const d = await node('d').boundingBox()
  const dim = await node('a').boundingBox()
  await drag([dim.x - 12, dim.y - 12], [d.x + d.width + 12, d.y + d.height + 12])
  await page.locator('.erase-box').waitFor()
  assert.deepEqual(await preview.evaluateAll((els) => els.map((el) => el.dataset.id).sort()), ['d', 'de'])
  await page.mouse.up()
  const partial = await saved((s) => s.nodes.length === 5 && !s.edges.length)
  assert.ok(partial.nodes.some((n) => n.id === 'a'))
  await undo()
  await saved((s) => s.nodes.length === 6 && s.edges.length === 1)
  await page.keyboard.press('v')
  await page.keyboard.press('Escape')
  // In box-select mode React Flow forwards pointerup without a click count.
  await button('Вместить доску').click()
  await page.mouse.dblclick(...start)
  await editor.waitFor()
  await editor.fill('Новый стикер')
  await page.keyboard.press('Escape')
  await saved((s) => s.nodes.length === 7)
  await undo()
  await saved((s) => s.nodes.length === 6)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await button('Вместить доску').click()
  await button('Ластик').click()
  const compact = await node('b').boundingBox()
  await drag([compact.x - 6, compact.y - 6], [compact.x + compact.width + 6, compact.y + compact.height + 6])
  await page.locator('.erase-box').waitFor()
  assert.deepEqual(await preview.evaluateAll((els) => els.map((el) => el.dataset.id)), ['b'])
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('Board gestures, port snapping and area erasure passed')
} finally {
  await browser?.close()
  await db.stop()
}
