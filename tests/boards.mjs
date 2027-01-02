import { dragTo, launchBrowser } from './browser.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { start, fresh, wait, result } from './fixture.mjs'

const server = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1380, height: 910 },
  reducedMotion: 'no-preference',
  colorScheme: 'light',
})
page.setDefaultTimeout(4800)
const errors = []
page.on('pageerror', (err) => {
  errors.push(err.message)
  console.error(err.message)
})
page.on('console', (msg) => {
  if (['warning', 'error'].includes(msg.type())) console.log(msg.type(), msg.text().slice(0, 200))
})
const B = (name, parent = page) => parent.getByRole('button', { name, exact: true })
const menu = (name) => page.getByRole('menuitem', { name, exact: true })
const dialog = page.getByRole('dialog')
const nodes = page.locator('.react-flow__node')
const card = page.locator('.node-card')
const count = async (loc, n) => {
  await page.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n, [loc, n])
}
const shot = async (n) => {
  await wait(300)
  await page.screenshot({ path: path.join(result, 'board-' + n + '.png') })
}
const query = async (check, message, timeout = 5000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const state = await server.rpc('state')
    if (await check(state)) return state
    await wait(90)
  }
  throw Error(message)
}
const inspect = async (test) =>
  query(
    async (state) =>
      state.boards.length && test((await server.rpc('board', { id: state.boards[0].id })).scene),
    'Saved scene mismatch ' + test
  )
