// Real keyboard events in the browser, including a simulated desktop capture window.
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { languagePicker, selectLanguage } from './select-helpers.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  reducedMotion: 'reduce',
  viewport: { width: 320, height: 560 },
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const press = (key) => page.keyboard.press(key)
const hidden = { state: 'hidden' }
const folder = page.locator('.folder-select')
const popup = page.locator('.folder-options')
const input = popup.locator('input')
const draft = page.locator('.capture textarea')
const focused = (locator) => locator.evaluate((el) => el === document.activeElement)
const option = (name) => popup.getByRole('option', { name, exact: true })
async function fits(locator) {
  const box = await locator.boundingBox()
  const { width, height } = page.viewportSize()
  assert.ok(
    box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1,
    JSON.stringify(box)
  )
  assert.equal(await page.locator('select:visible').count(), 0)
}
try {
  await db.rpc('previews', { done: false })
  const project = (await db.rpc('folder', { name: 'Проект' })).id
  await db.rpc('folder', { name: 'Сцена 01', folder: project })
  const other = (await db.rpc('folder', { name: 'Архив' })).id
  await db.rpc('folder', { name: 'Сцена 01', folder: other })
  for (let i = 0; i < 82; i++) await db.rpc('folder', { name: 'Series ' + i })
  const name = 'Set ' + 'x'.repeat(84)
  const last = (await db.rpc('folder', { name })).id

  await page.goto(db.base)
  const language = languagePicker(page)
  const menu = page.locator('[data-slot=select-content]')
  await language.press('Enter')
  await menu.waitFor()
  await fits(menu)
  assert.equal(await menu.getByRole('option').count(), 9)
  await press('Escape')
  await menu.waitFor(hidden)
  await page.locator('.language-pref [role=combobox]:focus').waitFor()
  await press('ArrowDown')
  await menu.locator('[role=option]:focus').waitFor()
  await press('e')
  await menu.getByRole('option', { name: 'English' }).and(page.locator(':focus')).waitFor()
  await press('Enter')
  await page.locator('html[lang=en] .language-pref [role=combobox]:focus').waitFor()
  await selectLanguage(page, 'ru')

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(await db.link())
  if (await page.locator('.gate').count()) await page.reload()
  await page.getByRole('button', { name: 'Проект', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Переименовать или перенести' }).click()
  await folder.click()
  await option('В корне проектов').waitFor()
  assert.equal(await option('Проект').count(), 0)
  assert.equal(await option('Сцена 01').count(), 1, 'Exclude descendants of the edited folder')
  await press('Escape')
  await popup.waitFor(hidden)
  await page.locator('.folder-select:focus').waitFor()
  await press('Escape')
  await folder.waitFor(hidden)

  await press('Shift+n')
  await draft.fill('Draft')
  await folder.press('ArrowDown')
  await input.waitFor()
  await input.fill('СЦЕНА')
  assert.deepEqual((await option('Сцена 01').locator('small').allTextContents()).sort(), ['Архив', 'Проект'])
  await input.fill('missing')
  await popup.getByText('Ничего не найдено').waitFor()
  await input.fill('')
  await press('End')
  await option(name).waitFor()
  await press('Escape')
  await popup.waitFor(hidden)
  // The closing popover restores focus after its options have disappeared.
  // Wait for that handoff before sending the clear action to the textarea.
  await page.locator('.folder-select:focus').waitFor()
  assert.equal(await draft.inputValue(), 'Draft')
  await draft.fill('')
  assert.equal(await draft.inputValue(), '')
  await page.getByRole('button', { name: 'Пакетный ввод', exact: true }).click()
  const batch = page.getByLabel('Подборка ссылок')
  await batch.fill('https://example.test/one')
  await folder.click()
  await input.press('ControlOrMeta+Enter')
  assert.ok(await input.isVisible())
  assert.equal(await batch.inputValue(), 'https://example.test/one')
  assert.equal((await db.rpc('state')).items.length, 0)

  // The actual native window is never opened or closed.
  await page.addInitScript((key) => {
    window.isTauri = true
    window.closes = 0
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'capture' } },
      transformCallback: () => 1,
      invoke: async (cmd) => {
        if (cmd === 'bootstrap') return { base: location.origin, key }
        if (cmd === 'plugin:event|listen') return 1
        if (cmd === 'plugin:window|close') return ++window.closes
        throw Error('Unexpected native call ' + cmd)
      },
    }
  }, db.key)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 530, height: 292 })
  await page.goto(db.base + '/?capture=1')
  await draft.fill('Quick draft')
  for (const [width, height] of [
    [530, 292],
    [370, 240],
  ]) {
    await page.setViewportSize({ width, height })
    await folder.press('Enter')
    await input.waitFor()
    await fits(popup)
    assert.ok(await focused(input))
    if (width === 370) await folder.focus()
    await press('ControlOrMeta+Enter')
    assert.ok(await input.isVisible())
    await press('Escape')
    await popup.waitFor(hidden)
    await page.locator('.folder-select:focus').waitFor()
    assert.equal(await page.evaluate(() => window.closes), 0)
    assert.equal(await draft.inputValue(), 'Quick draft')
  }
  await folder.press('Space')
  await input.fill('SET')
  await option(name).waitFor()
  await press('Enter')
  await popup.waitFor(hidden)
  assert.equal(await folder.innerText(), name)
  await fits(folder)
  await fits(page.getByRole('button', { name: 'Добавить', exact: true }))
  await folder.press('ControlOrMeta+Enter')
  await page.waitForFunction(() => window.closes === 1)
  assert.deepEqual(
    (await db.rpc('state')).items.map((item) => item.folder),
    [last]
  )
  assert.deepEqual(errors, [])
  console.log('PICKERS PASS · language, keyboard, folder filtering, nested dialogs, batch and quick capture')
} finally {
  await browser.close()
  await db.stop()
}
