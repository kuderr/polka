import assert from 'node:assert/strict'
import { dragTo, launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  colorScheme: 'light',
  reducedMotion: 'reduce',
  viewport: { width: 1280, height: 860 },
})
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
// The tests copy only into this page's memory, never the system clipboard.
await page.addInitScript(() => {
  window.writes = []
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text) => window.writes.push(text) },
  })
})
const side = page.locator('.drawer')
const button = (name, root = side) => root.getByRole('button', { name, exact: true })
const item = (name) => page.getByRole('menuitem', { name, exact: true })
const menu = page.getByRole('menu')
const dialog = page.getByRole('dialog')
const heading = page.locator('.page-title h1')
const current = () => side.locator('.tree-target[aria-current="page"]').allTextContents()
const menuTarget = side.locator('[data-context-open]')
const copy = 'Скопировать как Markdown'
async function context(row, command, keyboard = false) {
  const before = await current()
  if (keyboard) {
    await row.focus()
    await page.keyboard.press('Shift+F10')
  } else await row.click({ button: 'right' })
  await item(command).waitFor()
  assert.equal(await menu.count(), 1)
  await menuTarget.first().waitFor()
  assert.deepEqual(await current(), before)
}
async function pick(command) {
  await item(command).click()
  await menu.waitFor({ state: 'hidden' })
  await menuTarget.waitFor({ state: 'hidden' })
}
async function dismiss() {
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await menuTarget.waitFor({ state: 'hidden' })
}
async function closeDialog() {
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
}
async function copied(index, text) {
  await pick(copy)
  await page.waitForFunction((n) => window.writes.length >= n, index)
  assert.equal(await page.evaluate(() => window.writes.at(-1)), text)
}
async function verifyFilter() {
  const field = side.getByLabel('Поиск по папкам и спискам')
  await field.waitFor()
  await page.waitForFunction(() => document.activeElement?.matches('.drawer-search input'))
  const rect = await side.locator('.drawer-search').evaluate((node) => {
    const [icon, input, clear] = Array.from(node.children, (child) => child.getBoundingClientRect())
    const box = node.getBoundingClientRect()
    return {
      left: input.left - icon.right,
      right: clear.left - input.right,
      width: input.width,
      center: Math.abs((icon.top + icon.bottom - input.top - input.bottom) / 2),
      inside: icon.left >= box.left && clear.right <= box.right && node.scrollWidth <= node.clientWidth,
    }
  })
  assert.ok(rect.inside && rect.width > 90 && rect.center < 2, JSON.stringify(rect))
  assert.ok(rect.left > 0 && rect.left <= 10 && Math.abs(rect.left - rect.right) <= 1, JSON.stringify(rect))
  await field.fill('кадр')
  await button('Кадры').waitFor()
  assert.equal(await button('Источник').count(), 0)
  await field.dispatchEvent('contextmenu', { button: 2, bubbles: true, cancelable: true })
  assert.equal(await item('Новый проект').count(), 0)
  if (await menu.isVisible()) await page.keyboard.press('Escape')
  await context(button('Кадры'), 'Открыть полку')
  await dismiss()
  assert.equal(await field.inputValue(), 'кадр')
  await button('Очистить фильтр').click()
  await page.waitForFunction(() => document.activeElement?.matches('.tree-find'))
}
try {
  await db.rpc('previews', { done: false })
  const project = (await db.rpc('folder', { name: 'Постановка' })).id
  const child = (await db.rpc('folder', { name: 'Монтаж', folder: project })).id
  const elsewhere = (await db.rpc('folder', { name: 'Источник' })).id
  const plan = (await db.rpc('plan', { name: 'Проверить вечером' })).id
  const [first] = (await db.rpc('add', { folder: project, items: [{ body: 'Введение' }] })).ids
  const [second] = (await db.rpc('add', { folder: child, items: [{ body: 'Монтаж сцены' }] })).ids
  const [other] = (await db.rpc('add', { folder: elsewhere, items: [{ body: 'Другая заметка' }] })).ids
  await db.rpc('arrange', { scope: project, ids: [first, second] })
  await db.rpc('addSteps', { plan, ids: [second, first] })
  await db.rpc('done', { plan, id: second, done: true })
  for (const [scope, name] of [
    [child, 'Кадры'],
    [0, 'Общая схема'],
    [-1, 'Схема входящих'],
  ]) {
    await db.rpc('saveBoard', { scope, name, scene: { nodes: [], edges: [] } })
  }
  await page.goto(db.url)
  await button('Источник').click()
  const card = page.locator('[data-itemid="' + other + '"] .material-body')
  await card.click({ modifiers: ['Control'] })
  await page.locator('.selected.material').waitFor()

  // Right-clicking an inactive project preserves the current page and selection.
  await context(button('Постановка'), 'Раскрыть')
  assert.equal(await heading.innerText(), 'Источник')
  assert.equal(await button('Монтаж').count(), 0)
  assert.equal(await item('Новый проект').count(), 0)
  await copied(1, '- Введение\n- Монтаж сцены')
  assert.equal(await page.locator('.selected.material').count(), 1)
  await context(button('Постановка'), 'Раскрыть')
  await pick('Раскрыть')
  await button('Монтаж').waitFor()
  await context(button('Монтаж'), 'Переименовать или перенести', true)
  await dismiss()
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Монтаж')
  await context(button('Монтаж'), 'Переименовать или перенести')
  await pick('Переименовать или перенести')
  assert.equal(await dialog.getByLabel('Название', { exact: true }).inputValue(), 'Монтаж')
  await closeDialog()
  await context(button('Монтаж'), 'Удалить папку')
  await pick('Удалить папку')
  await button('Отмена', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await db.rpc('state')).folders.length, 3)
  assert.equal(await heading.innerText(), 'Источник')

  await context(button('Проверить вечером'), 'Переименовать')
  await copied(2, '- [x] Монтаж сцены\n- [ ] Введение')
  await context(button('Проверить вечером'), 'Переименовать')
  await pick('Переименовать')
  assert.equal(await dialog.getByLabel('Название', { exact: true }).inputValue(), 'Проверить вечером')
  await closeDialog()
  await context(button('На сегодня'), 'Открыть')
  for (const command of ['Переименовать', 'Удалить список']) assert.equal(await item(command).count(), 0)
  await dismiss()

  await context(button('Проекты'), 'Новый проект')
  await pick('Новый проект')
  await dialog.getByRole('heading', { name: 'Новый проект' }).waitFor()
  await closeDialog()
  await context(button('Списки'), 'Свернуть')
  await pick('Свернуть')
  await button('Проверить вечером').waitFor({ state: 'hidden' })
  await context(button('Списки'), 'Раскрыть')
  await pick('Раскрыть')
  await button('Проверить вечером').waitFor()

  const emptyPoint = await side.locator('.drawer-scroll').evaluate((el) => {
    const r = el.getBoundingClientRect()
    const x = r.left + 25
    for (let y = r.bottom - 8; y > r.top; y -= 3) if (document.elementFromPoint(x, y) === el) return { x, y }
    throw Error('No empty tree space')
  })
  await page.mouse.click(emptyPoint.x, emptyPoint.y, { button: 'right' })
  await item('Новый список').waitFor()
  await pick('Найти папку или список')
  await verifyFilter()

  // The context trigger is a slot and must preserve the original drop target.
  await dragTo(card, button('Проверить вечером'))
  for (let n = 0; n < 50; n++) {
    if ((await db.rpc('state')).steps.some((step) => step.plan === plan && step.item === other)) break
    await wait(60)
  }
  assert.ok((await db.rpc('state')).steps.some((step) => step.plan === plan && step.item === other))
  await button('Раскрыть Монтаж').click()
  await context(button('Кадры'), 'Открыть полку')
  await pick('Открыть')
  await page.locator('.board-frame').waitFor()
  assert.deepEqual(await current(), ['Кадры'])
  for (const [board, label] of [
    ['Схема входящих', 'Входящие'],
    ['Общая схема', 'Все материалы'],
    ['Кадры', 'Монтаж'],
  ]) {
    await context(button(board), 'Открыть полку')
    await pick('Открыть полку')
    await page.waitForFunction(
      (text) =>
        document.querySelector('.drawer .tree-target[aria-current="page"]')?.textContent?.trim() === text,
      label
    )
    assert.equal(await page.locator('.board-frame').count(), 0)
  }
  await context(button('Источник'), 'Создать подпапку')
  await pick('Создать подпапку')
  await dialog.getByLabel('Название', { exact: true }).fill('Ссылки')
  await button('Создать', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await db.rpc('state')).folders.find((f) => f.name === 'Ссылки')?.parent, elsewhere)

  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 360, height: 800 })
  await button('Показать панель', page).click()
  await side.locator('.drawer-scroll').waitFor()
  await context(button('Проверить вечером'), 'Переименовать')
  await dismiss()
  assert.equal(await side.isVisible(), true)
  await button('Найти папку или список').click()
  await verifyFilter()
  await button('Проверить вечером').hover()
  await button('Действия · Проверить вечером').click()
  await item('Переименовать').waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  // Opening the menu above a modal drawer is not enough: a pointer must
  // be able to choose a command and focus its destination dialog.
  await context(button('Проверить вечером'), 'Переименовать')
  await pick('Переименовать')
  assert.equal(await dialog.getByLabel('Название', { exact: true }).inputValue(), 'Проверить вечером')
  await closeDialog()
  assert.deepEqual(errors, [])
  console.log(
    'SIDEBAR CONTEXT PASS · inactive targets, Markdown order, board scopes, keyboard, groups, drag and mobile'
  )
} finally {
  await browser.close()
  await db.stop()
}
