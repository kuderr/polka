import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'
import { selectLanguage } from './select-helpers.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 900 },
  colorScheme: 'light',
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const right = { button: 'right' }
const menu = page.locator('[data-slot="context-menu-content"][data-state="open"]')
const action = (name) => menu.getByRole('menuitem', { name, exact: true })
const button = (name) => page.getByRole('button', { name, exact: true })
const note = page.locator('.node-note').first()
const card = page.locator('.node-card').first()
const editor = page.getByLabel('Текст на доске')
const caption = page.getByLabel('Подпись связи')
const area = page.locator('.work-area')
const canvas = page.getByRole('application', { name: 'Доска' })
const selected = page.locator('.react-flow__node.selected')
const choose = async (name) => {
  await action(name).click()
  await menu.waitFor({ state: 'hidden' })
}
const blank = async (x = 0.72, y = 0.23) => {
  const box = await area.boundingBox()
  const at = { x: box.x + box.width * x, y: box.y + box.height * y }
  await page.mouse.click(at.x, at.y, right)
  await action('Новый стикер').waitFor()
  return at
}
const centered = async (locator, at) => {
  await locator.waitFor()
  const box = await locator.boundingBox()
  const d = Math.hypot(box.x + box.width / 2 - at.x, box.y + box.height / 2 - at.y)
  assert.ok(d <= 3, JSON.stringify({ at, box }))
}

