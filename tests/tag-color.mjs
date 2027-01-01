import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

// All tags, preferences and browser storage belong to this generated profile.
// The native picker is focused, not opened; no OS dialog or clipboard is used.
const db = await start(await fresh())
let browser, page
const errors = []
const writes = []
const state = () => db.rpc('state')
const tagWrites = new Set(['createTag', 'updateTag', 'deleteTag', 'restoreTag', 'mergeTags'])
let delayed
function holdRpc(match) {
  delayed = { match, seen: Promise.withResolvers(), release: Promise.withResolvers(), calls: 0 }
  return delayed
}
try {
  await db.rpc('previews', { done: false })
  const initial = await state()
  const generation = initial.generation ?? initial.identity
  const name = 'Пробный тег — 研究'
  const { id } = await db.rpc('createTag', { generation, name, color: '#173b89' })
  const plain = await db.rpc('createTag', { generation, name: 'Без назначенного цвета' })
  const removed = await db.rpc('createTag', { generation, name: 'Удалённый тег', color: '#e1582c' })
  await db.rpc('deleteTag', { generation, id: removed.id, version: removed.version })
  const savedTag = async () => (await state()).tags.find((tag) => tag.id === id)

  browser = await launchBrowser()
  page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
    hasTouch: true,
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (new URL(request.url()).pathname !== '/api/rpc') return
    const data = request.postDataJSON()
    if (tagWrites.has(data?.op)) writes.push(data)
  })
  await page.route(/^https?:\/\//, (route) =>
    new URL(route.request().url()).origin === db.base ? route.continue() : route.abort('blockedbyclient')
  )
  await page.route(db.base + '/api/rpc', async (route) => {
    const data = route.request().postDataJSON()
    const gate = delayed
    if (gate?.match(data)) {
      gate.calls++
      gate.seen.resolve()
      await gate.release.promise
    }
    return route.continue()
  })
  await page.addInitScript(() => localStorage.setItem('polka.language', 'ru'))
  await page.goto(db.url)
  await page.locator('.add-btn').waitFor()
  await page.keyboard.press('ControlOrMeta+,')
  const settings = page.locator('.preferences')
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  await button('Библиотека', settings).click()
  const rows = settings.locator('.tag-rows')
  const row = rows.locator('[data-tag-id="' + id + '"]')
  const dot = button('Цвет тега · ' + name, row)
  const editor = page.locator('.tag-dialog')
  const color = editor.getByLabel('Цвет тега', { exact: true })
  const title = editor.getByLabel('Название', { exact: true })
  const save = button('Сохранить', editor)
  const focusColor = async () => {
    await editor.locator('input[type=color]:focus').waitFor()
    assert.equal(await title.inputValue(), name)
    assert.ok((await editor.locator('.tag-color-field').innerText()).includes('Цвет тега'))
  }
  const cancel = async (escape = false) => {
    if (escape) await page.keyboard.press('Escape')
    else await button('Отмена', editor).click()
    await editor.waitFor({ state: 'hidden' })
  }
  const menuColor = async () => {
    await button('Действия · ' + name, row).press('Enter')
    await page.getByRole('menuitem', { name: 'Цвет тега', exact: true }).press('Enter')
    await focusColor()
  }
  async function fits() {
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const invalid = await rows.locator('.tag-row').evaluateAll((rows) => {
      const minimum = matchMedia('(hover: none)').matches ? 44 : 40
      return rows.flatMap((row) => {
        const controls = [...row.querySelectorAll(':scope > button')].map((el) => ({
          label: el.getAttribute('aria-label') || el.textContent,
          rect: el.getBoundingClientRect(),
        }))
        return controls.flatMap(({ label, rect }, index) => {
          const overlap = controls.some(
            ({ rect: other }, otherIndex) =>
              otherIndex !== index &&
              Math.min(rect.right, other.right) - Math.max(rect.left, other.left) > 1 &&
              Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top) > 1
          )
          return rect.width < minimum - 1 ||
            rect.height < minimum - 1 ||
            rect.left < -1 ||
            rect.right > innerWidth + 1 ||
            row.scrollWidth > row.clientWidth + 1 ||
            overlap
            ? [label]
            : []
        })
      })
    })
    assert.deepEqual(invalid, [], 'Tag controls must fit without overlapping')
    if (await color.isVisible()) {
      const rect = await color.boundingBox()
      const minimum = await page.evaluate(() => (matchMedia('(hover: none)').matches ? 44 : 40))
      assert.ok(rect.width >= minimum && rect.height >= minimum, 'Native picker target is too small')
      assert.ok(
        await editor.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        'Color editor must not overflow'
      )
    }
  }

  // Pointer entry and cancelling either a draft color or a reset never write.
  const untouched = await state()
  await dot.click()
  await focusColor()
  assert.ok(await save.isDisabled())
  await color.fill('#012345')
  await cancel()
  await row.locator('.tag-color-button:focus').waitFor()
  await dot.click()
  await focusColor()
  await button('Без цвета', editor).click()
  assert.ok(await save.isEnabled())
  await cancel()
  assert.equal(writes.length, 0)
  assert.deepEqual((await state()).tags, untouched.tags)

  // Real button semantics cover Enter and Space in light/desktop and dark/mobile.
  for (const [width, theme] of [
    [1280, 'light'],
    [360, 'dark'],
  ]) {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ colorScheme: theme })
    await fits()
    for (const key of ['Enter', 'Space']) {
      await dot.focus()
      await dot.press(key)
      await focusColor()
      await fits()
      await cancel(true)
      await row.locator('.tag-color-button:focus').waitFor()
    }
  }
  assert.equal(writes.length, 0)
  assert.deepEqual((await state()).tags, untouched.tags)

  // Saving from the dot retains the exact name and submits the expected version.
  const before = await savedTag()
  await dot.click()
  await focusColor()
  await color.fill('#012345')
  const update = holdRpc((data) => data.op === 'updateTag')
  await editor.locator('form').evaluate((form) => {
    const cancel = [...form.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Отмена')
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    cancel.click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  await update.seen.promise
  assert.ok(await editor.isVisible(), 'Same-turn cancellation must not close a pending edit')
  for (const control of [save, button('Отмена', editor), color, title]) assert.ok(await control.isDisabled())
  await page.keyboard.press('Escape')
  assert.ok(await editor.isVisible(), 'Escape must not close an edit while its RPC is pending')
  update.release.resolve()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(update.calls, 1, 'Same-render submissions must issue exactly one update RPC')
  delayed = undefined
  assert.equal(writes.length, 1)
  assert.equal(writes[0].op, 'updateTag')
  assert.equal(writes[0].id, id)
  assert.equal(writes[0].name, name)
  assert.equal(writes[0].color, '#012345')
  assert.equal(writes[0].version, before.version)
  assert.equal(writes[0].generation, generation)
  const colored = await savedTag()
  assert.equal(colored.name, name)
  assert.equal(colored.color, '#012345')
  assert.ok(colored.version > before.version)

  // The explicit menu action has the same focus target and can persist a reset.
  await menuColor()
  assert.equal(await color.inputValue(), '#012345')
  assert.equal(await editor.locator('.tag-color-value').innerText(), '#012345')
  await button('Без цвета', editor).click()
  assert.ok(await button('Без цвета', editor).isDisabled())
  assert.ok((await editor.locator('.tag-color-field').innerText()).includes('Цвет тега'))
  await save.click()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(writes.length, 2)
  assert.equal(writes[1].name, name)
  assert.equal(writes[1].color, '')
  assert.equal(writes[1].version, colored.version)
  assert.equal((await savedTag()).color, '')
  assert.equal((await savedTag()).name, name)

  // An originally uncolored tag has the same direct entry, without assigning a default.
  const plainRow = rows.locator('[data-tag-id="' + plain.id + '"]')
  await button('Цвет тега · Без назначенного цвета', plainRow).click()
  await editor.locator('input[type=color]:focus').waitFor()
  assert.ok(await save.isDisabled())
  assert.ok(await button('Без цвета', editor).isDisabled())
  await cancel()
  assert.equal((await state()).tags.find((tag) => tag.id === plain.id).color, '')

  // A newer library version must invalidate, not overwrite, a color draft.
  await menuColor()
  await color.fill('#ca24e1')
  const current = await savedTag()
  await db.rpc('updateTag', { generation, id, version: current.version, name, color: '#c74291' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await editor.getByRole('alert').filter({ hasText: 'Данные изменились. Открой окно заново.' }).waitFor()
  assert.ok(await save.isDisabled())
  await editor
    .locator('form')
    .evaluate((form) => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  await cancel()
  assert.equal(writes.length, 2)
  assert.equal((await savedTag()).color, '#c74291')

  // If another client removes the row, closing the stale editor uses a surviving control.
  await menuColor()
  const beforeDelete = await savedTag()
  await db.rpc('deleteTag', { generation, id, version: beforeDelete.version })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await editor.getByRole('alert').filter({ hasText: 'Данные изменились. Открой окно заново.' }).waitFor()
  await row.waitFor({ state: 'hidden' })
  assert.ok(await save.isDisabled())
  await cancel()
  await button('Новый тег', settings).locator(':scope:focus').waitFor()
  assert.equal(writes.length, 2)
  const deleted = await savedTag()
  await db.rpc('restoreTag', { generation, id, version: deleted.version })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await row.waitFor()

  // Name editing and creation still start at the name; Trash has no color action.
  await row.locator('.tag-name-button').click()
  await editor.locator('input[data-slot=input]:focus').waitFor()
  assert.equal(await title.inputValue(), name)
  await cancel()
  await button('Новый тег', settings).click()
  await editor.locator('input[data-slot=input]:focus').waitFor()
  assert.equal(await title.inputValue(), '')
  await cancel()
  await button('Корзина · 1', settings).click()
  const removedRow = rows.locator('[data-tag-id="' + removed.id + '"]')
  await button('Восстановить', removedRow).waitFor()
  assert.equal(await removedRow.locator('.tag-color-button').count(), 0)
  assert.equal(await button('Цвет тега · Удалённый тег', removedRow).count(), 0)
  assert.equal(await button('Действия · Удалённый тег', removedRow).count(), 0)
  await removedRow.locator('.tag-name-button').click()
  await button('Восстановить', editor).waitFor()
  assert.equal(await editor.locator('input[type=color]').count(), 0)
  await cancel()
  assert.equal(writes.length, 2)

  // A duplicate merge choice in one turn must start only one dry-run RPC.
  await button('Корзина · 1', settings).click()
  await button('Действия · ' + name, row).click()
  await page.getByRole('menuitem', { name: 'Объединить теги', exact: true }).click()
  const choose = button('Выбрать тег', editor)
  await choose.click()
  const merge = holdRpc((data) => data.op === 'mergeTags' && data.dry_run)
  await page.getByRole('option', { name: 'Без назначенного цвета', exact: true }).evaluate((option) => {
    option.click()
    option.click()
    const form = document.querySelector('.tag-dialog form')
    ;[...form.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Отмена').click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  await merge.seen.promise
  assert.ok(await editor.isVisible())
  assert.equal(await choose.getAttribute('aria-disabled'), 'true')
  assert.ok(await button('Отмена', editor).isDisabled())
  assert.ok(await button('Объединить', editor).isDisabled())
  await page.keyboard.press('Escape')
  assert.ok(await editor.isVisible(), 'Escape must not close a pending merge preview')
  merge.release.resolve()
  await editor.getByRole('status').waitFor()
  await button('Объединить', editor).waitFor({ state: 'visible' })
  assert.equal(merge.calls, 1, 'Same-render choices must issue exactly one merge preview RPC')
  assert.equal(writes.at(-1).generation, generation)
  assert.equal(writes.at(-1).version, (await savedTag()).version)
  delayed = undefined
  await cancel()
  assert.equal(writes.filter((data) => !data.dry_run).length, 2)

  // Renaming a filtered row out of the results must restore a surviving control.
  await settings.getByRole('textbox', { name: 'Поиск тегов', exact: true }).fill(name)
  await dot.click()
  await focusColor()
  await title.fill('Переименованный вне фильтра')
  await save.click()
  await editor.waitFor({ state: 'hidden' })
  await row.waitFor({ state: 'hidden' })
  await button('Новый тег', settings).locator(':scope:focus').waitFor()
  assert.equal((await savedTag()).name, 'Переименованный вне фильтра')
  assert.equal(writes.filter((data) => !data.dry_run).length, 3)
  assert.deepEqual(errors, [])
  console.log(
    'Tag color: direct/menu entry, color-only save, reset, conflict, Trash, filtered focus fallback, duplicate submit/preview and busy cancellation passed'
  )
} finally {
  delayed?.release.resolve()
  await browser?.close()
  await db.stop()
}