const point = async (el, px = 0.5, py = 0.5) => {
  const r = await el.boundingBox()
  assert.ok(r)
  return { x: r.x + r.width * px, y: r.y + r.height * py }
}
async function drag(a, b) {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 18 })
  await page.mouse.up()
}
try {
  await server.rpc('previews', { done: false })
  await page.goto(server.url)
  await page.getByText('Попробовать на примере Unreal Engine').click()
  const material = page.locator('.mat-grid .material')
  await material.nth(5).waitFor()
  await shot('shelf')
  await B('Доска').click()
  await B('Разложить 6 карточек').waitFor()
  await shot('empty')
  // A fast zoom to fit can deliver hidden and visible entries together.
  // Batch them here so the regression doesn't depend on browser timing.
  await page.evaluate(() => {
    const Native = window.IntersectionObserver
    window.IntersectionObserver = class extends Native {
      constructor(notify, options) {
        super((entries, observer) => {
          const last = entries.at(-1)
          if (last?.isIntersecting && last.target.matches('.node-card .preview img'))
            notify([{ target: last.target, isIntersecting: false }, last], observer)
          else notify(entries, observer)
        }, options)
      }
    }
  })
  // Temporary panning must not unmount the focused button before keyup.
  await B('Разложить 6 карточек').press('Space')
  await count('.node-card', 6)
  await page.waitForFunction(() => {
    const pictures = [...document.querySelectorAll('.node-card .preview img')]
    return pictures.length === 5 && pictures.every((im) => im.naturalWidth > 0)
  })
  await inspect((scene) => scene.nodes.length === 6)
  await shot('initial')
  const before = await point(card.first())
  await drag(before, { x: before.x + 56, y: before.y - 58 })
  await wait(300)
  const moved = await point(card.first())
  assert.ok(moved.x - before.x > 45 && moved.y - before.y < -43, JSON.stringify({ before, moved }))
  await B('Связь').click()
  await card.first().click()
  await card.nth(1).click()
  await count('.react-flow__edge', 1)
  await B('Подписать связь').click()
  await dialog.getByLabel('Подпись связи').fill('Изучить')
  await B('Готово', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  await inspect((scene) => scene.edges[0]?.text === 'Изучить')
  const first = await point(card.first())
  const last = await point(card.last())
  await B('Стикер').click()
  await page.mouse.click(last.x + 155, first.y + 64)
  const field = page.getByLabel('Текст на доске')
  await field.fill('Проверить свет на закате')
  await field.press('ControlOrMeta+Enter')
  await B('Мята').click()
  await inspect((scene) =>
    scene.nodes.some((b) => b.kind === 'note' && b.tone === 'mint' && b.text === 'Проверить свет на закате')
  )
  await B('Фигуры').click()
  await B('Ромб').click()
  const surface = page.locator('.work-area')
  const a = await point(surface, 0.18, 0.76)
  await page.mouse.click(a.x, a.y)
  await page.locator('.node-diamond').dblclick()
  await field.fill('Какой ракурс?')
  await field.press('Escape')
  await B('Карандаш').click()
  await B('Коралловый').click()
  await page.mouse.move(a.x + 2, a.y - 80)
  await page.mouse.down()
  for (let n = 0; n < 42; n++) await page.mouse.move(a.x + 2 + n * 3, a.y - 80 + Math.sin(n / 4) * 9)
  await page.mouse.up()
  await count('.node-ink', 1)
  await inspect((scene) => scene.nodes.some((b) => b.kind === 'ink' && b.points.length > 20))
  await B('Указатель').click()
  await B('Вместить доску').click()
  await shot('sketch')
  await page.keyboard.press('ControlOrMeta+z')
  await count('.node-ink', 0)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await count('.node-ink', 1)
  await inspect((scene) => scene.nodes.length === 9 && scene.edges.length === 1)
  await B('Действия с доской').click()
  await menu('Переименовать').click()
  await dialog.getByLabel('Название доски').waitFor()
  await wait(230)
  assert.ok(await dialog.getByLabel('Название доски').evaluate((el) => el === document.activeElement))
  await dialog.getByLabel('Название доски').fill('Свет и композиция')
  await B('Сохранить', dialog).click()
  await query((s) => s.boards[0]?.name === 'Свет и композиция', 'rename failed')
  await page.reload()
  await count('.node-card', 6)
  await count('.node-ink', 1)
  await count('.react-flow__edge', 1)
  await shot('loaded')
  assert.equal(await nodes.count(), 9)
  await B('Действия с доской').click()
  const download = page.waitForEvent('download')
  await menu('Сохранить в PNG').click()
  const dl = await download
  const png = await fs.readFile(await dl.path())
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  assert.ok(png.length > 15000)
  await fs.writeFile(path.join(result, 'board-export.png'), png)
  const focus = card.nth(1)
  await focus.click()
  await page.keyboard.press('Delete')
  await inspect((scene) => scene.nodes.length === 8 && !scene.edges.length)
  assert.equal((await server.rpc('state')).items.length, 6)
  await B('Добавить с полки').click()
  await page.locator('.board-match').filter({ hasNotText: 'На доске' }).first().click()
  await B('Разместить · 1').click()
  await count('.node-card', 6)
  await inspect((scene) => scene.nodes.length === 9)
  await B('Выбрать доску · Свет и композиция').click()
  await menu('Новая доска').click()
  await dialog.getByLabel('Название доски').waitFor()
  await wait(230)
  assert.ok(await dialog.getByLabel('Название доски').evaluate((el) => el === document.activeElement))
  await dialog.getByLabel('Название доски').fill('Вторая схема')
  await B('Создать', dialog).click()
  await B('Разложить 6 карточек').waitFor()
  await B('Добавить').click()
  await dialog.getByLabel('Ссылки или заметка').fill('Проверить туман вечером')
  await page.keyboard.press('ControlOrMeta+Enter')
  await count('.node-card', 1)
  await query(
    async (s) =>
      s.boards.length === 2 && (await server.rpc('board', { id: s.boards[1].id })).scene.nodes.length === 1,
    'new shelf item failed'
  )
  await B('Добавить с полки').click()
  const matches = page.locator('.board-match').filter({ hasNotText: 'На доске' })
  await matches.nth(1).click()
  await matches.first().click()
  await dragTo(matches.first(), surface, { targetPosition: { x: 255, y: 380 } })
  await count('.node-card', 3)
  await query(
    async (s) =>
      s.items.length === 7 && (await server.rpc('board', { id: s.boards[1].id })).scene.nodes.length === 3,
    'drag from board picker'
  )
  await B('Выбрать доску · Вторая схема').click()
  await menu('Свет и композиция').click()
  await count('.node-card', 6)
  await page.setViewportSize({ width: 390, height: 810 })
  await B('Вместить доску').click()
  await shot('phone')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await B('Показать панель').click()
  await shot('phone-menu')
  await B('Скрыть панель', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1380, height: 890 })
  await B('Вместить доску').click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('dark')
  assert.deepEqual(errors, [])
  console.log(
    'BOARD PASS · 2 boards, free drag, linked card references, labels, palette, shapes, pen, undo/redo, persistence, PNG, picker, drag from shelf, mobile drawer'
  )
} catch (err) {
  await shot('issue')
  console.error('visible:', (await page.locator('body').innerText()).slice(-580))
  throw err
} finally {
  await browser.close()
  await server.stop()
}