try {
  await db.rpc('previews', { done: false })
  const { ids } = await db.rpc('add', {
    items: [
      { title: 'На схеме', body: 'Оригинал' },
      { title: 'Вторая карточка', body: 'Из меню' },
    ],
  })
  const { id } = await db.rpc('saveBoard', {
    name: 'Связи',
    scene: {
      nodes: [
        { id: 'a', kind: 'note', x: 200, y: 220, w: 230, h: 190, text: 'Идея', tone: 'blue' },
        { id: 'b', kind: 'card', x: 640, y: 220, w: 236, h: 190, item: ids[0] },
      ],
      edges: [{ id: 'wire', from: 'a', to: 'b', start: 'r', end: 'l' }],
    },
  })
  const saved = async (check) => {
    for (let i = 0; i < 80; i++) {
      if (check((await db.rpc('board', { id })).scene)) return
      await wait(75)
    }
    throw Error('Board did not persist ' + check)
  }
  await page.addInitScript(() => {
    localStorage.setItem('polka.shortcuts', JSON.stringify({ duplicate: 'Shift+KeyY' }))
  })
  await page.goto(db.url)
  await button('Доска').click()
  await note.waitFor()

  // Switching language refreshes live labels without changing the note or its selection.
  await note.click()
  await selected.waitFor()
  await page.keyboard.press('ControlOrMeta+,')
  await selectLanguage(page, 'en')
  await page.locator('.react-flow__edge[aria-label="Connector"]').waitFor({ state: 'attached' })
  assert.equal(await card.getAttribute('aria-label'), 'Card ' + ids[0])
  assert.equal(await card.locator('.live-open').getAttribute('aria-label'), 'Open · На схеме')
  assert.equal(await note.getAttribute('aria-label'), 'Идея')
  await selectLanguage(page, 'ru')
  await page.locator('.react-flow__edge[aria-label="Связь"]').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await selected.count(), 1)

  // Mouse-only access to the Hand tool remains available from empty space.
  await blank()
  await choose('Рука')
  await page.locator('.work-area.tool-pan').waitFor()
  assert.equal(await button('Рука').getAttribute('aria-pressed'), 'true')
  await blank()
  await choose('Указатель')
  await page.locator('.work-area.tool-select').waitFor()
  // Board shortcuts must leave activation of a focused button to the browser.
  await page.keyboard.press('h')
  await button('Рука').press('Enter')
  await button('Указатель').press('Space')
  await page.locator('.work-area.tool-select').waitFor()
  assert.equal(await editor.count(), 0)

  await canvas.press('Shift+F10')
  await action('Новый стикер').waitFor()
  // Move focus as soon as the menu has closed, before Radix's deferred
  // restoration. This also covers non-button targets such as graph nodes.
  await note.evaluate((node) => {
    const owner = document.querySelector('[data-context-open]')
    const observer = new MutationObserver(() => {
      if (owner.hasAttribute('data-context-open')) return
      observer.disconnect()
      node.focus({ preventScroll: true })
    })
    observer.observe(owner, { attributes: true, attributeFilter: ['data-context-open'] })
  })
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  )
  assert.ok(await note.evaluate((node) => document.activeElement === node), 'Closing menu stole node focus')
  await page.keyboard.press('Shift+F10')
  assert.match(await action('Дублировать').innerText(), /Y/)
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await note.click(right)
  await choose('Изменить текст')
  await page.locator('textarea.board-editor:focus').waitFor()
  await editor.fill('Поправка')
  await editor.click(right)
  assert.equal(await menu.count(), 0)
  await editor.press('Escape')
  assert.equal(await note.getAttribute('aria-label'), 'Поправка')
  await note.dblclick()
  assert.equal(await editor.inputValue(), 'Поправка')
  await editor.press('Escape')
  await note.click(right)
  await choose('Дублировать')
  await page.locator('.node-note').nth(1).waitFor()
  await blank()
  await choose('Отменить действие')
  await page.locator('.node-note').nth(1).waitFor({ state: 'detached' })

  // Right-click the actual SVG stroke, then the end of its wider HTML caption.
  const edge = await page.locator('.react-flow__edge-path').boundingBox()
  await page.mouse.click(edge.x + edge.width / 2, edge.y + edge.height / 2, right)
  await choose('Подписать связь')
  await caption.fill('Последовательность')
  await caption.press('Enter')
  const label = page.locator('.wire-text')
  await label.click({ ...right, position: { x: 7, y: 6 } })
  await choose('Пунктир')
  await saved((s) => s.edges[0].dashed && s.edges[0].text === 'Последовательность')
  await label.click(right)
  await choose('Стрелка')
  await saved((s) => s.edges[0].plain)
  await label.dblclick()
  await caption.press('Escape')
  await caption.waitFor({ state: 'hidden' })

  await card.click(right)
  await choose('Открыть карточку')
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })

  // The keyboard must respect the same trash state as double-click and the menu.
  await db.rpc('trash', { ids: [ids[0]], trashed: true })
  await card.locator('.board-missing').waitFor()
  await card.click()
  await card.press('F2')
  await page.getByText('Материал в корзине', { exact: true }).first().waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await db.rpc('trash', { ids: [ids[0]], trashed: false })
  await card.locator('.live-card').waitFor()
  await card.click()
  await card.press('F2')
  await page.getByRole('dialog').getByText('Оригинал', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })

  // Marquee selection gets its own pointer target, even on the gap between blocks.
  const left = await note.boundingBox()
  const rightmost = await card.boundingBox()
  await page.keyboard.down('Shift')
  await page.mouse.move(left.x - 20, left.y - 20)
  await page.mouse.down()
  await page.mouse.move(rightmost.x + rightmost.width + 20, rightmost.y + rightmost.height + 20, {
    steps: 10,
  })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await page.locator('.react-flow__nodesselection-rect').click(right)
  await action('Вместить выделение').waitFor()
  assert.equal(await selected.count(), 2)
  await choose('Снять выделение')
  await selected.first().waitFor({ state: 'hidden' })

  await button('Уменьшить').click()
  const point = await blank()
  await choose('Новый стикер')
  await editor.fill('В точке клика')
  await editor.press('Escape')
  const added = page.locator('.node-note').filter({ hasText: 'В точке клика' })
  await centered(added, point)
  await added.click(right)
  await choose('Начать связь')
  await page.getByText('Теперь выбери второй блок').waitFor()
  await card.click()
  await saved((s) => s.edges.length === 2 && s.edges[1].to === 'b')

  const place = await blank(0.27, 0.82)
  await choose('Добавить с полки')
  await page.getByLabel('Найти материал').fill('Вторая карточка')
  await page.locator('.board-match').click()
  await button('Разместить · 1').click()
  await centered(page.locator('.node-card').filter({ hasText: 'Вторая карточка' }), place)

  await blank(0.24, 0.2)
  await choose('Выделить всё')
  await selected.nth(3).waitFor()
  assert.equal(await button('Дублировать').count(), 0)
  await canvas.press('Shift+KeyY')
  assert.equal(await page.locator('.react-flow__node').count(), 4)
  assert.equal(await selected.count(), 4)
  await card.click(right)
  await action('Вместить выделение').waitFor()
  assert.equal(await selected.count(), 4)
  assert.equal(await action('Дублировать').count(), 0)
  assert.equal(await action('Открыть карточку').count(), 0)
  await choose('Убрать с доски')
  await page.locator('.blank-board').waitFor()
  await saved((s) => !s.nodes.length && !s.edges.length)
  const state = await db.rpc('state')
  assert.ok(ids.every((id) => state.items.some((i) => i.id === id && !i.trashed)))
  await blank()
  await choose('Отменить действие')
  await saved((s) => s.nodes.length === 4 && s.edges.length === 2 && s.nodes[0].text === 'Поправка')

  await button('Карандаш').click()
  const drawing = await blank(0.24, 0.2)
  await choose('Прямоугольник')
  await centered(page.locator('.node-rect'), drawing)
  await button('Отменить действие').click()
  await page.locator('.node-rect').waitFor({ state: 'hidden' })

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 740 })
  await button('Вместить доску').click()
  await blank(0.86, 0.24)
  const box = await menu.boundingBox()
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 361 && box.y + box.height <= 741)
  await page.keyboard.press('Escape')
  assert.deepEqual(errors, [])
  console.log('Board menus OK: keyboard, editor, edge and label, insertion, selection, undo, mobile')
} finally {
  await browser.close()
  await db.stop()
}
