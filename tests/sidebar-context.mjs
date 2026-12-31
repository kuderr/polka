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
  // The mobile drawer and editor can both be exiting. Wait for every dialog
  // to stop painting without requiring the transient set to have one member.
  await page.locator('[role=dialog]:visible').first().waitFor({ state: 'hidden' })
}
async function checkPinnedBoardMenus(childItem) {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 2560, height: 1416 })
  async function resize(width) {
    const handle = await side.locator('.drawer-handle').boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 30)
    await page.mouse.down()
    await page.mouse.move(width, handle.y + 30)
    await page.mouse.up()
    await page.waitForFunction((w) => document.querySelector('.desktop-drawer').offsetWidth === w, width)
  }
  // Radix may hide the tree from assistive technology while a modal menu
  // owns focus. It must still be painted beside the board, even after motion ends.
  async function pinned(width = 242) {
    const layout = await side.evaluate(async (el) => {
      await new Promise(requestAnimationFrame)
      await Promise.allSettled(el.getAnimations().map((animation) => animation.finished))
      const box = el.getBoundingClientRect()
      return {
        expanded: document.querySelector('.drawer-toggle').getAttribute('aria-expanded'),
        visible: getComputedStyle(el).visibility,
        opacity: getComputedStyle(el).opacity,
        inert: el.inert,
        left: box.left,
        width: box.width,
        board: document.querySelector('.main-region').getBoundingClientRect().left,
      }
    })
    assert.deepEqual(layout, {
      expanded: 'true',
      visible: 'visible',
      opacity: '1',
      inert: false,
      left: 0,
      width,
      board: width,
    })
    assert.deepEqual(await current(), ['Кадры'])
  }
  await resize(242)
  await pinned()
  const dots = button('Действия · Кадры')
  for (const useDots of [true, false]) {
    if (useDots) {
      await button('Кадры').hover()
      await dots.click()
    } else await context(button('Кадры'), 'Открыть полку')
    await item('Открыть').hover()
    await item('Открыть полку').hover()
    await pinned()
    assert.ok(await item('Открыть полку').isVisible())
    await dismiss()
    await pinned()
  }
  // An immediate dismissal must also leave the tree available to the keyboard.
  await dots.press('Enter')
  await item('Открыть').waitFor()
  await dismiss()
  await button('Кадры').waitFor()
  await page.keyboard.press('ControlOrMeta+b')
  await side.waitFor({ state: 'hidden' })
  assert.ok(await side.evaluate((el) => el.inert))
  assert.equal(await side.getAttribute('aria-hidden'), 'true')
  await page.keyboard.press('ControlOrMeta+b')
  await side.waitFor()
  await pinned()

  // The folder and its board both have an ellipsis. Check the entire popup
  // before hover can scroll a clipped command into view.
  await resize(398)
  for (const [name, command] of [
    ['Монтаж', 'Переименовать или перенести'],
    ['Кадры', 'Открыть полку'],
  ]) {
    await button(name).hover()
    await button('Действия · ' + name).click()
    await item(command).waitFor()
    await pinned(398)
    const reachable = await menu.evaluate(async (el) => {
      await Promise.allSettled(el.getAnimations().map((animation) => animation.finished))
      const box = el.getBoundingClientRect()
      if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) return false
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) return false
      return [...el.querySelectorAll('[role=menuitem]')].every((row) => {
        const r = row.getBoundingClientRect()
        return row.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })
    })
    assert.ok(reachable, name)
    await item(command).hover()
    await pinned(398)
    await pick(command)
    if (name === 'Монтаж') {
      assert.equal(await dialog.getByLabel('Название', { exact: true }).inputValue(), name)
      await closeDialog()
    } else {
      await page.locator('.board-frame').waitFor({ state: 'hidden' })
      await page.locator('.material[data-itemid="' + childItem + '"]').waitFor()
      assert.deepEqual(await current(), ['Монтаж'])
      await button('Кадры').click()
      await side.locator('.tree-board [aria-current="page"]').waitFor()
      await page.locator('.board-frame').waitFor({ timeout: 15000 })
    }
    await pinned(398)
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 860 })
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
  await card.click({ modifiers: ['ControlOrMeta'] })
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
  await checkPinnedBoardMenus(second)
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
