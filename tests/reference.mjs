import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, result, start } from './fixture.mjs'
import { referenceBridge } from './reference-bridge.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const context = await browser.newContext({
  locale: 'ru-RU',
  colorScheme: 'light',
  reducedMotion: 'reduce',
  hasTouch: true,
})
const errors = []
const requests = []
const external = []
let panel, replacement
context.setDefaultTimeout(7500)
context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
await referenceBridge(context, db)
try {
  await db.rpc('previews', { done: false })
  const project = (await db.rpc('folder', { name: 'Свет' })).id
  const child = (await db.rpc('folder', { name: 'Север', folder: project })).id
  const other = (await db.rpc('folder', { name: 'Пейзажи' })).id
  const upload = await fetch(db.base + '/api/file?name=Forest.jpg&folder=' + child + '&plan=0&cover=0', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
    body: await readFile(path.join(dir, 'public/examples/forest.jpg')),
  })
  assert.ok(upload.ok)
  const photo = (await upload.json()).ids[0]
  const [note, long] = (
    await db.rpc('add', {
      folder: other,
      items: [
        { title: 'Дымка', body: 'За дальним лесом' },
        {
          title: 'Проба цвета',
          body: 'Наблюдения за светом. '.repeat(4000) + 'В конце перламутровый оттенок.',
        },
      ],
    })
  ).ids
  const initial = await db.rpc('state')
  const generation = initial.generation ?? initial.identity
  const board = await db.rpc('saveBoard', {
    generation,
    scope: child,
    name: 'Окружение',
    scene: {
      nodes: [
        { id: 'right', kind: 'card', item: note, x: 300, y: -100, w: 220, h: 175 },
        { id: 'left', kind: 'card', item: photo, x: -150, y: -100, w: 340, h: 200 },
        { id: 'post', kind: 'note', text: 'Задний план', tone: 'mint', x: 10, y: 160, w: 170, h: 90 },
      ],
      edges: [{ id: 'one', from: 'left', to: 'right', start: 'r', end: 'l' }],
    },
  })
  await db.rpc('saveBoard', { generation, scope: other, name: 'Окружение', scene: { nodes: [], edges: [] } })
  const original = await db.rpc('board', { id: board.id, generation })
  const before = await db.rpc('state')
  const pin = (kind, id) => ({ kind, id, generation })
  const menuItem = (page, name) => page.getByRole('menuitem', { name, exact: true })
  // A URL parameter does not turn a normal browser tab into a native panel.
  const web = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  web.setDefaultTimeout(7500)
  await web.addInitScript(() => localStorage.setItem('polka.language', 'ru'))
  await web.goto((await db.link()).replace('/#pass=', '/?reference=1#pass='))
  await web.getByRole('button', { name: 'Главное меню' }).click()
  await web.getByRole('menu').waitFor()
  assert.equal(await menuItem(web, 'Окно референса').count(), 0)
  await web.keyboard.press('Escape')
  await web.getByRole('menu').waitFor({ state: 'hidden' })
  await web.locator('.material').filter({ hasText: 'Дымка' }).locator('.material-body').press('Shift+F10')
  await web.getByRole('menuitem', { name: 'Открыть карточку' }).waitFor()
  assert.equal(await menuItem(web, 'Закрепить поверх окон').count(), 0)
  assert.equal(await web.locator('.reference-window').count(), 0)
  await web.close()
  const main = await context.newPage()
  await main.goto(db.base)
  const noteCard = main.getByRole('button', { name: 'Дымка', exact: true })
  await noteCard.waitFor()
  await main.getByRole('button', { name: 'Главное меню' }).click()
  await menuItem(main, 'Окно референса').click()
  await noteCard.click({ button: 'right' })
  await menuItem(main, 'Закрепить поверх окон').click()
  await main.waitForFunction(() => window.calls.filter((c) => c.name === 'reference').length === 2)
  assert.deepEqual(
    await main.evaluate(() => window.calls.filter((c) => c.name === 'reference').map((c) => c.args.pin)),
    [null, pin('item', note)]
  )
  await main.locator('.drawer .tree-target').filter({ hasText: 'Свет' }).first().click()
  await main.getByRole('button', { name: 'Доска', exact: true }).click()
  await main.getByRole('button', { name: 'Действия с доской' }).click()
  assert.ok(await menuItem(main, 'Закрепить поверх окон').isDisabled())
  await main.keyboard.press('Escape')
  await main.locator('.board-chooser').click()
  await main.locator('.board-entry[data-board-id="' + board.id + '"] .tree-target').click()
  await main.locator('.node-card').first().waitFor()
  await main.getByRole('button', { name: 'Действия с доской' }).click()
  await menuItem(main, 'Закрепить поверх окон').click()
  await main.waitForFunction(() => window.calls.filter((c) => c.name === 'reference').length === 3)
  const selectedBoard = await main.evaluate(
    () => window.calls.filter((c) => c.name === 'reference').at(-1).args.pin
  )
  assert.equal(selectedBoard.kind, 'board')
  assert.equal(selectedBoard.generation, generation)
  panel = await context.newPage()
  await panel.setViewportSize({ width: 540, height: 424 })
  panel.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && url.origin !== db.base) external.push(url.origin)
    if (url.pathname === '/api/rpc') requests.push(request.postDataJSON().op)
  })
  await panel.goto(db.base + '/?reference=1')
  const search = panel.getByRole('combobox')
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const press = (key) => panel.keyboard.press(key)
  const title = panel.locator('.reference-title')
  const next = (args) => panel.evaluate((args) => window.updateReference(args), args)
  const canvas = panel.locator('.reference-scene canvas')
  const picture = panel.locator('.reference-photo img')
  const full = panel.locator('.reference-text')
  const calls = (name) =>
    panel.evaluate((name) => window.calls.filter((c) => c.name === name).map((c) => c.args), name)
  await search.waitFor()
  assert.equal((await calls('reference_present'))[0].picker, true)
  assert.equal(await panel.locator('.app-shell').count(), 0)
  assert.equal(requests.includes('board'), false)
  const twins = panel.getByRole('option', { name: 'Окружение' })
  assert.equal(await twins.count(), 2)
  assert.deepEqual(
    (await twins.locator('small').allTextContents()).sort(),
    ['Пейзажи', 'Свет › Север'].sort()
  )
  await search.fill('Север окруж')
  await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await search.waitFor()
  await press('Enter')
  await canvas.waitFor()
  assert.equal(await title.locator('small').textContent(), 'Свет › Север')
  assert.equal(await button('Листать · 2').count(), 1)
  const slider = panel.getByRole('slider')
  await slider.focus()
  await press('ArrowLeft')
  assert.equal(await slider.inputValue(), '99')
  assert.equal((await calls('reference_opacity')).at(-1).opacity, 99)
  // Scene geometry, including negative coordinates. The leftmost block is
  // second in saved order. This must not be a row of catalog thumbnails.
  const point = await panel.locator('.reference-scene svg').evaluate((svg) => {
    const location = new DOMPoint(20, 0).matrixTransform(svg.getScreenCTM())
    return { x: location.x, y: location.y }
  })
  await panel.mouse.click(point.x, point.y)
  await picture.waitFor()
  assert.equal(await title.locator('strong').textContent(), 'Forest.jpg')
  assert.equal(await panel.locator('.reference-pager span').textContent(), '2 / 2')
  // A slow full-size image must not stretch the thumbnail to 100%, drop
  // keyboard focus or require a second thumbnail request to cancel zoom.
  const source = initial.items.find((row) => row.id === photo)
  const originalPath = '**/api/media/' + (source.originalCover || source.attachment)
  const fit = button('Увеличить до 100%')
  const thumb = await picture.getAttribute('src')
  let releasePhoto
  const pendingPhoto = new Promise((resolve) => {
    releasePhoto = resolve
  })
  await panel.route(originalPath, async (route) => {
    await pendingPhoto
    await route.continue().catch(() => {})
  })
  await fit.focus()
  const requestedPhoto = panel.waitForRequest(originalPath)
  await press('Enter')
  await requestedPhoto
  await panel.locator('.reference-photo button[aria-busy=true]:focus').waitFor()
  assert.equal(await picture.getAttribute('src'), thumb)
  assert.equal(await panel.locator('.reference-photo .actual').count(), 0)
  await press('Space')
  await fit.waitFor()
  await panel.unroute(originalPath)
  releasePhoto()
  assert.equal(await picture.getAttribute('src'), thumb)
  await press('Enter')
  await panel.waitForFunction(() => document.querySelector('.reference-photo .actual img')?.naturalWidth > 0)
  assert.ok(
    await picture.evaluate(
      (img) => img.width === img.naturalWidth && img.width > img.closest('.reference-photo').clientWidth
    )
  )
  assert.equal(await panel.locator('.reference-photo .actual:focus').count(), 1)
  assert.notEqual(await picture.getAttribute('src'), thumb)
  await button('Вписать в окно').click()
  assert.equal(await picture.getAttribute('src'), thumb)
  // A damaged original must still let the reader return to the cached cover.
  await panel.route(originalPath, (route) =>
    route.fulfill({ contentType: 'image/jpeg', body: 'invalid image' })
  )
  await fit.click()
  await panel.getByRole('alert').filter({ hasText: 'Не удалось показать изображение' }).waitFor()
  await button('Вписать в окно').click()
  assert.equal(await picture.getAttribute('src'), thumb)
  await panel.unroute(originalPath)
  await press('ArrowLeft')
  await full.getByText('За дальним лесом').waitFor()
  await press('ControlOrMeta+k')
  await search.fill('несуществующий материал')
  await panel.getByText('Ничего не найдено').waitFor()
  await press('Escape')
  await full.waitFor()
  await press('Escape')
  await canvas.waitFor()
  await button('Листать · 2').tap()
  await full.waitFor()
  await press('Escape')
  await press('Escape')
  await panel.locator('.reference-window').waitFor({ state: 'detached' })
  assert.equal((await calls('reference_hide')).length, 1)
  await next({})
  await canvas.waitFor()
  assert.equal((await calls('reference_present')).at(-1).picker, false)
  assert.equal(await slider.inputValue(), '99')
  await title.click()
  await button('Материалы').click()
  await search.fill('перламутровый')
  await panel.getByRole('option', { name: 'Проба цвета' }).waitFor()
  await press('Enter')
  await full.getByText(/В конце перламутровый оттенок/).waitFor()
  assert.ok(requests.includes('bodySearch') && requests.includes('cardBody'))
  await panel.setViewportSize({ width: 360, height: 320 })
  await panel.emulateMedia({ colorScheme: 'dark' })
  // A transient media error must retry the exact same hash without
  // requiring a new pin or leaving the user with an endless spinner.
  const mediaPath = '**/api/media/' + initial.items.find((row) => row.id === photo).cover
  let coverReads = 0
  await panel.route(mediaPath, (route) =>
    ++coverReads === 1
      ? route.fulfill({ status: 500, json: { error: 'Temporary cover failure' } })
      : route.continue()
  )
  await next({ pin: pin('item', photo) })
  await panel.getByRole('alert').filter({ hasText: 'Не удалось показать изображение' }).waitFor()
  await button('Повторить').click()
  await picture.waitFor()
  await panel.waitForFunction(() => document.querySelector('.reference-photo img')?.naturalWidth > 0)
  assert.equal(coverReads, 2)
  await panel.unroute(mediaPath)
  await panel.locator('html.dark').waitFor()
  assert.equal(await slider.inputValue(), '99')
  await next({ sequence: 1, pin: pin('item', long) })
  await picture.waitFor()
  assert.equal(await panel.evaluate(() => document.documentElement.scrollWidth), 360)
  const mcp = await connectToMcp(db, { readonly: true })
  await inspectTools(mcp.send, 1)
  assert.equal((await mcp.call('library_overview')).access, 'read')
  assert.equal((await mcp.call('search_materials', { query: 'Дымка' })).items[0].id, note)
  const fromMcp = await mcp.call('read_board', { id: board.id, generation, full: true })
  assert.deepEqual(
    fromMcp.scene.nodes.map((n) => n.id),
    original.scene.nodes.map((n) => n.id)
  )
  assert.equal(
    (await mcp.call('read_material', { id: note, board_id: board.id, node_id: 'right' })).title,
    'Дымка'
  )
  assert.equal((await db.rpc('state')).rev, before.rev)
  assert.deepEqual(await db.rpc('board', { id: board.id, generation }), original)
  await next({ pin: pin('board', board.id) })
  await canvas.waitFor()
  const painted = await canvas.elementHandle()
  await db.rpc('folder', { id: project, name: 'Цвет и свет' })
  await title.getByText('Цвет и свет › Север').waitFor()
  assert.ok(
    await painted.evaluate((node) => node.isConnected),
    'Renaming a folder must not fetch board covers again'
  )
  await button('Листать · 2').click()
  await full.waitFor()
  const memberPin = (await calls('reference_select')).at(-1).pin
  assert.deepEqual(memberPin.member, { node: 'right', item: note })
  await db.rpc('agentAccess', { id: 3 })
  const peer = await connectToMcp(db, { access: 'read_write' })
  const current = await peer.call('read_material', { id: note })
  await peer.call('update_material', {
    generation,
    id: note,
    expected_version: current.version,
    title: 'Дальняя дымка',
  })
  await full.getByText('Дальняя дымка', { exact: true }).waitFor()
  assert.equal((await db.rpc('board', { id: board.id, generation })).version, original.version)
  await press('Escape')
  await canvas.waitFor()
  const beforePin = (await calls('reference_present')).length
  await next({ pin: pin('item', photo) })
  await picture.waitFor()
  await db.rpc('trash', { ids: [photo], trashed: true })
  await panel.evaluate(() => window.dispatchEvent(new Event('focus')))
  await search.waitFor()
  assert.equal(await picture.count(), 0)
  assert.equal(await panel.getByRole('option', { name: 'Forest.jpg' }).count(), 0)
  // A valid pin and its subsequent background removal leave the editor active.
  const presentations = async () => (await calls('reference_present')).slice(beforePin).map((p) => p.picker)
  assert.deepEqual(await presentations(), [false])
  await next({ pin: pin('item', long) })
  await full.waitFor()
  await press('Escape')
  await panel.locator('.reference-window').waitFor({ state: 'detached' })
  await db.rpc('trash', { ids: [long], trashed: true })
  // Hide during the first catalog read. Its late response cannot activate
  // the picker or clear the native pin before the next explicit reveal.
  const pending = Promise.withResolvers()
  await panel.route('**/api/rpc', (route) => pending.resolve(route), { times: 1 })
  await next({})
  const delayed = await pending.promise
  assert.equal(delayed.request().postDataJSON().op, 'state')
  await next({ visible: false })
  await panel.locator('.reference-window').waitFor({ state: 'detached' })
  await delayed.fulfill({ json: await db.rpc('state') })
  assert.deepEqual(await presentations(), [false, false])
  await next({})
  await search.and(panel.locator(':focus')).waitFor()
  const dropped = (await calls('reference_select')).at(-1)
  assert.equal(dropped.pin, null)
  assert.equal(dropped.sequence, (await calls('reference_present')).at(-1).sequence)
  assert.deepEqual(await presentations(), [false, false, true])
  await panel.keyboard.type('Test')
  assert.equal(await search.inputValue(), 'Test')
  // A stale saved scene response must not overwrite a newer explicit pin.
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const waiting = panel.waitForRequest(
    (req) => req.url().endsWith('/api/rpc') && req.postDataJSON().op === 'board'
  )
  await panel.route('**/api/rpc', async (route) => {
    if (route.request().postDataJSON().op !== 'board') return route.continue()
    await gate
    await route.fulfill({ json: original }).catch(() => {})
  })
  await next({ pin: pin('board', board.id) })
  await waiting
  await next({ pin: pin('item', note) })
  await full.waitFor()
  release()
  await panel.unroute('**/api/rpc')
  await full.waitFor()
  assert.equal(await canvas.count(), 0)
  await next({ pin: pin('board', board.id) })
  await canvas.waitFor()
  await button('Листать · 1').click()
  await full.waitFor()
  const latest = await db.rpc('board', { generation, id: board.id })
  await db.rpc('trashBoard', { generation, id: board.id, version: latest.version })
  await panel.evaluate(() => window.dispatchEvent(new Event('focus')))
  await search.waitFor()
  assert.equal(await full.count(), 0)
  await next({ pin: { kind: 'item', id: note, generation: 'another' } })
  await search.waitFor()
  assert.equal(await full.count(), 0)
  await next({ pin: pin('item', note) })
  await full.waitFor()
  await panel.route('**/api/rpc', (route) => route.fulfill({ status: 403, json: { error: 'No access' } }))
  await panel.evaluate(() => window.dispatchEvent(new Event('focus')))
  await panel.getByRole('alert').waitFor()
  assert.equal(await full.count(), 0)
  await panel.unroute('**/api/rpc')
  await button('Повторить').click()
  await search.waitFor()
  await next({ pin: pin('item', note) })
  await full.waitFor()
  await panel.route('**/api/rpc', (route) =>
    route.fulfill({ status: 500, json: { error: 'Temporary catalog failure' } })
  )
  await panel.evaluate(() => window.dispatchEvent(new Event('focus')))
  await panel.getByRole('alert').waitFor()
  await panel.unroute('**/api/rpc')
  await button('Повторить').click()
  await full.getByText('Дальняя дымка', { exact: true }).waitFor()
  // Keep the same origin and reuse numeric IDs in a different store.
  replacement = await start(await fresh())
  await replacement.rpc('previews', { done: false })
  await replacement.rpc('add', {
    items: Array.from({ length: 135 }, (_, i) => ({ title: 'Эскиз ' + (i + 1), body: 'Красный мак' })),
  })
  const replacementRoot = replacement.root
  const replacementKey = replacement.key
  await replacement.stop()
  await main.evaluate((conn) => localStorage.setItem('polka.remote', JSON.stringify(conn)), {
    base: db.base,
    key: replacementKey,
  })
  await panel.locator('.reference-window').waitFor({ state: 'detached' })
  await closeMcpClients()
  await db.stop()
  replacement = await start(replacementRoot, db.port)
  await next({})
  await search.waitFor()
  assert.equal(await full.count(), 0)
  await panel.getByRole('option', { name: 'Эскиз 135', exact: true }).waitFor()
  assert.ok((await panel.getByRole('option').count()) < 65)
  const results = panel.getByRole('listbox')
  await results.evaluate((node) => (node.scrollTop = node.scrollHeight))
  await panel.getByRole('option', { name: 'Эскиз 1', exact: true }).waitFor()
  await search.fill('Эскиз 132')
  await panel.getByRole('option', { name: 'Эскиз 132', exact: true }).waitFor()
  await press('Enter')
  await full.getByText('Красный мак', { exact: true }).waitFor()
  await title.click()
  await panel.setViewportSize({ width: 320, height: 236 })
  for (const locale of ['en', 'es', 'de', 'fr', 'pt-BR', 'ja', 'zh-CN', 'ru']) {
    await main.evaluate((value) => localStorage.setItem('polka.language', value), locale)
    await panel.waitForFunction((value) => document.documentElement.lang === value, locale)
    assert.ok(
      await panel.locator('.reference-filters').evaluate((node) => node.scrollWidth <= node.clientWidth),
      locale
    )
  }
  await press('Escape')
  await full.waitFor()
  // The overview fetches at most 24 distinct thumbnails, not every original.
  // A duplicated cover consumes just one request. A later card still opens.
  const colors = await panel.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const paint = canvas.getContext('2d')
    return Array.from({ length: 27 }, (_, i) => {
      paint.fillStyle = 'hsl(' + i * 13 + ' 90% 50%)'
      paint.fillRect(0, 0, 64, 64)
      return canvas.toDataURL()
    })
  })
  const { ids } = await replacement.rpc('add', {
    items: [colors[0], ...colors].map((screenshot, i) => ({ title: 'Образец ' + i, screenshot })),
  })
  const nextLibrary = await replacement.rpc('state')
  const nextGeneration = nextLibrary.generation ?? nextLibrary.identity
  const samples = await replacement.rpc('saveBoard', {
    generation: nextGeneration,
    name: 'Палитра',
    scene: {
      edges: [],
      nodes: ids.map((item, i) => ({
        item,
        kind: 'card',
        id: 'n' + i,
        x: 140 * (i % 7),
        y: 176 * Math.floor(i / 7),
        w: 120,
        h: 150,
      })),
    },
  })
  const covers = ids.map((id) => nextLibrary.items.find((row) => row.id === id).cover)
  assert.equal(new Set(covers).size, 27)
  const loaded = []
  panel.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/api/media/')) loaded.push(url.pathname.split('/').pop())
  })
  await next({ pin: { kind: 'board', id: samples.id, generation: nextGeneration } })
  await canvas.waitFor()
  assert.deepEqual(loaded, Array.from(new Set(covers)).slice(0, 24))
  await press('ArrowLeft')
  await picture.waitFor()
  assert.equal(loaded.at(-1), covers.at(-1))
  assert.equal(await panel.locator('.reference-pager span').textContent(), '28 / 28')
  assert.deepEqual(
    requests.filter((op) => !['state', 'watch', 'board', 'bodySearch', 'cardBody'].includes(op)),
    []
  )
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    'REFERENCE PASS · isolated bridge, native entry points, saved scene, catalog paths, bounded covers, live edits and removals, denied access, generation switch, MCP, no writes'
  )
} catch (error) {
  console.error(errors)
  const page = panel ?? context.pages()[0]
  await page?.screenshot({ path: path.join(result, 'reference-failure.png') })
  throw error
} finally {
  await closeMcpClients()
  await browser.close()
  await replacement?.stop()
  await db.stop()
}
