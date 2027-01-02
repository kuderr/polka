import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { start, fresh, result } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  colorScheme: 'dark',
  reducedMotion: 'reduce',
  viewport: { width: 1250, height: 840 },
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.addInitScript(() => {
  localStorage.setItem('polka.sidebar', '0')
  window.reads = 0
  window.writes = []
  window.source = 'Вставленная заметка'
  window.addEventListener('contextmenu', (event) => {
    window.cancelled = event.defaultPrevented
  })
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text) => window.writes.push(text),
      readText: async () => {
        window.reads++
        if (window.source === null) throw Error('denied')
        return window.source
      },
    },
  })
})
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const item = (name) => page.getByRole('menuitem', { name, exact: true })
const menu = page.locator('[data-slot=context-menu-content][data-state=open]')
const dialog = page.getByRole('dialog')
const search = page.locator('.quick-search')
const card = (id) => page.locator('[data-itemid="' + id + '"] .material-body')
const head = page.locator('.app-header')
const pageTitle = page.locator('.page-label h1')
const field = search.locator('input')
const press = (k) => page.keyboard.press(k)
async function open(target, label, position) {
  await target.click({ button: 'right', position })
  await menu.waitFor()
  await item(label).waitFor()
  assert.equal(await page.getByRole('menu').count(), 1)
  assert.equal(await page.evaluate(() => window.cancelled), true)
}
async function pick(label) {
  await item(label).click()
  await menu.waitFor({ state: 'hidden' })
}
async function escape() {
  await press('Escape')
  await menu.waitFor({ state: 'hidden' })
}
async function blank(label) {
  const pos = page.viewportSize()
  // A reserved scrollbar gutter is outside the clickable page in Chromium.
  const right = await page.evaluate(() => document.body.getBoundingClientRect().right)
  await page.mouse.click(right - 5, pos.height - 10, { button: 'right' })
  await item(label).waitFor()
  const b = await menu.boundingBox()
  assert.ok(
    b.x > 0 && b.y > 0 && b.x + b.width <= pos.width + 1 && b.y + b.height <= pos.height + 1,
    JSON.stringify(b)
  )
}
async function searchGeometry(width) {
  await page.setViewportSize({ width, height: 800 })
  await page.evaluate(() => document.fonts.ready)
  const metrics = await search.evaluate((container) => {
    const rect = (n) => n.getBoundingClientRect()
    const mid = (r) => (r.top + r.bottom) / 2
    const box = rect(container),
      icon = rect(container.querySelector(':scope > svg'))
    const input = rect(container.querySelector('input')),
      x = rect(container.querySelector('button svg'))
    const clear = rect(container.querySelector('button'))
    return {
      scroll: Math.max(
        container.scrollWidth - container.clientWidth,
        document.documentElement.scrollWidth - innerWidth
      ),
      off: Math.max(...[icon, input, x].map((r) => Math.abs(mid(r) - mid(box)))),
      inset: Math.abs(icon.left - box.left - (box.right - x.right)),
      gap: input.left - icon.right,
      right: clear.left - input.right,
      width: input.width,
      background: getComputedStyle(container.querySelector('input')).backgroundColor,
    }
  })
  const info = JSON.stringify({ viewport: width, ...metrics })
  assert.ok(metrics.scroll <= 1 && metrics.off <= 1 && metrics.inset <= 4, info)
  assert.ok(metrics.width >= 145 && metrics.gap >= 7 && Math.abs(metrics.gap - metrics.right) <= 1, info)
  assert.equal(metrics.background, 'rgba(0, 0, 0, 0)', info)
  if ([360, 1250].includes(width))
    await head.screenshot({ path: path.join(result, 'search-' + width + '.png') })
}
try {
  await db.rpc('previews', { done: false })
  const folder = (await db.rpc('folder', { name: 'Освещение' })).id
  const [a, b] = (
    await db.rpc('add', {
      folder,
      items: [{ body: 'Разбор отражений' }, { url: 'https://example.org/light', title: 'Прямой свет' }],
    })
  ).ids
  await db.rpc('addSteps', { plan: 1, ids: [a] })
  await page.goto(db.url)
  await head.waitFor()

  await open(head, 'Поиск', { x: 5, y: 15 })
  await pick('Поиск')
  await field.waitFor()
  for (const w of [1250, 825, 768, 650, 621, 620, 390, 360, 310, 320]) await searchGeometry(w)
  await field.fill('отражений')
  await page.waitForFunction(() => document.querySelectorAll('.material').length === 1)
  assert.equal(
    await field.evaluate((node) =>
      node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
    ),
    true
  )
  assert.equal(await menu.count(), 0)
  await press('ArrowDown')
  await page.waitForFunction(() => document.activeElement?.matches('.material-body'))
  await press('Shift+F10')
  await item('Открыть карточку').waitFor()
  await item('На доску').focus()
  await press('Enter')
  await dialog.getByLabel('Название доски').fill('Отмена')
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.matches('.material-body'))
  assert.equal(await field.inputValue(), 'отражений')
  assert.deepEqual((await db.rpc('state')).boards, [])
  await press('Shift+F10')
  await item('Открыть карточку').waitFor()
  await escape()
  await page.waitForFunction(() => document.activeElement?.matches('.material-body'))
  await button('Закрыть поиск').click()
  await page.setViewportSize({ width: 1250, height: 840 })
  await card(b).waitFor()
  await open(card(b), 'Копирование и экспорт', { x: 38, y: 36 })
  const p = await card(b).boundingBox(),
    pop = await menu.boundingBox()
  assert.ok(Math.abs(pop.x - p.x - 38) < 18 && Math.abs(pop.y - p.y - 36) < 18, JSON.stringify({ p, pop }))
  await item('Копирование и экспорт').hover()
  await item('Скопировать ссылку на источник').waitFor()
  await page.screenshot({ path: path.join(result, 'context-card.png') })
  await pick('Скопировать ссылку на источник')
  await page.waitForFunction(() => window.writes.length > 0)
  assert.equal(await page.evaluate(() => window.writes.at(-1)), 'https://example.org/light')
  const folderButton = button('Освещение', page.locator('.folder-bar'))
  await open(folderButton, 'Скопировать как Markdown')
  await pick('Скопировать как Markdown')
  await page.waitForFunction(() => window.writes.length === 2)
  assert.match(await page.evaluate(() => window.writes.at(-1)), /Прямой свет[\s\S]*Разбор отражений/)
  await open(folderButton, 'Открыть')
  await pick('Открыть')
  await pageTitle.getByText('Освещение').waitFor()
  await open(pageTitle, 'Создать подпапку')
  await pick('Создать подпапку')
  await dialog.getByLabel('Название', { exact: true }).waitFor()
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await blank('Вставить')
  assert.equal(await page.evaluate(() => window.reads), 0)
  await pick('Вставить')
  await page.getByText('Вставленная заметка', { exact: true }).first().waitFor()
  assert.equal(await page.evaluate(() => window.reads), 1)
  for (const [value, notice] of [
    ['', 'Буфер обмена пуст'],
    [null, 'Чтение буфера недоступно'],
  ]) {
    await page.evaluate((v) => {
      window.source = v
    }, value)
    await blank('Вставить')
    await pick('Вставить')
    await page.getByText(notice, { exact: true }).first().waitFor()
  }
  await blank('Список')
  await pick('Список')
  await page.locator('.list-head').waitFor()
  await card(a).click({ modifiers: ['ControlOrMeta'] })
  await card(b).click({ modifiers: ['ControlOrMeta'] })
  await open(card(a), 'На сегодня')
  assert.equal(await item('Открыть карточку').count(), 0)
  for (const action of [
    'Копирование и экспорт',
    'Скопировать ссылку на источник',
    'Сохранить как Markdown…',
    'Скопировать ID для агента',
  ])
    assert.equal(await item(action).count(), 0)
  await pick('На сегодня')
  await button('На сегодня', head).click()
  const rows = page.locator('.study-row')
  await rows.nth(1).waitFor()
  await open(rows.last(), 'Выше')
  await pick('Выше')
  await rows.first().filter({ hasText: 'Прямой свет' }).waitFor()
  await open(rows.first(), 'Изучено')
  await pick('Изучено')
  await page.locator('.study-row.done').waitFor()
  await open(page.locator('.study-main h2'), 'Убрать из списка')
  await pick('Убрать из списка')
  await page.waitForFunction(() => document.querySelectorAll('.study-row').length === 1)
  await open(pageTitle, 'Скопировать как Markdown')
  await pick('Скопировать как Markdown')
  await page.waitForFunction(() => window.writes.length === 3)
  assert.match(await page.evaluate(() => window.writes.at(-1)), /\[x\].*Прямой свет/)
  // A search started in a study list is a shelf. Its keyboard commands
  // should match a search started in the project tree.
  // Type and navigate before the next paint. Opening search must not
  // schedule a second focus or select after the first result is active.
  const focus = await page.evaluate(async () => {
    const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? 'metaKey' : 'ctrlKey'
    const key = (key, code, mod = false) =>
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, code, [modifier]: mod })
      )
    key('k', 'KeyK', true)
    await Promise.resolve()
    const input = document.querySelector('.quick-search input')
    if (!input || input !== document.activeElement) return []
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    set.call(input, 'отражений')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await Promise.resolve()
    const active = () => document.activeElement?.closest('[data-itemid]')?.dataset.itemid
    key('ArrowDown', 'ArrowDown')
    const before = active()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return [before, active()]
  })
  assert.deepEqual(focus, [String(a), String(a)])
  await card(a).waitFor()
  await press('ControlOrMeta+k')
  await page.waitForFunction(() => {
    const input = document.querySelector('.quick-search input')
    return (
      document.activeElement === input &&
      input.selectionStart === 0 &&
      input.selectionEnd === input.value.length
    )
  })
  await press('ArrowDown')
  await page.waitForFunction(() => document.activeElement?.matches('.material-body'))
  await press('Shift+g')
  await page.locator('.list-head').waitFor({ state: 'hidden' })
  await card(a).focus()
  await press('ControlOrMeta+a')
  await page.locator('.material.selected').waitFor()
  await press('Shift+m')
  await page.waitForFunction(() => window.writes.length === 4)
  assert.match(await page.evaluate(() => window.writes.at(-1)), /Разбор отражений/)
  await press('Escape')
  await press('Escape')
  await rows.first().waitFor()
  await button('Назад').click()
  await card(a).waitFor()
  await blank('Выделить всё')
  await pick('Выделить всё')
  await page.waitForFunction(() => document.querySelectorAll('.material.selected').length === 3)
  await open(card(a), 'В корзину')
  await pick('В корзину')
  await page.locator('.material').first().waitFor({ state: 'hidden' })
  await button('Главное меню').click()
  await item('Корзина').click()
  await card(a).waitFor()
  await blank('Выделить всё')
  assert.equal(await item('Вставить').count(), 0)
  await pick('Выделить всё')
  await page.waitForFunction(() => document.querySelectorAll('.material.selected').length === 3)
  await open(card(a), 'Восстановить')
  await item('Удалить навсегда').waitFor()
  assert.equal(await menu.getByRole('menuitem').count(), 2)
  assert.equal(await item('На доску').count(), 0)
  await pick('Восстановить')
  await page.getByText('Корзина пуста').waitFor()
  // Keep the search usable beside both the picker and the restore button.
  await button('Новая вкладка', head).click()
  await dialog.getByRole('option', { name: 'Освещение', exact: true }).click()
  await button('Закрыть вкладку · Освещение', head).click()
  await button('Открыть закрытую вкладку', head).waitFor()
  await button('Поиск', head).click()
  await page.getByLabel('Поиск в корзине', { exact: true }).waitFor()
  const viewport = page.viewportSize()
  for (const w of [411, 381, 341, 320]) await searchGeometry(w)
  await page.setViewportSize(viewport)
  await button('Закрыть поиск').click()
  await open(head, 'Настройки', { x: 8, y: 22 })
  await pick('Настройки')
  await dialog.getByText('Агенты · MCP', { exact: true }).first().click()
  const snippet = dialog.locator('.client-snippet').first()
  await open(snippet, 'Скопировать команду')
  await pick('Скопировать команду')
  await page.waitForFunction(() => window.writes.length === 5)
  assert.match(await page.evaluate(() => window.writes.at(-1)), /--mcp/)
  assert.ok(await dialog.isVisible())
  assert.deepEqual(errors, [])
  console.log('CONTEXT PASS · cursor, keyboard, search 310–1250, paste, groups, study, restore and MCP')
} finally {
  await browser.close()
  await db.stop()
}
