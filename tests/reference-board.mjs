import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, result, start } from './fixture.mjs'
import { referenceBridge } from './reference-bridge.mjs'
import { closeMcpClients, connectToMcp } from './mcp-client.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const context = await browser.newContext({ locale: 'ru-RU', colorScheme: 'light', reducedMotion: 'reduce' })
context.setDefaultTimeout(7500)
const errors = [],
  writes = [],
  external = []
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
const example = (name) => path.join(dir, 'public/examples', name + '.jpg')
const rpc = (req) => req.url().endsWith('/api/rpc') && req.postDataJSON().op
let panel
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 3 })
  const scope = (await db.rpc('folder', { name: 'Этюды' })).id
  const initial = await db.rpc('state')
  const generation = initial.generation ?? initial.identity
  async function upload(name) {
    const query = new URLSearchParams({ name: name + '.jpg', generation, folder: scope, plan: 0, cover: 0 })
    const response = await fetch(db.base + '/api/file?' + query, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
      body: await readFile(example(name)),
    })
    if (!response.ok) throw Error(await response.text())
    return (await response.json()).ids[0]
  }
  const forest = await upload('forest'),
    morning = await upload('morning'),
    hall = await upload('hall')
  const board = await db.rpc('saveBoard', {
    name: 'Свет и воздух',
    generation,
    scope,
    scene: {
      nodes: [
        { id: 'mist', kind: 'card', item: forest, x: -210, y: -70, w: 340, h: 188, done: true },
        { id: 'dawn', kind: 'card', item: morning, x: 200, y: -70, w: 340, h: 188 },
        { id: 'note', kind: 'note', tone: 'paper', text: 'Туман над рекой', x: 205, y: 170, w: 210, h: 87 },
      ],
      edges: [{ id: 'light', from: 'mist', to: 'dawn', start: 'r', end: 'l' }],
    },
  })
  const pin = { kind: 'board', id: board.id, generation }
  const read = () => db.rpc('board', { id: board.id, generation })
  const original = await read()
  await referenceBridge(context, db, { sequence: 1, visible: true, pin })
  const main = await context.newPage()
  await main.goto(db.base)
  await main.getByRole('button', { name: 'Этюды', exact: true }).click()
  await main.getByRole('button', { name: 'Доска', exact: true }).click()
  await main.locator('.node-card[data-id=mist]').waitFor()
  panel = await context.newPage()
  await panel.setViewportSize({ width: 540, height: 424 })
  panel.on('request', (req) => {
    const url = new URL(req.url())
    if (url.protocol.startsWith('http') && url.origin !== db.base) external.push(url.origin)
    const op = rpc(req)
    if (op && !['state', 'watch', 'board', 'bodySearch', 'cardBody'].includes(op))
      writes.push(req.postDataJSON())
    if (url.pathname === '/api/file') writes.push({ op: 'upload', ...Object.fromEntries(url.searchParams) })
  })
  await panel.goto(db.base + '/?reference=1')
  const scene = panel.locator('.reference-scene')
  const canvas = scene.locator('canvas')
  const surface = scene.locator('svg')
  const B = (name) => panel.getByRole('button', { name, exact: true })
  const press = (key) => panel.keyboard.press(key)
  const next = (change) => panel.evaluate((args) => window.updateReference(args), change)
  const point = (x, y) =>
    surface.evaluate(
      (svg, [x, y]) => {
        const point = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM())
        return { x: point.x, y: point.y }
      },
      [x, y]
    )
  const ready = () => panel.locator('.reference-scene[aria-busy=false]').waitFor()
  const capture = async (label) => {
    if (process.env.POLKA_REFERENCE_ARTIFACTS)
      await panel.screenshot({ path: path.join(process.env.POLKA_REFERENCE_ARTIFACTS, label + '.png') })
  }
  async function write(op, run) {
    const [response] = await Promise.all([
      panel.waitForResponse((response) => rpc(response.request()) === op),
      run(),
    ])
    assert.ok(response.ok(), await response.text())
    await ready()
    return read()
  }
  async function drag(start, dx, dy, button = 'left', during) {
    await panel.mouse.move(start.x, start.y)
    await panel.mouse.down({ button })
    await panel.mouse.move(start.x + dx, start.y + dy, { steps: 5 })
    if (during) await during()
    await panel.mouse.up({ button })
  }
  async function transfer(type, name) {
    // All bytes are from this repository. No system clipboard operations.
    const bytes = (await readFile(example(name))).toString('base64')
    return surface.evaluate(
      (svg, { type, name, bytes }) => {
        const transfer = new DataTransfer()
        const event =
          type === 'paste'
            ? new ClipboardEvent(type, { clipboardData: transfer, bubbles: true, cancelable: true })
            : new DragEvent(type, {
                dataTransfer: transfer,
                clientX: 120,
                clientY: 224,
                bubbles: true,
                cancelable: true,
              })
        const data = event.clipboardData || event.dataTransfer
        const file = new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name + '.jpg', {
          type: 'image/jpeg',
        })
        data.items.add(file)
        data.setData('text/uri-list', 'https://example.invalid/ignore')
        return !svg.dispatchEvent(event)
      },
      { type, name, bytes }
    )
  }
  await canvas.waitFor()
  await capture('before')
  const start = await point(-30, 25)
  await drag(start, 37, 22)
  assert.ok(Math.abs((await point(-30, 25)).x - start.x - 37) < 1)
  await B('Вместить доску').click()
  await surface.evaluate((svg) =>
    svg.dispatchEvent(new WheelEvent('wheel', { deltaX: 20, deltaY: -25, bubbles: true, cancelable: true }))
  )
  await panel.waitForFunction((point) => {
    const projected = new DOMPoint(-30, 25).matrixTransform(
      document.querySelector('.reference-scene svg').getScreenCTM()
    )
    return Math.abs(projected.x - point.x + 20) < 1 && Math.abs(projected.y - point.y - 25) < 1
  }, start)
  await press('Shift+1')
  await surface.evaluate((svg, { x, y }) => {
    svg.dispatchEvent(
      new WheelEvent('wheel', {
        clientX: x,
        clientY: y,
        deltaY: -24,
        ctrlKey: true,
        cancelable: true,
        bubbles: true,
      })
    )
  }, start)
  await panel.waitForFunction(() => document.querySelector('.reference-scene svg').getScreenCTM().a > 0.68)
  const anchor = await point(-30, 25)
  assert.ok(Math.abs(anchor.x - start.x) < 2 && Math.abs(anchor.y - start.y) < 2)
  assert.ok((await point(240, 25)).x > start.x + 185)
  await B('Вместить доску').click()
  assert.ok(await transfer('paste', 'nodes'))
  await transfer('drop', 'spheres')
  await panel.getByText('Разблокируй доску, чтобы добавить изображения').waitFor()
  assert.deepEqual(writes, [])
  assert.deepEqual(await read(), original)
  const draft = 'polka.draft.' + generation + '.' + scope + '.' + board.id + '.test'
  await panel.evaluate(([key, file]) => localStorage.setItem(key, JSON.stringify(file)), [draft, original])
  await B('Разблокировать доску').click()
  await panel.getByText('Сначала сохрани правки на этой доске.').waitFor()
  await panel.evaluate((key) => localStorage.removeItem(key), draft)
  await B('Разблокировать доску').click()
  await B('Добавить с полки').waitFor()
  await capture('enabled')
  await panel.keyboard.down('Space')
  await drag(start, 12, 14)
  await panel.keyboard.up('Space')
  assert.ok(Math.abs((await point(-30, 25)).x - start.x - 12) < 1)
  await drag(start, -12, -14, 'middle')
  assert.ok(Math.abs((await point(-30, 25)).x - start.x) < 1)
  await drag(start, 13, 30, 'left', () => press('Escape'))
  await ready()
  assert.deepEqual(writes, [])
  const moved = await write('saveBoard', () =>
    drag(start, 17, 74, 'left', async () => {
      await surface.locator('rect').waitFor()
      await capture('during')
      assert.deepEqual(writes, [])
    })
  )
  const first = moved.scene.nodes[0]
  assert.ok(first.y > 0 && first.x > -210)
  assert.deepEqual(moved.scene.edges, original.scene.edges)
  assert.deepEqual(moved.scene.nodes.slice(1), original.scene.nodes.slice(1))
  assert.equal(first.done, true)
  await main.waitForFunction(({ x, y }) => {
    const node = document.querySelector('.node-card[data-id=mist]')
    const transform = node && new DOMMatrix(getComputedStyle(node).transform)
    return transform && Math.abs(transform.e - x) < 1 && Math.abs(transform.f - y) < 1
  }, first)
  await capture('after')
  const undone = await write('saveBoard', () => B('Отменить действие').click())
  assert.deepEqual(undone.scene, original.scene)
  const mod = await panel.evaluate(() => (/Mac/.test(navigator.platform) ? 'Meta' : 'Control'))
  assert.deepEqual((await write('saveBoard', () => press(mod + '+Shift+z'))).scene, moved.scene)
  assert.deepEqual((await write('saveBoard', () => press(mod + '+z'))).scene, original.scene)
  await B('Добавить с полки').click()
  const search = panel.getByRole('combobox')
  await search.fill('hall')
  await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await search.waitFor()
  await press('Escape')
  await search.waitFor({ state: 'hidden' })
  await press('a')
  await search.fill('hall')
  await panel.getByRole('option', { name: 'hall.jpg' }).waitFor()
  const placed = await write('placeBoardCards', () => press('Enter'))
  assert.equal(placed.scene.nodes.at(-1).item, hall)
  await main.locator('.node-card[data-id="' + placed.scene.nodes.at(-1).id + '"]').waitFor()
  await B('Добавить с полки').click()
  await search.fill('hall')
  await press('Enter')
  await panel.getByText('Уже на доске «Свет и воздух»').waitFor()
  assert.equal((await read()).version, placed.version)
  await transfer('dragover', 'nodes')
  await scene.locator('.reference-message').filter({ hasText: 'Добавить на доску' }).waitFor()
  await capture('drop')
  const dropped = await write('placeBoardCards', () => transfer('drop', 'nodes'))
  assert.equal(dropped.scene.nodes.length, 5)
  await capture('dropped')
  const pasted = await write('placeBoardCards', () => transfer('paste', 'spheres'))
  assert.equal(pasted.scene.nodes.length, 6)
  const input = panel.locator('input[type=file]')
  const chooser = panel.waitForEvent('filechooser')
  await B('Добавить изображение').click()
  await (
    await chooser
  ).setFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image') })
  await panel.getByText('Выбери изображение PNG, JPG, WebP, GIF или BMP').waitFor()
  await input.setInputFiles(example('spheres'))
  await panel.getByText('Уже на доске «Свет и воздух»').waitFor()
  const lib = await db.rpc('state')
  assert.equal(lib.items.length, 5)
  for (const item of lib.items) assert.equal(item.folder, scope)
  const removed = await write('placeBoardCards', () => B('Отменить действие').click())
  assert.deepEqual(removed.scene, dropped.scene)
  await panel.getByText('Изображения остались на полке').waitFor()
  assert.equal((await db.rpc('state')).items.length, 5)
  // The file dialog takes multiple user-picked images. Crop, URL and text
  // from a drag or paste never turn into independent network requests.
  const pixels = await panel.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 124
    canvas.height = 96
    const paint = canvas.getContext('2d')
    return ['#d3a474', '#223b49'].map((color) => {
      paint.fillStyle = color
      paint.fillRect(0, 0, 124, 96)
      return canvas.toDataURL().split(',')[1]
    })
  })
  const batch = await write('placeBoardCards', () =>
    input.setInputFiles(
      pixels.map((data, i) => ({
        name: 'color-' + i + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      }))
    )
  )
  assert.equal(batch.scene.nodes.length, removed.scene.nodes.length + 2)
  assert.deepEqual((await write('placeBoardCards', () => press(mod + '+z'))).scene, removed.scene)
  const mcp = await connectToMcp(db, { access: 'read_write' })
  assert.equal((await mcp.call('library_overview')).access, 'read_write')
  assert.equal((await mcp.call('search_materials', { query: 'forest.jpg' })).items[0].id, forest)
  const before = await mcp.call('read_board', { id: board.id, generation, full: true })
  assert.deepEqual(
    before.scene.nodes.map((n) => n.id),
    removed.scene.nodes.map((n) => n.id)
  )
  // Hold a local save until a second client has moved a different block.
  // The conflict must not overwrite that client, or enable stale undo.
  const release = Promise.withResolvers()
  await panel.route('**/api/rpc', async (route) => {
    if (rpc(route.request()) === 'saveBoard') await release.promise
    await route.continue()
  })
  const origin = await point(-30, 25)
  await Promise.all([panel.waitForRequest((req) => rpc(req) === 'saveBoard'), drag(origin, 6, 24)])
  const update = {
    id: board.id,
    generation,
    expected_version: before.version,
    operations: [{ op: 'move_node', id: 'dawn', x: 200, y: 15 }],
  }
  await mcp.call('patch_board', { ...update, validate: true, dry_run: true })
  const patched = await mcp.call('patch_board', update)
  const rejected = panel.waitForResponse((response) => rpc(response.request()) === 'saveBoard')
  release.resolve()
  assert.equal((await rejected).ok(), false)
  await panel.unroute('**/api/rpc')
  await panel.getByText('Доска изменилась в другом окне').waitFor()
  await ready()
  const fresh = await read()
  assert.equal(fresh.version, patched.version)
  assert.deepEqual(fresh.scene.nodes[0], original.scene.nodes[0])
  assert.equal(fresh.scene.nodes[1].y, 15)
  assert.ok(await B('Отменить действие').isDisabled())
  await main.waitForFunction(() => {
    const node = document.querySelector('.node-card[data-id=dawn]')
    return node && new DOMMatrix(getComputedStyle(node).transform).f === 15
  })
  await panel.setViewportSize({ width: 320, height: 236 })
  await panel.emulateMedia({ colorScheme: 'dark' })
  await panel.locator('html.dark').waitFor()
  for (const locale of ['en', 'es', 'de', 'fr', 'pt-BR', 'ja', 'zh-CN', 'ru']) {
    await main.evaluate((value) => localStorage.setItem('polka.language', value), locale)
    await panel.waitForFunction((value) => document.documentElement.lang === value, locale)
    assert.ok(
      await panel.evaluate(() =>
        ['.reference-header', '.reference-footer', '.reference-tools'].every((selector) => {
          const node = document.querySelector(selector)
          return node.scrollWidth <= node.clientWidth
        })
      ),
      locale
    )
  }
  await capture('small-dark')
  await B('Заблокировать доску').click()
  assert.equal(await input.count(), 0)
  await press('Escape')
  await scene.waitFor({ state: 'detached' })
  await next({})
  await B('Разблокировать доску').waitFor()
  await canvas.waitFor()
  await B('Разблокировать доску').click()
  const empty = await db.rpc('saveBoard', {
    generation,
    scope,
    name: 'Подборка',
    scene: { nodes: [], edges: [] },
  })
  await next({ pin: { ...pin, id: empty.id } })
  await panel.getByText('На доске пока ничего нет').waitFor()
  await B('Разблокировать доску').click()
  await panel.getByText('Перетащи или вставь изображения').waitFor()
  await Promise.all([
    panel.waitForResponse((response) => rpc(response.request()) === 'placeBoardCards'),
    transfer('drop', 'forest'),
  ])
  await canvas.waitFor()
  const emptyRead = () => db.rpc('board', { id: empty.id, generation })
  const filled = await emptyRead()
  assert.deepEqual(
    filled.scene.nodes.map((n) => n.item),
    [forest]
  )
  // A library switch while an upload is held cannot continue placement.
  const allowUpload = Promise.withResolvers()
  await panel.route('**/api/file?*', async (route) => {
    const response = await route.fetch()
    await allowUpload.promise
    await route.fulfill({ response }).catch(() => {})
  })
  await Promise.all([panel.waitForRequest('**/api/file?*'), transfer('paste', 'morning')])
  await panel.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'polka.remote' })))
  await scene.waitFor({ state: 'detached' })
  allowUpload.resolve()
  await panel.unrouteAll({ behavior: 'wait' })
  await next({ pin })
  await B('Разблокировать доску').waitFor()
  await canvas.waitFor()
  assert.deepEqual(await emptyRead(), filled)
  for (const write of writes) {
    assert.equal(write.generation, generation)
    if (write.op === 'upload') {
      assert.equal(write.folder, String(scope))
      assert.equal(write.cover, '0')
      assert.equal(write.plan, '0')
    } else {
      assert.ok(['saveBoard', 'placeBoardCards'].includes(write.op))
      assert.ok([board.id, empty.id].includes(write.id))
      assert.ok(write.version > 0)
      assert.equal(write.scope, scope)
    }
  }
  assert.ok(await panel.evaluate(() => window.calls.every((call) => !call.name.includes('clipboard'))))
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    'REFERENCE BOARD PASS · locked camera, guarded moves, undo/redo, shelf, images, drop and synthetic paste, main window, MCP conflict, eight languages, library switch'
  )
} catch (error) {
  console.error(error, errors)
  await panel?.screenshot({ path: path.join(result, 'reference-board-failure.png') })
  process.exitCode = 1
} finally {
  await closeMcpClients()
  await browser.close()
  await db.stop()
}
