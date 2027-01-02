import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 1 })
  const { generation, identity } = await db.rpc('state')
  const stamp = generation ?? identity
  const { id: folder } = await db.rpc('folder', { name: 'Этюды' })
  const { id: tag } = await db.rpc('createTag', { generation: stamp, name: 'Лес', color: '#137252' })
  const titles = {
    a: 'Свет сквозь ветви',
    b: 'Утренний туман',
    c: 'Золотые арки',
    d: 'Палитра',
    e: 'Школа света',
  }
  const add = async (id, name, tags = []) => {
    const {
      ids: [item],
    } = await db.rpc('add', {
      folder: id === 'c' ? 0 : folder,
      generation: stamp,
      items: [{ title: titles[id], body: 'Сравнить свет и тень.', tag_ids: tags }],
    })
    const photo = await fetch(db.base + '/examples/' + name + '.jpg')
    const response = await fetch(db.base + '/api/file?name=' + name + '.jpg&folder=0&plan=0&cover=' + item, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
      body: await photo.arrayBuffer(),
    })
    assert(photo.ok && response.ok)
    return item
  }
  const a = await add('a', 'forest', [tag])
  const b = await add('b', 'morning', [tag])
  const c = await add('c', 'hall')
  const {
    ids: [d, e],
  } = await db.rpc('add', {
    folder,
    items: [
      { title: titles.d, body: 'Графит' },
      { title: titles.e, url: 'https://lesson.invalid/light' },
    ],
  })
  const ids = { a, b, c, d, e }
  const card = (id, item, x, y) => ({ id, item, x, y, w: 232, h: 182, kind: 'card' })
  // Deliberately different from the library sort, with one cross-folder reference.
  const scene = {
    nodes: [
      card('a', a, 0, 0),
      card('b', b, 300, 0),
      { id: 'note', kind: 'note', text: 'Тени', x: 600, y: 0, w: 220, h: 160 },
      card('c', c, 0, 240),
      card('d', d, 300, 240),
      card('e', e, 600, 240),
    ],
    edges: [{ id: 'ab', from: 'a', to: 'b', start: 'r', end: 'l' }],
    pins: [{ tag }],
  }
  const { id } = await db.rpc('saveBoard', {
    generation: stamp,
    board_format: 4,
    scope: folder,
    name: 'Разбор света',
    scene,
  })
  const original = await db.rpc('board', { id })
  const { send, call } = await connectToMcp(db, { access: 'read' })
  await inspectTools(send, 1)
  const { library_id } = await call('library_overview')
  const read = () => call('read_board', { id, library_id })
  const before = await read()
  const materials = []
  for (const block of before.blocks) {
    if (!block.item) continue
    const item = await call('read_material', { library_id, id: block.item })
    materials.push(item.title)
  }
  assert.deepEqual(materials, Object.values(titles))
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 820 },
    reducedMotion: 'reduce',
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Verify the exact block reference without using the host clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.cardReference = value
        },
      },
    })
  })
  page.setDefaultTimeout(7500)
  const key = (name) => page.keyboard.press(name)
  const detail = page.locator('.card-dialog[data-state=open]')
  const node = (id) => page.locator('.react-flow__node[data-id="' + id + '"]')
  const open = page.getByRole('menuitem', { name: 'Открыть карточку', exact: true })
  const camera = () => page.locator('.react-flow__viewport').evaluate((el) => el.style.transform)
  const selection = () =>
    page.locator('.react-flow__node.selected').evaluateAll((nodes) => nodes.map((n) => n.dataset.id).sort())
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const thumb = (id) => detail.locator('.card-strip-thumb[data-card-id="' + ids[id] + '"]')
  const current = async (id, expected = 'abcde') => {
    await detail.waitFor()
    await page.waitForFunction(
      (title) => document.querySelector('.card-dialog[data-state=open] .detail-title')?.textContent === title,
      titles[id]
    )
    assert.equal(await detail.locator('.card-strip-pick').count(), 0)
    if (expected.length === 1) {
      await detail
        .locator('.card-strip-thumb:not([data-card-id="' + ids[id] + '"])')
        .first()
        .waitFor({ state: 'detached' })
      return
    }
    await thumb(id).and(page.locator('[aria-current=true]')).waitFor()
    assert.deepEqual(
      await detail
        .locator('.card-strip-thumb')
        .evaluateAll((buttons) => buttons.map((b) => Number(b.dataset.cardId))),
      [...expected].map((k) => ids[k])
    )
  }
  const closed = async (id) => {
    await detail.waitFor({ state: 'hidden' })
    await node(id).and(page.locator(':focus')).waitFor()
  }
  const back = async (id) => {
    await key('Escape')
    await closed(id)
  }
  const assertInactive = async () =>
    assert.equal(
      await page.locator('.card-dialog[data-state=open], .quick-preview[data-state=open]').count(),
      0
    )
  await page.goto(db.url)
  await page.locator('.drawer').getByRole('button', { name: 'Этюды', exact: true }).click()
  await page.getByRole('button', { name: 'Доска', exact: true }).click()
  await node('a').waitFor()
  await node('a').click()
  assert.equal(
    await page.locator('.board-options').getByRole('button', { name: 'Быстрый просмотр' }).count(),
    0
  )
  const start = await camera()
  await node('a').press('q')
  await assertInactive()
  await node('a').dispatchEvent('keydown', { code: 'Enter', key: 'Enter', isComposing: true })
  await assertInactive()
  await node('a').press('Enter')
  await current('a')
  const info = detail.locator('.card-info-toggle')
  await key('i')
  await detail.locator('.card-info-toggle[aria-expanded=false]').waitFor()
  await key('ArrowRight')
  await current('b')
  assert.equal(await info.getAttribute('aria-expanded'), 'false')
  await info.click()
  await detail.locator('.card-info-toggle[aria-expanded=true]').waitFor()
  await key('ArrowRight')
  await current('c')
  await key('ArrowRight')
  await current('d')
  await detail.getByText('Графит', { exact: true }).first().waitFor()
  await key('ArrowRight')
  await current('e')
  await key('ArrowRight')
  await current('e')
  await key('ArrowLeft')
  await current('d')
  await back('a')
  assert.equal(await camera(), start)
  assert.deepEqual(await selection(), ['a'])
  console.log('Board cards, cross-folder reference, plain note, link and original focus passed')

  await node('c').click({ modifiers: ['ControlOrMeta'] })
  await node('c').press('Enter')
  await current('c', 'ac')
  await detail.locator('.card-strip-prev').tap()
  await current('a', 'ac')
  await back('c')
  assert.deepEqual(await selection(), ['a', 'c'])
  await key('Escape')
  await node('a').press('Shift+F10')
  await open.waitFor()
  assert.equal(await open.locator('[data-slot=context-menu-shortcut]').textContent(), 'Enter')
  assert.equal(await page.getByRole('menuitem', { name: 'Быстрый просмотр', exact: true }).count(), 0)
  await open.click()
  await current('a')
  await detail.locator('.card-strip-next').tap()
  await current('b')
  // Actions apply to the displayed block. Escape still returns to the
  // block where the person started, even after moving through the strip.
  await detail.getByRole('button', { name: 'Ещё', exact: true }).click()
  const copies = page.getByRole('menuitem', { name: 'Копирование и экспорт', exact: true })
  const agent = page.getByRole('menuitem', { name: 'Скопировать ID для агента', exact: true })
  await copies.or(agent).first().waitFor()
  if (await copies.isVisible()) await copies.click()
  await agent.click()
  await page.waitForFunction(() => !!window.cardReference)
  assert.equal(
    await page.evaluate(() => window.cardReference),
    `Polka · library_id=${library_id} · material_id=${b} · board_id=${id} · node_id=b`
  )
  await back('a')
  await node('d').dblclick()
  await current('d')
  await back('d')
  await node('e').tap()
  await node('e').locator('.live-open').tap()
  await current('e')
  await back('e')
  await node('note').click({ button: 'right' })
  await page.getByRole('menu').waitFor()
  assert.equal(await open.count(), 0)
  await key('Escape')
  await page.getByRole('menu').waitFor({ state: 'hidden' })
  await key('ControlOrMeta+f')
  await page.locator('.board-find input').fill('q')
  await assertInactive()
  await key('Escape')
  await page.locator('.board-find').waitFor({ state: 'hidden' })
  console.log('Multi-selection, context action, touch, double-click and board find passed')

  await node('a').click()
  await key('f')
  await page.locator('.board-focus').waitFor()
  await node('d').press('Enter')
  await assertInactive()
  const zoomed = await camera()
  await node('a').press('Enter')
  await current('a', 'ab')
  await key('ArrowRight')
  await current('b', 'ab')
  await back('a')
  await page.locator('.board-focus').waitFor()
  assert.equal(await camera(), zoomed)
  await key('Shift+f')
  assert.equal(await node('d').isVisible(), false)
  await key('Enter')
  await current('a', 'ab')
  await back('a')
  await key('Shift+f')
  await node('d').press('Space')
  await page.locator('.focus-root[data-id=d]').waitFor()
  await node('d').press('Enter')
  await current('d', 'd')
  await back('d')
  await key('Escape')
  await page.locator('.board-focus').waitFor({ state: 'hidden' })
  assert.deepEqual(await selection(), ['a'])
  assert.deepEqual(await db.rpc('board', { id }), original)
  assert.deepEqual(await read(), before)
  console.log('Focus, hidden blocks, Space navigation and unchanged board passed')

  // A changed material tag can narrow a direction without changing the
  // board version. The strip must never show an excluded card.
  await page.locator('.direction-trigger').click()
  await page.locator('.direction-switcher').getByRole('button', { name: 'Лес', exact: true }).click()
  await page.locator('[data-id=d][inert]').waitFor({ state: 'attached' })
  await node('a').press('Enter')
  await current('a', 'ab')
  await db.rpc('setMaterialTags', { generation: stamp, ids: [b], tag_ids: [tag], mode: 'remove' })
  await refresh()
  await page.locator('[data-id=b][inert]').waitFor({ state: 'attached' })
  await current('a', 'a')
  await key('ArrowRight')
  await current('a', 'a')
  await back('a')
  await key('Escape')
  await page.locator('[data-id=d][inert]').waitFor({ state: 'detached' })
  assert.equal((await db.rpc('board', { id })).version, original.version)
  console.log('Card strip follows live material tags in the open direction')

  await node('a').press('F2')
  await current('a')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 780 })
  assert(
    await detail.evaluate(
      (dialog) =>
        dialog.scrollWidth <= dialog.clientWidth && document.documentElement.scrollWidth <= innerWidth
    )
  )
  await thumb('c').tap()
  await current('c')
  await page.setViewportSize({ width: 1280, height: 820 })
  await db.rpc('trash', { ids: [d], trashed: true })
  await refresh()
  await thumb('d').waitFor({ state: 'detached' })
  await current('c', 'abce')
  await call('read_material', { id: d, library_id }, true)
  await back('a')

  // A replaced scene invalidates old anchors, even in the same folder.
  await node('e').press('Enter')
  await current('e', 'abce')
  const updated = await db.rpc('board', { id })
  updated.scene.nodes = updated.scene.nodes.filter((n) => n.id !== 'e')
  await db.rpc('saveBoard', { ...updated, generation: stamp, board_format: 4 })
  await refresh()
  await node('e').waitFor({ state: 'detached' })
  await thumb('e').waitFor({ state: 'detached' })
  if (await detail.count()) await key('Escape')
  await detail.waitFor({ state: 'hidden' })
  await node('a').press('Enter')
  await current('a', 'abc')
  await back('a')
  assert.deepEqual(errors, [])
  console.log('BOARD CARD STRIP PASS · direct opening, mobile, trash and stale board')
} finally {
  await browser?.close()
  await closeMcpClients()
  await db.stop()
}
