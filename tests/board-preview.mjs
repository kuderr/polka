import assert from 'node:assert/strict'
import { launchBrowser, pressTab } from './browser.mjs'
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
  const titles = { a: 'Свет сквозь ветви', b: 'Утренний туман', c: 'Золотые арки', d: 'Мягкий свет' }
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
  const d = await add('d', 'spheres')
  const {
    ids: [plain],
  } = await db.rpc('add', { folder, items: [{ title: 'Палитра', body: 'Графит' }] })
  const card = (id, item, x, y) => ({ id, item, x, y, w: 232, h: 182, kind: 'card' })
  // Deliberately different from the library sort, with one cross-folder reference.
  const scene = {
    nodes: [
      card('a', a, 0, 0),
      card('b', b, 300, 0),
      { id: 'note', kind: 'note', text: 'Тени', x: 600, y: 0, w: 220, h: 160 },
      card('c', c, 0, 240),
      card('d', d, 300, 240),
      card('plain', plain, 600, 240),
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
  const photos = []
  for (const block of before.blocks) {
    if (!block.item) continue
    const item = await call('read_material', { library_id, id: block.item })
    if (item.has_cover) photos.push(item.title)
  }
  assert.deepEqual(photos, Object.values(titles))
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 820 },
    reducedMotion: 'reduce',
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7500)
  const key = (name) => page.keyboard.press(name)
  const preview = page.locator('.quick-preview[data-state=open]')
  const detail = page.locator('.card-dialog[data-state=open]')
  const node = (id) => page.locator('.react-flow__node[data-id="' + id + '"]')
  const action = page.getByRole('menuitem', { name: 'Быстрый просмотр', exact: true })
  const camera = () => page.locator('.react-flow__viewport').evaluate((el) => el.style.transform)
  const selection = () =>
    page.locator('.react-flow__node.selected').evaluateAll((nodes) => nodes.map((n) => n.dataset.id).sort())
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const current = async (id, expected = 'abcd') => {
    await preview.locator('.image-viewer img').evaluate((img) => img.decode())
    assert.equal(await preview.locator('.preview-heading strong').innerText(), titles[id])
    assert.deepEqual(
      await preview
        .locator('.preview-thumbnail')
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('aria-label'))),
      [...expected].map((name) => titles[name])
    )
    assert.equal(await preview.getByRole('button', { name: 'Выбрать карточку' }).count(), 0)
  }
  const closed = async (id) => {
    await preview.waitFor({ state: 'hidden' })
    await detail.waitFor({ state: 'hidden' })
    await node(id).and(page.locator(':focus')).waitFor()
  }
  const assertInactive = async () => assert.equal(await preview.count(), 0)
  const full = async (id) => {
    await detail.getByText(titles[id], { exact: true }).first().waitFor()
    await key('Escape')
    await closed(id)
  }
  await page.goto(db.url)
  await page.locator('.drawer').getByRole('button', { name: 'Этюды', exact: true }).click()
  await page.getByRole('button', { name: 'Доска', exact: true }).click()
  await node('a').waitFor()
  await node('a').click()
  const start = await camera()
  // Keep the board tile visible until a slow original is decoded.
  const first = (await db.rpc('state')).items.find((item) => item.id === a)
  const originalUrl = db.base + '/api/media/' + (first.originalCover || first.cover)
  const tile = await node('a')
    .locator('.preview img.remote[src]')
    .evaluate(async (img) => {
      await img.decode()
      return img.currentSrc
    })
  const gate = Promise.withResolvers()
  await page.route(originalUrl, async (route) => {
    await gate.promise
    await route.continue()
  })
  await page.locator('.board-options').getByRole('button', { name: 'Быстрый просмотр', exact: true }).tap()
  const cover = preview.locator('.preview-image > img.remote')
  assert.equal(await cover.getAttribute('src'), tile)
  assert.equal(await preview.locator('.preview-thumbnail img').first().getAttribute('src'), tile)
  gate.resolve()
  await current('a')
  await page.unroute(originalUrl)
  await key('Escape')
  await closed('a')
  await node('a').focus()
  await node('a').dispatchEvent('keydown', { code: 'KeyQ', key: 'й', isComposing: true })
  await assertInactive()
  await node('a').dispatchEvent('keydown', { code: 'KeyQ', key: 'й' })
  await current('a')
  await pressTab(page)
  await preview.locator('.preview-heading button:focus').waitFor()
  await key('Space')
  await preview.locator('.image-viewer .actual').waitFor()
  await key('Enter')
  await preview.locator('.image-viewer .actual').waitFor({ state: 'hidden' })
  await key('ArrowRight')
  await current('b')
  await key('Space')
  await key('x')
  await key('j')
  await current('c')
  await key('Enter')
  await full('c')
  assert.equal(await camera(), start)
  assert.deepEqual(await selection(), ['a'])
  await key('q')
  await current('c')
  await key('k')
  await key('i')
  await full('b')
  assert.deepEqual(await selection(), ['a'])
  await key('Enter')
  await full('b')
  console.log('Focus, camera, cross-folder preview and both open shortcuts passed')

  await node('a').click()
  await node('c').click({ modifiers: ['ControlOrMeta'] })
  await node('c').press('q')
  await current('c', 'ac')
  await key('Home')
  await current('a', 'ac')
  await key('q')
  await closed('a')
  assert.deepEqual(await selection(), ['a', 'c'])
  await node('a').press('Shift+F10')
  await action.waitFor()
  assert.equal(await action.locator('[data-slot=context-menu-shortcut]').textContent(), 'Q')
  await key('q')
  await assertInactive()
  await action.click()
  await current('a', 'ac')
  await preview.getByRole('button', { name: 'Следующее изображение', exact: true }).tap()
  await current('c', 'ac')
  await key('Escape')
  await closed('c')
  assert.deepEqual(await selection(), ['a', 'c'])
  await key('Escape')
  for (const name of ['plain', 'note']) {
    await node(name).press('q')
    await assertInactive()
    await node(name).click({ button: 'right' })
    await page.getByRole('menu').waitFor()
    assert.equal(await action.count(), 0)
    await key('Escape')
    await page.getByRole('menu').waitFor({ state: 'hidden' })
  }
  await key('ControlOrMeta+f')
  await page.locator('.board-find input').fill('q')
  await assertInactive()
  await key('Escape')
  await page.locator('.board-find').waitFor({ state: 'hidden' })
  console.log('Multi-selection, context actions, touch and board find passed')

  await node('a').click()
  await key('f')
  await page.locator('.board-focus').waitFor()
  await node('d').press('q')
  await assertInactive()
  const zoomed = await camera()
  await node('a').press('q')
  await current('a', 'ab')
  await key('ArrowRight')
  await key('Enter')
  await full('b')
  await page.locator('.board-focus').waitFor()
  await key('q')
  await current('b', 'ab')
  await key('ArrowLeft')
  await key('Escape')
  await closed('a')
  assert.equal(await camera(), zoomed)
  await key('Shift+f')
  assert.equal(await node('d').isVisible(), false)
  await key('q')
  await current('a', 'ab')
  await key('q')
  await closed('a')
  await key('Shift+f')
  await node('d').focus()
  await page.keyboard.down('Space')
  await key('q')
  await assertInactive()
  await page.keyboard.up('Space')
  await page.locator('.focus-root[data-id=d]').waitFor()
  await node('d').press('q')
  await current('d', 'd')
  await key('Escape')
  await closed('d')
  await key('Escape')
  await page.locator('.board-focus').waitFor({ state: 'hidden' })
  assert.deepEqual(await selection(), ['a'])
  await page.locator('.direction-trigger').click()
  await page.locator('.direction-switcher').getByRole('button', { name: 'Лес', exact: true }).click()
  await page.locator('[data-id=d][inert]').waitFor({ state: 'attached' })
  await node('a').press('q')
  await current('a', 'ab')
  await key('Escape')
  await closed('a')
  await key('Escape')
  await page.locator('[data-id=d][inert]').waitFor({ state: 'detached' })
  assert.deepEqual(await db.rpc('board', { id }), original)
  assert.deepEqual(await read(), before)
  console.log('Focus, hidden blocks, Space navigation, directions and unchanged library passed')

  // A changed material tag can narrow a direction without changing the
  // board version. The strip and current picture must follow it immediately.
  await page.locator('.direction-trigger').click()
  await page.locator('.direction-switcher').getByRole('button', { name: 'Лес', exact: true }).click()
  await page.locator('[data-id=d][inert]').waitFor({ state: 'attached' })
  await node('a').click()
  await key('q')
  await current('a', 'ab')
  const removeTag = async (item) => {
    await db.rpc('setMaterialTags', { generation: stamp, ids: [item], tag_ids: [tag], mode: 'remove' })
    await refresh()
  }
  await removeTag(b)
  await page.locator('[data-id=b][inert]').waitFor({ state: 'attached' })
  await current('a', 'a')
  await key('ArrowRight')
  await current('a', 'a')
  await removeTag(a)
  await preview.waitFor({ state: 'hidden' })
  await page.locator('.react-flow:focus').waitFor()
  assert.equal((await db.rpc('board', { id })).version, original.version)
  await key('Escape')
  console.log('Preview rechecked live material tags in the open direction')

  const remap = async (value) => {
    await page.evaluate(
      (key) => localStorage.setItem('polka.shortcuts', JSON.stringify({ quickPreview: key })),
      value
    )
    await page.reload()
    await node('a').waitFor()
    await node('a').press('q')
    await assertInactive()
    await node('a').click({ button: 'right' })
    await action.waitFor()
    const open = page.getByRole('menuitem', { name: 'Открыть карточку', exact: true })
    assert.equal(await open.locator('[data-slot=context-menu-shortcut]').textContent(), 'Enter')
  }
  await remap('Shift+KeyY')
  assert.equal(await action.locator('[data-slot=context-menu-shortcut]').textContent(), 'Shift + Y')
  await key('Escape')
  await page.getByRole('menu').waitFor({ state: 'hidden' })
  await node('a').press('Shift+y')
  await current('a')
  await key('Shift+y')
  await closed('a')
  await remap('')
  assert.equal(await action.locator('[data-slot=context-menu-shortcut]').count(), 0)
  await action.click()
  await current('a')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 780 })
  assert(
    await preview.evaluate(
      (dialog) =>
        dialog.scrollWidth <= dialog.clientWidth && document.documentElement.scrollWidth <= innerWidth
    )
  )
  await preview.getByRole('button', { name: titles.c, exact: true }).tap()
  await current('c')
  await page.setViewportSize({ width: 1280, height: 820 })
  await db.rpc('trash', { ids: [c], trashed: true })
  await refresh()
  await closed('d')
  await call('read_material', { id: c, library_id }, true)
  // A replaced scene invalidates the block anchor, even if this folder
  // remains open. The next preview starts from the new scene.
  await node('d').click({ button: 'right' })
  await action.click()
  await current('d', 'abd')
  const updated = await db.rpc('board', { id })
  updated.scene.nodes = updated.scene.nodes.filter((n) => n.id !== 'd')
  await db.rpc('saveBoard', { ...updated, generation: stamp, board_format: 4 })
  await refresh()
  await preview.waitFor({ state: 'hidden' })
  await node('d').waitFor({ state: 'detached' })
  await node('a').click({ button: 'right' })
  await action.click()
  await current('a', 'ab')
  await key('Escape')
  await closed('a')
  assert.deepEqual(errors, [])
  console.log('BOARD PREVIEW PASS · remapping, disabled shortcut, mobile and stale images and boards')
} finally {
  await browser?.close()
  await closeMcpClients()
  await db.stop()
}
