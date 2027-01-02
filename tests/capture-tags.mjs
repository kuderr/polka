// Capture is optional and local to the current draft. All OS calls, including
// clipboard reads and quick-window close, terminate in the stub below.
import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser, pasteText } from './browser.mjs'
import { start, fresh, result } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 900 },
  reducedMotion: 'reduce',
  colorScheme: 'light',
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const dialog = page.locator('[data-slot=dialog-content]')
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const state = () => db.rpc('state')
const topic = 'Свет и тень'
const keys = []
const uploads = []
page.on('request', (req) => {
  const url = new URL(req.url())
  if (url.pathname === '/api/rpc') keys.push(req.postDataJSON().op)
  if (url.pathname === '/api/tagged-file') uploads.push(url.search)
})
function tagged(data, name) {
  const tag = data.tags.find((t) => t.name === name)
  assert(tag, 'Missing tag ' + name)
  const ids = new Set(data.itemTags.filter(([, id]) => id === tag.id).map(([item]) => item))
  return data.items.filter((item) => ids.has(item.id))
}
async function fits(name) {
  await page.evaluate(() => document.fonts.ready)
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll('html,.capture,[data-slot=dialog-content],.tag-chips,.tag-popover')].some(
      (el) => el.scrollWidth > el.clientWidth + 2
    )
  )
  assert(!overflow, 'Horizontal overflow on ' + name)
}
async function screenshot(name) {
  await fits(name)
  await page.screenshot({ path: path.join(result, 'capture-tags-' + name + '.png') })
}
async function pick(name, shortcut = false) {
  const trigger = page.locator('[data-capture-tags] .tag-picker-trigger')
  await trigger.click()
  const field = page.locator('[data-capture-tags] input')
  await field.fill(name)
  await page
    .locator('[data-capture-tags] [role=option][data-selected=true]')
    .filter({ hasText: name })
    .waitFor()
  if (shortcut) {
    await field.press('Control+Enter')
    assert.equal(await field.inputValue(), name)
    assert.equal(await page.locator('[data-capture-tags] .tag-chip').count(), 0)
  }
  await field.press('Enter')
  await page.locator('[data-capture-tags] .tag-chip').filter({ hasText: name }).waitFor()
  await field.press('Escape')
  await field.waitFor({ state: 'hidden' })
  await trigger.waitFor()
}
async function batch() {
  await page.locator('.add-btn').click()
  await pick(topic)
  await button('Пакетный ввод', dialog).click()
  const urls = ['one', 'skip', 'three'].map((part) => 'https://capture.invalid/' + part)
  await dialog.getByLabel('Подборка ссылок').fill(urls.join('\n'))
  await dialog.getByRole('checkbox').nth(1).click()
  await dialog.locator('.tag-chip').filter({ hasText: topic }).waitFor()
  await screenshot('mobile')
  const long = '研究'.repeat(50)
  await pick(long)
  await fits('mobile with a long tag')
  await dialog.locator('.tag-chip').filter({ hasText: long }).click()
  await button('Сохранить · 2', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  const saved = await state()
  assert(!saved.tags.some((t) => t.name === long))
  assert(!saved.items.some((i) => i.url === urls[1]))
  assert.deepEqual(
    tagged(saved, topic)
      .filter((i) => i.url)
      .map((i) => i.url),
    [urls[2], urls[0]]
  )
}
async function plan() {
  const snapshot = await state()
  const group = tagged(snapshot, topic)
  const done = group.at(-1).id
  const { id } = await db.rpc('plan', { name: 'Освещение' })
  await db.rpc('addSteps', { plan: id, ids: [done] })
  await db.rpc('done', { plan: id, id: done, done: true })
  await page.evaluate((id) => localStorage.setItem('polka.place', JSON.stringify({ type: 'plan', id })), id)
  await page.reload()
  await button('Выбрать с полки').click()
  const search = dialog.getByLabel('Поиск материалов')
  await search.fill('#све')
  await dialog.getByRole('option').filter({ hasText: topic }).waitFor()
  await search.press('Escape')
  await dialog.getByRole('option').waitFor({ state: 'hidden' })
  assert(await search.isVisible(), 'Escape must close only the tag suggestions')
  await search.fill('#свет')
  await dialog.getByRole('option').filter({ hasText: topic }).waitFor()
  await search.press('ArrowDown')
  await search.press('Enter')
  assert.equal((await search.inputValue()).trim(), '#"' + topic + '"')
  const count = group.length - 1
  const all = button('Выбрать все · ' + count, dialog)
  await all.click()
  await button('Снять выделение · ' + count, dialog).click()
  await all.click()
  await button('Добавить · ' + count, dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  const steps = (await state()).steps.filter((s) => s.plan === id)
  assert.deepEqual(
    steps.map((s) => s.item),
    [done, ...group.slice(0, -1).map((item) => item.id)]
  )
  assert.equal(steps[0].done, 1)
  await button('Выбрать с полки').click()
  await dialog.getByLabel('Поиск материалов').fill('#"' + topic + '" ')
  await dialog.getByText('Ничего не найдено').waitFor()
  await page.keyboard.press('Escape')
}
async function desktop() {
  keys.length = 0
  await page.setViewportSize({ width: 370, height: 240 })
  await page.goto(db.base + '/?capture=1')
  const field = page.getByLabel('Ссылки или заметка')
  await field.fill('https://capture.invalid/quick')
  await pick(topic, true)
  // Reopen the picker and focus the URL just before Radix runs its delayed
  // close handler. Enter must still reach the textarea, not the tag button.
  await page.locator('[data-capture-tags] .tag-picker-trigger').click()
  await page.locator('.tag-popover').evaluate((menu) => {
    menu.addEventListener(
      'focusScope.autoFocusOnUnmount',
      () => {
        document.querySelector('.quick textarea').focus()
        window.sample.refocused = true
      },
      { once: true }
    )
  })
  await page.locator('[data-capture-tags] input').press('Escape')
  await page.waitForFunction(() => window.sample.refocused)
  assert.ok(await field.evaluate((el) => document.activeElement === el), 'Tag picker stole URL focus')
  await page.setViewportSize({ width: 530, height: 292 })
  assert.equal(await page.evaluate(() => window.sample.closes), 0)
  assert(!keys.includes('state') && keys.includes('navigation'))
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.sample.closes === 1)
  assert.equal(await page.locator('.tag-chip').count(), 0)
  assert.equal(await field.inputValue(), '')
  assert(tagged(await state(), topic).some((i) => i.url.endsWith('/quick')))
  const note = 'Сохранить из другого приложения'
  await field.fill(note)
  const failAdd = (route) =>
    route.request().postDataJSON().op === 'add' ? route.abort('failed') : route.continue()
  await page.route('**/api/rpc', failAdd)
  await button('Добавить').click()
  await page.getByRole('alert').waitFor()
  assert.equal(await field.inputValue(), note)
  assert.equal(await page.evaluate(() => window.sample.closes), 1)
  await page.unroute('**/api/rpc', failAdd)
  await button('Добавить').click()
  await page.waitForFunction(() => window.sample.closes === 2)
  assert.equal((await state()).items.filter((i) => i.body === note).length, 1)
  assert.equal(await page.evaluate(() => window.sample.reveals), 0)
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.goto(db.base + '/?desktop=1')
  await page.locator('.add-btn').click()
  await button('Сбор из буфера', dialog).click()
  assert.equal(await page.evaluate(() => window.sample.reads), 0)
  const before = await state()
  const copy = (text) =>
    page.evaluate((text) => {
      window.sample.text = text
    }, text)
  await button('Начать сбор', dialog).click()
  await page.waitForFunction(() => window.sample.reads > 0)
  const urls = ['include', 'excluded'].map((part) => 'https://draft.invalid/' + part)
  await copy(urls.join('\n'))
  await dialog.getByText(urls[0], { exact: true }).waitFor()
  await button('Остановить', dialog).click()
  assert.equal(await dialog.getByRole('checkbox').count(), 2)
  await dialog.getByRole('checkbox').nth(1).click()
  await pick('Подборка')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await button('Черновики · 2').click()
  await dialog.locator('.tag-chip').filter({ hasText: 'Подборка' }).waitFor()
  assert.equal(await dialog.getByRole('checkbox').nth(1).isChecked(), false)
  assert.equal((await state()).rev, before.rev)
  assert(!(await page.evaluate(() => JSON.stringify(localStorage).includes('draft.invalid'))))
  await page.route('**/api/rpc', (route) =>
    route.request().postDataJSON().op === 'add' ? route.abort('failed') : route.continue()
  )
  const save = button('Сохранить · 1', dialog)
  await save.click()
  await dialog.getByRole('alert').waitFor()
  await page.unroute('**/api/rpc')
  assert.equal((await state()).rev, before.rev)
  await save.click()
  await dialog.waitFor({ state: 'hidden' })
  const after = await state()
  assert.equal(after.items.length, before.items.length + 1)
  assert.deepEqual(
    tagged(after, 'Подборка').map((i) => i.url),
    [urls[0]]
  )
  await page.locator('.add-btn').click()
  await button('Сбор из буфера', dialog).click()
  const previousReads = await page.evaluate(() => window.sample.reads)
  await button('Начать сбор', dialog).click()
  await page.waitForFunction((previous) => window.sample.reads > previous, previousReads)
  await copy('https://draft.invalid/reset')
  await dialog.getByText('https://draft.invalid/reset').waitFor()
  await pick('Отменённый тег')
  await button('Сбросить', dialog).click()
  assert.equal(await dialog.locator('.tag-chip').count(), 0)
  assert.equal(await dialog.getByRole('checkbox').count(), 0)
  assert.equal((await state()).rev, after.rev)
}

try {
  await db.rpc('previews', { done: false })
  await page.addInitScript((key) => {
    Object.defineProperty(navigator, 'platform', { value: 'Win32' })
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    const params = new URLSearchParams(location.search)
    if (!params.has('desktop') && !params.has('capture')) return
    window.isTauri = true
    localStorage.removeItem('polka.place')
    const sample = (window.sample = {
      text: 'https://draft.invalid/previous',
      reads: 0,
      closes: 0,
      reveals: 0,
    })
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: params.has('capture') ? 'capture' : 'main' } },
      transformCallback: (handler) => handler,
      unregisterCallback: () => {},
      invoke: async (name) => {
        if (name === 'bootstrap') return { base: location.origin, key }
        if (name === 'plugin:window|close') return ++sample.closes
        if (['show_library', 'plugin:window|show', 'plugin:window|set_focus'].includes(name))
          return ++sample.reveals
        if (name === 'plugin:clipboard-manager|read_text') {
          sample.reads++
          return sample.text
        }
        if (name === 'sync_folder') return { state: 'off' }
        if (name === 'reference_shortcut') return 'available'
        if (name === 'set_language' || name.startsWith('plugin:')) return 1
        throw Error('Unexpected native call ' + name)
      },
    }
  }, db.key)
  await page.goto(db.url)
  await page.locator('.add-btn').waitFor()
  const text = 'Обычная вставка #текст\nhttps://lesson.invalid/notes'
  await pasteText(page, text)
  const toast = page.locator('[data-sonner-toast][data-front=true]')
  await button('Теги', toast).click()
  const pasted = await state()
  assert.equal(pasted.items.length, 1)
  assert.equal(pasted.items[0].body, text)
  assert.deepEqual(pasted.tags, [])
  await dialog.getByLabel('Добавить тег').fill(topic)
  await dialog.getByRole('option').filter({ hasText: topic }).click()
  await button('Применить', dialog).click()
  await dialog.waitFor({ state: 'hidden' })

  await page.keyboard.press('Shift+n')
  await dialog.getByLabel('Ссылки или заметка').fill('Схема освещения')
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'Свет.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Light'),
  })
  await pick(topic, true)
  await pick('Практика')
  await screenshot('desktop')
  await page.route('**/api/tagged-file', (route) => route.abort('failed'), { times: 1 })
  await button('Добавить · 2', dialog).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await dialog.locator('textarea').inputValue(), '')
  assert.equal(await dialog.locator('.tag-chip').count(), 2)
  await button('Добавить', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  const mixed = await state()
  assert.equal(mixed.items.length, 3)
  assert.deepEqual(
    tagged(mixed, 'Практика').map((i) => i.kind),
    ['file', 'note']
  )
  assert.equal(tagged(mixed, topic).length, 3)
  assert.deepEqual(uploads, ['', ''])
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await batch()
  await page.setViewportSize({ width: 1280, height: 860 })
  await plan()
  await desktop()
  assert.deepEqual(errors, [])
  console.log(
    'CAPTURE TAGS PASS · paste, mixed uploads and retry, tab completion, study order, web batch, quick mode and clipboard review with synthetic Tauri'
  )
} catch (error) {
  await page.screenshot({ path: path.join(result, 'capture-tags-error.png') })
  throw error
} finally {
  await browser.close()
  await db.stop()
}
