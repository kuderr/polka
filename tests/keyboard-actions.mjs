import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser, pressTab } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 840 },
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
let trashWrites = 0
page.on('request', (request) => {
  if (request.url().endsWith('/api/rpc') && ['trash', 'purge'].includes(request.postDataJSON().op))
    trashWrites++
})
await page.addInitScript(() => {
  window.writes = []
  window.visits = []
  window.open = (url) => window.visits.push(url)
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text) => window.writes.push(text) },
  })
  // Synthetic Ctrl+C cannot invoke the native clipboard even if the shortcut fails.
  window.copySelection = (flags = {}) =>
    !document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        code: 'KeyC',
        key: 'с', // Cyrillic keyboard layout
        ctrlKey: true,
        ...flags,
      })
    )
})
const press = (stroke) => page.keyboard.press(stroke)
const card = (id) => page.locator('.material[data-itemid="' + id + '"] .material-body')
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const action = (name) => page.getByRole('menuitem', { name, exact: true })
const bar = page.locator('.shelf-selection')
const dialog = page.getByRole('dialog')
const menu = page.getByRole('menu')
const db = await start(await fresh())
const sorted = (ids) => [...ids].sort((a, b) => a - b)

async function selected(...ids) {
  await bar.waitFor()
  const found = await page
    .locator('.material.selected')
    .evaluateAll((nodes) => nodes.map((n) => +n.dataset.itemid))
  assert.deepEqual(found, ids)
}
async function remove(key, ...ids) {
  await selected(...ids)
  await press(key)
  await bar.waitFor({ state: 'hidden' })
  for (const id of ids) await card(id).waitFor({ state: 'detached' })
}
async function removeWhileRefreshing(id) {
  // Hold the local refresh until focus starts another read of the same revision.
  // Deliver the second response after the application has registered Undo.
  const isState = (r) => r.url().endsWith('/api/rpc') && r.postDataJSON()?.op === 'state'
  let requests = 0,
    responses = 0
  await page.route('**/api/rpc', async (route) => {
    if (!isState(route.request())) return route.continue()
    if (++requests === 1) {
      const overlap = page.waitForRequest(isState)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await overlap
    } else await bar.waitFor({ state: 'hidden' })
    await route.continue()
  })
  const [duplicate] = await Promise.all([
    page.waitForResponse((response) => isState(response.request()) && ++responses === 2),
    remove('Backspace', id),
  ])
  await duplicate.finished()
  await page.unroute('**/api/rpc')
  await page.evaluate(() => new Promise(requestAnimationFrame))
}
async function protectedSelection(id) {
  await press('Delete')
  await press('Backspace')
  await selected(id)
}
try {
  await db.rpc('previews', { done: false })
  const { ids } = await db.rpc('add', {
    items: [
      { title: 'Пролог', body: 'Открытие' },
      {
        title: 'Сцена',
        body: 'Вечер',
        screenshot:
          'data:image/jpeg;base64,' + (await readFile('public/examples/forest.jpg')).toString('base64'),
      },
      { title: 'Планы', body: 'Рабочая запись' },
      { title: 'Свет', url: 'https://example.test/light', body: 'Личные пометки' },
    ],
  })
  const [a, b, c, d] = ids
  async function checkTrash(...expected) {
    const { items } = await db.rpc('state')
    assert.deepEqual(sorted(items.map((i) => i.id)), sorted(ids))
    assert.deepEqual(sorted(items.filter((i) => i.trashed).map((i) => i.id)), sorted(expected))
  }
  const node = (id, item, x) => ({ id, item, x, y: 100, w: 220, h: 190, kind: 'card' })
  await db.rpc('saveBoard', {
    name: 'Кадры',
    scene: { nodes: [node('left', a, 120), node('right', b, 480)], edges: [] },
  })
  await page.goto(db.url)
  await page.locator('.mat-grid').waitFor()
  // Unhandled Backspace can navigate away from the entire app in WebKit.
  await card(c).press('Backspace')
  await card(b).press('q')
  assert.equal(await dialog.count(), 0, 'Q has no separate image action')
  await card(c).press('Space')
  await selected(c)
  assert.equal(await page.evaluate(() => window.copySelection()), true)
  assert.deepEqual(await page.evaluate(() => window.writes), ['- Планы'])
  await card(c).click({ button: 'right' })
  await menu.waitFor()
  await protectedSelection(c)
  await action('Открыть карточку').click()
  await button('Изменить', dialog).click()
  const title = dialog.getByLabel('Название', { exact: true })
  await title.selectText()
  await title.press('i')
  assert.equal(await title.inputValue(), 'i')
  await title.fill('Планы')
  await title.selectText()
  assert.equal(await page.evaluate(() => window.copySelection()), false)
  // Collapse the selected title to its end. On macOS End can scroll the
  // document and leave the entire input selected.
  await title.press('ArrowRight')
  await protectedSelection(c)
  assert.equal(await title.inputValue(), 'План')
  await title.fill('Планы')
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await press('ControlOrMeta+k')
  await page.locator('.quick-search input').waitFor()
  await protectedSelection(c)
  await button('Закрыть поиск').click()
  await checkTrash()

  // Plain Enter and Down open the same result. Modified Enter still follows a
  // source. Neither IME confirmation nor a second Escape should lose context.
  await press('ControlOrMeta+k')
  const search = page.locator('.quick-search input')
  await search.fill('свет')
  for (const key of ['Enter', 'ArrowDown']) {
    await search.dispatchEvent('keydown', { key, code: key, isComposing: true })
    await search.dispatchEvent('keydown', { key, code: key, keyCode: 229 })
    assert.ok(await search.evaluate((el) => el === document.activeElement))
    assert.equal(await dialog.count(), 0)
  }
  await search.press('ControlOrMeta+Enter')
  assert.deepEqual(await page.evaluate(() => window.visits), ['https://example.test/light'])
  await search.press('ArrowDown')
  await card(d).and(page.locator(':focus')).waitFor()
  await press('Enter')
  await dialog.locator('.detail-title mark[data-active]').waitFor()
  await press('Escape')
  await card(d).and(page.locator(':focus')).waitFor()
  assert.equal(await search.inputValue(), 'свет')
  await press('Escape')
  await search.waitFor({ state: 'hidden' })
  await card(d).press('Space')
  await card(d).press('Shift+ArrowRight')
  await selected(d, c)
  const handled = await page.evaluate(() => {
    const selection = getSelection()
    selection.selectAllChildren(document.querySelector('.shelf-selection span'))
    if (!selection.toString()) throw Error('Missing selected text')
    const nativeCopy = window.copySelection()
    selection.removeAllRanges()
    return [nativeCopy, window.copySelection({ repeat: true }), window.copySelection()]
  })
  assert.deepEqual(handled, [false, false, true])
  assert.deepEqual(await page.evaluate(() => window.writes), [
    '- Планы',
    '- [Свет](https://example.test/light)\n- Планы',
  ])
  for (const [code, flags] of [
    ['Backspace', { isComposing: true }],
    ['Delete', { repeat: true }],
  ]) {
    await card(c).dispatchEvent('keydown', { code, key: code, ...flags })
  }
  await checkTrash()
  await remove('Delete', d, c)
  assert.equal(trashWrites, 1)
  await card(b).press('Space')
  await removeWhileRefreshing(b)
  await checkTrash(b, c, d)
  await press('ControlOrMeta+z')
  await card(b).waitFor()
  await press('ControlOrMeta+z')
  await button('Главное меню').click()
  await action('Корзина').click()
  await card(c).press('Space')
  await protectedSelection(c)
  assert.equal(await dialog.count(), 0)
  await checkTrash(c, d)
  assert.equal(trashWrites, 3, 'Two removals and a single undo')
  async function restoreAll() {
    await card(d).press('ControlOrMeta+a')
    await selected(d, c)
    await button('Вернуть', bar).click()
    await page.getByText('Корзина пуста', { exact: true }).waitFor()
    await checkTrash()
  }
  await restoreAll()
  // Capture the exit state in the page before Sonner unmounts the toast.
  // In WebKit its invisible hit area could intercept pointerup on the next Restore.
  await page
    .locator('[data-sonner-toast]')
    .filter({ hasText: 'Восстановлено', has: button('Отменить') })
    .evaluate((toast) => {
      const observer = new MutationObserver(() => {
        if (toast.dataset.removed !== 'true') return
        window.dismissedPointerEvents = getComputedStyle(toast).pointerEvents
        observer.disconnect()
      })
      observer.observe(toast, { attributes: true, attributeFilter: ['data-removed'] })
    })
  await press('ControlOrMeta+z')
  await card(c).waitFor()
  await checkTrash(c, d)
  const dismissed = await page.waitForFunction(() => window.dismissedPointerEvents)
  assert.equal(await dismissed.jsonValue(), 'none')
  await restoreAll()
  await button('Назад', page.locator('.page-title')).click()
  await card(d).waitFor()
  // An intervening write in another client invalidates the last trash operation.
  await db.rpc('edit', { id: b, title: 'Новая сцена', body: 'Вечер' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await button('Новая сцена').waitFor()
  await press('ControlOrMeta+z')
  await checkTrash()

  for (const [mode, shortcut, arrow] of [
    ['list', 'Shift+l', 'ArrowDown'],
    ['gallery', 'Shift+i', 'ArrowRight'],
  ]) {
    await press(shortcut)
    await page.locator('.mat-' + mode).waitFor()
    await card(d).press('Space')
    await card(d).press('Shift+' + arrow)
    await remove('Backspace', d, c)
    await checkTrash(c, d)
    await press('ControlOrMeta+z')
    await card(c).waitFor()
    await card(a).press('Space')
    await remove('Delete', a)
    await checkTrash(a)
    await press('ControlOrMeta+z')
    await card(a).waitFor()
    await checkTrash()
  }

  const beforeBoard = trashWrites
  await button('Доска', page.locator('.view-options')).click()
  const left = page.locator('.node-card[data-id="left"]')
  const right = page.locator('.node-card[data-id="right"]')
  // An empty search keeps the board visible but suspends its shortcuts.
  await left.click()
  await press('q')
  assert.equal(await dialog.count(), 0, 'No shelf preview on the board')
  await press('ControlOrMeta+k')
  await page.locator('.quick-search input').waitFor()
  await pressTab(page)
  await press('Backspace')
  await button('Закрыть поиск').click()
  await left.waitFor()
  for (const key of ['Delete', 'Backspace']) {
    await left.click()
    await page.locator('.node-card.selected[data-id="left"]').waitFor()
    await press(key)
    await left.waitFor({ state: 'detached' })
    await right.waitFor()
    await checkTrash()
    await press('ControlOrMeta+z')
    await left.locator('.live-card').waitFor()
  }
  await button('Полка', page.locator('.view-options')).click()
  await card(a).waitFor()
  assert.equal(trashWrites, beforeBoard)
  await page.evaluate(() =>
    localStorage.setItem('polka.shortcuts', JSON.stringify({ remove: 'Alt+KeyJ', undo: 'Alt+KeyU' }))
  )
  await page.reload()
  await card(a).press('Space')
  await protectedSelection(a)
  await remove('Alt+j', a)
  await press('ControlOrMeta+z')
  await checkTrash(a)
  await press('Alt+u')
  await card(a).waitFor()
  await checkTrash()
  await page.evaluate(() =>
    localStorage.setItem(
      'polka.shortcuts',
      JSON.stringify({
        search: 'KeyQ',
        quickPreview: 'Shift+KeyY',
        shelfSelect: 'KeyL',
      })
    )
  )
  await page.reload()
  await card(b).press('q')
  await page.locator('.quick-search input').waitFor()
  await press('Escape')
  await card(b).press('Shift+y')
  assert.equal(await dialog.count(), 0, 'Retired shortcuts stay inactive after reload')
  await card(b).press('x')
  assert.equal(await bar.count(), 0)
  await card(b).press('l')
  await selected(b)
  await card(b).press('i')
  const choice = dialog.locator('.card-strip-pick')
  await choice.waitFor()
  assert.equal(await choice.getAttribute('aria-pressed'), 'true')
  await press('Space')
  await dialog.locator('.card-strip-pick[aria-pressed=false]').waitFor()
  await press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await bar.waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  console.log('KEYBOARD PASS · selection, Markdown, trash, undo, editing, board and custom bindings')
} finally {
  await browser.close()
  await db.stop()
}
