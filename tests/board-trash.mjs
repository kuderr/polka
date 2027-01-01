import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'

const db = await start(await fresh())
const preview = process.argv.includes('--preview')
let browser
try {
  await db.rpc('previews', { done: false })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 850 },
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const action = (name) => page.getByRole('menuitem', { name, exact: true })
  const drawer = page.locator('.drawer')
  const dialog = page.getByRole('dialog')
  const name = 'Утренний свет'
  const folder = 'Свет и атмосфера'
  const other = 'План съёмки'
  const board = button(name, drawer)
  const current = drawer.locator('.tree-board [aria-current="page"]')
  async function shot(file) {
    if (!preview) return
    await page.evaluate(() => document.fonts.ready)
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden' })
    await page.screenshot({
      path: path.join(dir, 'build/qa14/preview', file + '.png'),
      animations: 'disabled',
    })
  }

  await page.goto(db.url)
  await button('Попробовать на примере Unreal Engine').click()
  await page.locator('.mat-grid .material').nth(5).waitFor()
  const demo = await db.rpc('state')
  const scope = demo.folders.find((f) => f.name === folder).id
  const refs = demo.folders.find((f) => f.name === 'Референсы').id
  const card = (id, title, x, y) => ({
    id,
    kind: 'card',
    item: demo.items.find((i) => i.title === title).id,
    x,
    y,
    w: 245,
    h: 202,
  })
  const note = (id, text, tone, y) => ({ id, kind: 'note', text, tone, x: 345, y, w: 218, h: 145 })
  const scene = {
    nodes: [
      card('sky', 'Холодный рассвет', 0, 0),
      card('fog', 'Туман в хвойном лесу', 0, 270),
      note('depth', 'Разделить планы туманом', 'mint', 28),
      note('sun', 'Подсветить кроны на рассвете', 'yellow', 298),
      card('light', 'Освещение с Lumen', 660, 0),
      card('surface', 'Материалы в Unreal Engine', 660, 270),
    ],
    edges: [
      { id: 'a', from: 'sky', to: 'depth', tone: 'green', start: 'r', end: 'l' },
      { id: 'b', from: 'depth', to: 'light', tone: 'green', start: 'r', end: 'l' },
      { id: 'c', from: 'fog', to: 'sun', tone: 'orange', start: 'r', end: 'l' },
      { id: 'd', from: 'sun', to: 'surface', tone: 'orange', start: 'r', end: 'l' },
    ],
  }
  const { id } = await db.rpc('saveBoard', { scope, name, scene })
  const saved = (await db.rpc('board', { id })).scene
  const sibling = { nodes: [note('plan', 'Выбрать точку съёмки', 'blue', 0)], edges: [] }
  const peer = await db.rpc('saveBoard', { scope, name: other, scene: sibling })
  // The same name in another folder must never redirect restore or permanent deletion.
  const twin = await db.rpc('saveBoard', { scope: refs, name, scene: { nodes: [], edges: [] } })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await board.click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.node-card img')].filter((img) => img.naturalWidth).length === 4
  )
  const list = page.getByRole('list', { name: 'Удалённые доски' })
  const row = list.locator('li[data-board-id="' + id + '"]')
  const tabs = page.getByRole('group', { name: 'Корзина' })

  async function active(title) {
    await button('Выбрать доску · ' + title).waitFor()
    assert.equal(await current.textContent(), title)
    if (title === name) {
      await page.locator('.node-card').nth(3).waitFor()
      await page.locator('.react-flow__edge').nth(3).waitFor()
    } else await page.locator('.node-note').getByText('Выбрать точку съёмки').waitFor()
  }
  async function checkState(where) {
    const state = await db.rpc('state')
    const ids = (boards) => boards.map((b) => b.id).sort((a, b) => a - b)
    assert.deepEqual(ids(state.boards), ids([peer, twin, ...(where === 'active' ? [{ id }] : [])]))
    assert.deepEqual(ids(state.trashedBoards), where === 'trash' ? [id] : [])
    if (where !== 'purged') {
      const source = where === 'active' ? state.boards : state.trashedBoards
      const record = source.find((b) => b.id === id)
      assert.deepEqual([record.scope, record.name], [scope, name])
      assert.ok(record.version > 0)
      if (where === 'active') assert.deepEqual((await db.rpc('board', { id })).scene, saved)
    }
    for (const item of demo.items)
      assert.deepEqual(
        state.items.find((i) => i.id === item.id),
        item
      )
  }
  async function remove(title, dots, cancel) {
    await active(title)
    if (dots) {
      await board.hover()
      await button('Действия · ' + name, drawer).click()
    } else await board.click({ button: 'right' })
    const remove = action('Удалить доску')
    await remove.hover()
    assert.equal(await current.textContent(), title)
    if (dots && !cancel) await shot('board-trash-menu')
    await remove.click()
    await page.getByRole('dialog', { name: 'Удалить доску?' }).waitFor()
    const description = await dialog.innerText()
    assert.ok(description.includes(name) && description.includes(folder), description)
    assert.equal(await current.textContent(), title)
    if (dots && !cancel) await shot('board-trash-confirm')
    await button(cancel ? 'Отмена' : 'В корзину', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    if (!cancel) await board.waitFor({ state: 'detached' })
    await active(cancel ? title : other)
    await checkState(cancel ? 'active' : 'trash')
  }

  // A second client saves a newer version while this confirmation is open.
  await button(other, drawer).press('Shift+F10')
  await action('Удалить доску').press('Enter')
  await page.getByRole('dialog', { name: 'Удалить доску?' }).waitFor()
  assert.ok((await dialog.innerText()).includes(other))
  const updated = await db.rpc('board', { id: peer.id })
  updated.scene.nodes[0].x += 36
  await db.rpc('saveBoard', updated)
  await button('В корзину', dialog).click()
  await dialog.getByRole('alert').waitFor()
  assert.ok(await button('В корзину', dialog).isDisabled())
  await button('Отмена', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual((await db.rpc('board', { id: peer.id })).scene, updated.scene)
  await checkState('active')

  await remove(name, false, true)
  await remove(name, true, false)
  await page.locator('.board-chooser').click()
  const directory = page.locator('.board-directory')
  await directory.locator('[data-board-id="' + twin.id + '"]').waitFor()
  assert.equal(await directory.locator('[data-board-id="' + id + '"]').count(), 0)
  await page.keyboard.press('Escape')
  await directory.waitFor({ state: 'hidden' })
  await page.reload()
  await active(other)
  assert.equal(await board.count(), 0)
  await button('Корзина', drawer).click()
  await row.getByRole('heading', { name, exact: true }).waitFor()
  assert.ok((await row.innerText()).includes(folder))
  assert.equal(await button('Доски', tabs).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByText('Корзина пуста').count(), 0)
  await shot('board-trash')
  await button('Поиск').click()
  const search = page.getByLabel('Поиск в корзине', { exact: true })
  await search.fill('референсы')
  await row.waitFor({ state: 'detached' })
  await page.getByRole('heading', { name: 'Ничего не найдено' }).waitFor()
  await search.fill('УТРЕННИЙ атмосфера')
  await row.waitFor()
  await button('Закрыть поиск').click()
  await button('Восстановить', row).click()
  await board.waitFor()
  await row.waitFor({ state: 'detached' })
  await checkState('active')
  await button('Открыть', page.locator('[data-sonner-toast]')).click()
  await active(name)

  // Opening the menu on another board must leave the current canvas alone.
  await button(other, drawer).click()
  await remove(other, true, true)
  await remove(other, false, false)
  const { ids } = await db.rpc('add', { items: [{ body: 'Черновой ракурс' }] })
  await db.rpc('trash', { ids, trashed: true })
  await page.reload()
  await button('Корзина', drawer).click()
  await button('Материалы', tabs).click()
  const draft = page.locator('.material[data-itemid="' + ids[0] + '"]')
  await draft.waitFor()
  await button('Доски', tabs).click()
  await row.waitFor()
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 800 })
  // WebKit can lay out the narrower page before React handles matchMedia.
  // Check that frame as well as the settled sheet layout.
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('.desktop-drawer').waitFor({ state: 'detached' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot('board-trash-mobile')
  for (const cancel of [true, false]) {
    await button('Удалить навсегда', row).click()
    await page.getByRole('dialog', { name: 'Удалить доску навсегда?' }).waitFor()
    assert.ok((await dialog.innerText()).includes(name))
    await checkState('trash')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await button(cancel ? 'Отмена' : 'Удалить навсегда', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await row.waitFor({ state: cancel ? 'visible' : 'detached' })
    await checkState(cancel ? 'trash' : 'purged')
  }
  await page.reload()
  await draft.waitFor()
  await checkState('purged')
  assert.deepEqual(errors, [])
  console.log(
    'BOARD TRASH PASS · both sidebar menus, cancel, reload, restore, linked cards and confirmed purge'
  )
} finally {
  await browser?.close()
  await db.stop()
}
