import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const { ids } = await db.rpc('add', {
    items: ['Первый', 'Второй', 'Третий'].map((title) => ({ title, body: title })),
  })
  const { id: plan } = await db.rpc('plan', { name: 'Практика' })
  await db.rpc('addSteps', { plan, ids: [ids[0]] })
  const nodes = [...'abc'].map((id, i) => ({
    id,
    kind: 'card',
    item: ids[i],
    x: i * 300,
    y: 0,
    w: 230,
    h: 180,
  }))
  nodes.push({ id: 'note', kind: 'note', x: 300, y: 250, w: 220, h: 150, text: 'Черновик' })
  const edges = [{ id: 'ab', from: 'a', to: 'b', start: 'r', end: 'l' }]
  const { id } = await db.rpc('saveBoard', { name: 'Занятия', scene: { nodes, edges } })
  const read = () => db.rpc('board', { id })
  const original = await read()
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const key = (stroke) => page.keyboard.press(stroke)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const card = (id) => page.locator('.node-card[data-id="' + id + '"]')
  const focus = page.locator('.board-focus')
  const options = page.locator('.board-options')
  const menu = page.getByRole('menu')
  const view = page.locator('.board-view')
  const done = (id, value) =>
    card(id)
      .locator('.board-progress[aria-pressed="' + value + '"]')
      .waitFor()
  const dimmed = () => page.locator('.node-card.outside-focus[data-id="c"]').waitFor()
  const close = async (popup) => {
    await key('Escape')
    await popup.waitFor({ state: 'hidden' })
  }
  async function hint(control, label) {
    await control.hover()
    await page.getByRole('tooltip', { name: label, exact: true }).waitFor()
    await page.mouse.move(2, 2, { steps: 4 })
    await page.getByRole('tooltip').waitFor({ state: 'hidden' })
  }
  async function menuKeys(f, g) {
    await card('a').click({ button: 'right' })
    for (const [name, expected] of [
      ['Фокус', f],
      ['Готово', g],
    ]) {
      const item = menu.getByRole('menuitem', { name, exact: true })
      assert.equal(await item.locator('[data-slot=context-menu-shortcut]').textContent(), expected)
    }
    await key('f')
    await key('g')
    await close(menu)
    assert.equal(await focus.count(), 0)
    await done('a', false)
  }
  await page.goto(db.url)
  await button('Доска').click()
  await card('a').waitFor()
  await key('f')
  await key('Shift+f')
  assert.equal(await focus.count(), 0)
  await card('a').click()
  await key('g')
  await key('ControlOrMeta+Enter')
  assert.deepEqual(await read(), original)
  await button('Настроить вид доски').click()
  await view.getByRole('switch').click()
  await key('f')
  await key('g')
  await close(view)
  await menuKeys('F', 'G')
  await hint(button('Готово', options), 'Готово · G')
  await hint(button('Фокус', options), 'Фокус · F')

  // Physical positions apply across layouts. IME and autorepeat must not toggle anything.
  for (const flags of [{ isComposing: true }, { repeat: true }]) {
    await card('a').dispatchEvent('keydown', { code: 'KeyF', key: 'а', ...flags })
    await card('a').dispatchEvent('keydown', { code: 'KeyG', key: 'п', ...flags })
    assert.equal(await focus.count(), 0)
    await done('a', false)
  }
  await card('a').dispatchEvent('keydown', { code: 'KeyF', key: 'а' })
  await dimmed()
  await key('Shift+f')
  await card('c').waitFor({ state: 'hidden' })
  await key('Shift+f')
  await dimmed()
  await key('ControlOrMeta+a')
  await key('g')
  await done('a', true)
  await done('b', true)
  await done('c', false)
  await key('g')
  await done('a', false)
  await done('b', false)
  await key('f')
  await focus.waitFor({ state: 'hidden' })
  await key('f')
  await dimmed()
  await close(focus)
  await key('Escape')

  // A dialog and the inline editor own their keystrokes, even with a selection beneath.
  await card('a').click()
  await key('F2')
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await key('f')
  await key('g')
  await close(dialog)
  assert.equal(await focus.count(), 0)
  await done('a', false)
  await page.locator('.node-note').dblclick()
  const editor = page.locator('.board-editor')
  await editor.pressSequentially('fg')
  assert.equal(await editor.inputValue(), 'fg')
  assert.equal(await focus.count(), 0)
  await close(editor)
  await key('ControlOrMeta+Enter')
  await page.getByRole('status', { name: 'Все изменения сохранены' }).waitFor()

  // Rebinding also changes the hints. Only the active list receives the new mark.
  await page.evaluate(() =>
    localStorage.setItem(
      'polka.shortcuts',
      JSON.stringify({
        boardFocus: 'KeyY',
        boardFocusToggle: 'Shift+KeyY',
        markDone: 'KeyU',
      })
    )
  )
  await page.reload()
  await menuKeys('Y', 'U')
  await key('f')
  await key('g')
  assert.equal(await focus.count(), 0)
  await done('a', false)
  await button('Настроить вид доски').click()
  await view.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Практика' }).click()
  await close(view)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 780 })
  await key('y')
  await dimmed()
  await key('Shift+f')
  await dimmed()
  await hint(button('Скрыть остальные', focus), 'Скрыть остальные · Shift + Y')
  await hint(button('Выйти из фокуса', focus), 'Выйти из фокуса · Y · Esc')
  await key('Shift+y')
  await card('c').waitFor({ state: 'hidden' })
  await key('u')
  await done('a', true)
  assert.ok((await db.rpc('state')).steps.find((s) => s.plan === plan && s.item === ids[0]).done)
  assert.ok((await read()).scene.nodes.every((n) => !n.done))
  await key('y')
  await focus.waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  console.log('BOARD HOTKEYS PASS · focus, dim/hide, progress, lists, editor guards and remapped hints')
} finally {
  await browser?.close()
  await db.stop()
}
