import { dragTo, launchBrowser } from './browser.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import { start, fresh, wait, result } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1370, height: 845 },
  colorScheme: 'dark',
})
const B = (name, parent = page) => parent.getByRole('button', { name, exact: true })
const menu = (name) => page.getByRole('menuitem', { name, exact: true })
const dialog = page.getByRole('dialog')
const side = page.locator('.drawer')
const shelf = page.locator('.material')
const item = (i) => page.locator('[data-itemid="' + i + '"] .material-body')
const order = () => shelf.evaluateAll((a) => a.map((x) => +x.dataset.itemid))
const shot = async (n) => {
  await wait(300)
  await page.screenshot({ path: path.join(result, 'shelf-' + n + '.png') })
}
const query = async (check, message, timeout = 4200) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const state = await db.rpc('state')
    if (await check(state)) return state
    await wait(70)
  }
  throw Error(message + ' ' + JSON.stringify(await order()))
}
async function sort(name) {
  await page.getByRole('button', { name: /^Сортировка и фильтр · / }).click()
  await menu(name).click()
  await wait(290)
}
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.setDefaultTimeout(5400)
try {
  await db.rpc('previews', { done: false })
  const project = (await db.rpc('folder', { name: 'Архитектура' })).id
  const sub = (await db.rpc('folder', { name: 'Свет', folder: project })).id
  const dest = (await db.rpc('folder', { name: 'Черновики' })).id
  const nested = (await db.rpc('folder', { name: 'Глава 1', folder: dest })).id
  await db.rpc('plan', { name: 'Вечер пятницы' })
  await db.rpc('add', {
    folder: project,
    items: [{ body: 'Камера 10' }, { body: 'Камера 2' }, { body: 'Источники' }],
  })
  await db.rpc('add', { folder: sub, items: [{ body: 'Экспозиция' }, { body: 'Цвет' }, { body: 'Lumen' }] })
  await page.goto(db.url)
  await item(6).waitFor()
  await B('Архитектура', side).click()
  await B('Свет', side).waitFor()
  await B('Скрыть панель').click()
  await page.locator('.folder-bar').waitFor()
  await page.keyboard.press('ControlOrMeta+b')
  await B('Скрыть панель').waitFor()
  await page.locator('.folder-bar').waitFor({ state: 'hidden' })
  await wait(350)
  assert.deepEqual(await order(), [6, 5, 4, 3, 2, 1])
  await dragTo(item(6), item(4), { targetPosition: { x: 170, y: 60 } })
  await query((s) => s.orders[0]?.ids[2] === 6, 'Initial drag')
  assert.deepEqual(await order(), [5, 4, 6, 3, 2, 1])
  await page.reload()
  await item(6).waitFor()
  assert.deepEqual(await order(), [5, 4, 6, 3, 2, 1])
  await item(4).click({ modifiers: ['ControlOrMeta'] })
  await item(3).click({ modifiers: ['Shift'] })
  assert.equal(await page.locator('.selected.material').count(), 3)
  await shot('selected')
  await dragTo(item(6), item(5), { targetPosition: { x: 12, y: 70 }, sourcePosition: { x: 112, y: 70 } })
  await query((s) => s.orders[0]?.ids[0] === 4, 'Batch reorder')
  await page.keyboard.press('Escape')
  await wait(360)
  await item(4).focus()
  await page.keyboard.press('Alt+ArrowRight')
  await query((s) => s.orders[0]?.ids[0] === 6, 'Keyboard reorder')
  await wait(300)
  await item(4).focus()
  await page.keyboard.press('Shift+ArrowRight')
  assert.equal(await page.locator('.selected.material').count(), 2)
  await page.keyboard.press('Escape')
  await sort('Сначала старые')
  assert.deepEqual(await order(), [1, 2, 3, 4, 5, 6])
  await sort('По названию')
  assert.ok((await order()).indexOf(2) < (await order()).indexOf(1))
  await sort('Вручную')
  assert.deepEqual(await order(), [6, 4, 3, 5, 2, 1])
  await B('Список').click()
  await B('Добавлено').click()
  await wait(305)
  assert.deepEqual(await order(), [6, 5, 4, 3, 2, 1])
  await dragTo(item(2), item(6), { targetPosition: { x: 112, y: 9 } })
  await query((s) => s.orders[0]?.ids[0] === 2, 'List drag')
  await wait(300)
  await shot('list')
  await item(2).click({ modifiers: ['ControlOrMeta'] })
  await item(6).click({ modifiers: ['ControlOrMeta'] })
  await dragTo(item(2), B('Вечер пятницы', side))
  await query((s) => s.steps.length === 2, 'Drag to plan')
  await B('Раскрыть Черновики', side).click()
  await item(2).click({ modifiers: ['ControlOrMeta'] })
  await item(6).click({ modifiers: ['ControlOrMeta'] })
  await dragTo(item(2), B('Глава 1', side))
  await query((s) => s.items.filter((it) => it.folder === nested).length === 2, 'Drag to folder')
  const moved = page.locator('[data-sonner-toast]').filter({ hasText: 'Перемещено' })
  await B('Отменить', moved).click()
  await query(
    (s) =>
      s.items.find((i) => i.id === 6)?.folder === sub && s.items.find((i) => i.id === 2)?.folder === project,
    'Undo move'
  )
  await B('Полка').click()
  await sort('Крупные карточки')
  await B('Найти папку или список', side).click()
  await side.getByLabel('Поиск по папкам и спискам').fill('глава')
  await B('Глава 1', side).waitFor()
  assert.equal(await B('Свет', side).count(), 0)
  await B('Очистить фильтр', side).click()
  await wait(270)
  await item(2).click({ modifiers: ['ControlOrMeta'] })
  await item(6).click({ modifiers: ['ControlOrMeta'] })
  await B('На доску', page.locator('.selection')).click()
  await query((s) => s.boards[0]?.scope === project, 'Selection to board')
  await page.waitForFunction(() => document.querySelectorAll('.node-card').length === 2)
  await B('Архитектура', side).click()
  await item(2).waitFor()
  await side.locator('.tree-board .tree-target').first().click()
  await page.waitForFunction(() => document.querySelectorAll('.node-card').length === 2)
  await B('Свет', side).click()
  await item(6).waitFor()
  assert.equal((await order()).length, 3)
  assert.equal((await db.rpc('state')).items.length, 6)
  // Aborting a native drag must not attach old card IDs to the next external drop.
  const sourceData = await page.evaluateHandle(() => new DataTransfer())
  await item(6).dispatchEvent('dragstart', { dataTransfer: sourceData })
  await item(6).dispatchEvent('dragend', { dataTransfer: sourceData })
  const textData = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.setData('text/plain', '6')
    return data
  })
  await B('Черновики', side).dispatchEvent('drop', { dataTransfer: textData })
  const after = await query((s) => s.items.length === 7, 'External note after drag cancel')
  assert.equal(after.items.find((i) => i.id === 6).folder, sub)
  assert.ok(after.items.some((i) => i.body === '6' && i.folder === dest))
  await B('Настройки', side).click()
  await B('Агенты · MCP', dialog).click()
  await dialog.locator('.prompt-code').waitFor()
  assert.equal(await dialog.getByRole('switch').count(), 0)
  assert.doesNotMatch(await dialog.locator('.connection-code').textContent(), /--read-only/)
  await shot('mcp')
  await query((s) => s.agentMode === 2, 'MCP write mode')
  await B('Основные', dialog).click()
  await dialog.getByRole('switch', { name: 'Меньше движения' }).click()
  await page.waitForFunction(() => document.documentElement.classList.contains('reduce'))
  await B('Горячие клавиши', dialog).click()
  await shot('keys')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 365, height: 755 })
  await B('Главное меню').click()
  await menu('Настройки').click()
  await shot('settings-small')
  await B('Расширение', dialog).click()
  await dialog.getByRole('link', { name: 'Скачать ZIP' }).waitFor()
  await B('К настройкам').click()
  await B('Резервная копия', dialog).click()
  await B('Сохранить ZIP', dialog).waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(errors, [])
  console.log(
    'SHELF PASS · folder tree, sort, drag grid/list, range selection, group order, arrows, folder/plan drop, cancel and external drop, group undo, board, density, compact settings and agent access'
  )
} catch (err) {
  await shot('issue')
  console.error('visible:', (await page.locator('body').innerText()).slice(-800), errors)
  throw err
} finally {
  await browser.close()
  await db.stop()
}
