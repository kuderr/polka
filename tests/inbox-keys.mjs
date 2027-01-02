import assert from 'node:assert/strict'
import { launchBrowser, pressTab } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const folder = (await db.rpc('folder', { name: 'Практика' })).id
  await db.rpc('add', {
    items: Array.from({ length: 400 }, (_, i) => ({ title: 'Урок ' + (i + 1), body: 'Текст ' + (i + 1) })),
  })
  await db.rpc('add', { folder, items: [{ body: 'В папке' }] })
  await db.rpc('addSteps', { plan: 1, ids: [397] })
  await db.rpc('done', { plan: 1, id: 397, done: true })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 800 },
    colorScheme: 'light',
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const press = (key) => page.keyboard.press(key)
  const card = (id) => page.locator('[data-itemid="' + id + '"] .material-body')
  const dialog = page.getByRole('dialog')
  const button = (label, scope = page) => scope.getByRole('button', { name: label, exact: true })
  const selected = () =>
    page.locator('.material.selected').evaluateAll((rows) => rows.map((row) => Number(row.dataset.itemid)))
  const plan = async () =>
    (await db.rpc('state')).steps.filter((step) => step.plan === 1).map((step) => [step.item, step.done])
  async function focused(id) {
    await page.waitForFunction((id) => {
      const current = document.activeElement
      if (!current?.matches('[data-itemid="' + id + '"] .material-body')) return false
      const { top, bottom } = current.getBoundingClientRect()
      const head = document.querySelector('.app-header').getBoundingClientRect().bottom
      const foot = document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight
      return top >= head - 1 && bottom <= foot + 1
    }, id)
  }
  async function close() {
    await press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  async function moveToFolder() {
    await press('m')
    await dialog.locator('.nav-row:focus').waitFor()
    await pressTab(page)
    assert.ok(await button('Практика', dialog).evaluate((row) => row === document.activeElement))
    await press('Enter')
    await dialog.waitFor({ state: 'hidden' })
  }
  await page.goto(db.url)
  await card(401).waitFor()
  await press('j')
  await focused(401)
  await moveToFolder()
  await focused(401)
  await press('Shift+u')
  await card(401).waitFor({ state: 'detached' })
  await card(400).waitFor()
  await press('j')
  await focused(400)
  await press('j')
  await focused(399)
  await press('k')
  await focused(400)
  await press('x')
  await press('Shift+ArrowRight')
  await focused(399)
  assert.deepEqual(await selected(), [400, 399])
  // Browsing can leave the selected range. Escape returns to the last
  // viewed card, while shelf commands must not act through the dialog.
  for (const [from, key, to] of [
    [399, null, 399],
    [399, 'j', 398],
    [398, 'k', 399],
  ]) {
    await press('Enter')
    await dialog.getByText('Текст ' + from, { exact: true }).waitFor()
    if (key) {
      await press(key)
      await dialog.getByText('Текст ' + to, { exact: true }).waitFor()
    }
    await press('Shift+t')
    await close()
    await focused(to)
    assert.deepEqual(await selected(), [400, 399])
    assert.deepEqual(await plan(), [[397, 1]])
  }
  await press('m')
  await button('Практика', dialog).waitFor()
  await close()
  await focused(399)
  await moveToFolder()
  await focused(398)
  assert.deepEqual(await selected(), [])
  const moved = (await db.rpc('state')).items.filter((i) => i.folder === folder).map((i) => i.id)
  assert.deepEqual(moved, [401, 400, 399])
  await press('Shift+t')
  await focused(397)
  await press('x')
  await press('j')
  await focused(396)
  await press('Space')
  assert.deepEqual(await selected(), [397, 396])
  await press('Shift+t')
  await focused(395)
  assert.deepEqual(await plan(), [
    [397, 1],
    [398, 0],
    [396, 0],
  ])
  assert.deepEqual(await selected(), [])

  for (const [key, mode] of [
    ['Shift+l', 'list'],
    ['Shift+i', 'gallery'],
    ['Shift+g', 'grid'],
  ]) {
    await press('x')
    await press('Shift+ArrowRight')
    await focused(394)
    await press(key)
    await page.locator('.mat-' + mode + '[data-windowed]').waitFor()
    await focused(394)
    assert.deepEqual(await selected(), [395, 394])
    await press('Shift+ArrowLeft')
    await focused(395)
    assert.deepEqual(await selected(), [395])
    await press('Escape')
    if (mode === 'list') {
      // The focused row may still be mounted above the viewport. The next
      // command must pick up where the user scrolled, without writing to it.
      await card(384).evaluate((row) => {
        const head = document.querySelector('.app-header').getBoundingClientRect().bottom
        window.scrollBy(0, row.getBoundingClientRect().top - head - 4)
      })
      assert.equal(await card(395).evaluate((row) => row === document.activeElement), true)
      await press('m')
      await press('Shift+t')
      assert.equal(await dialog.count(), 0)
      await press('j')
      await focused(384)
    }
    await press('End')
    await focused(1)
    await press('k')
    await focused(2)
    await press('j')
    await focused(1)
    await press('Home')
    await focused(398)
    for (let i = 0; i < 3; i++) await press('j')
    await focused(395)
    assert.ok((await page.locator('.material').count()) < 160)
  }
  await press('i')
  await dialog.getByText('Текст 395', { exact: true }).waitFor()
  await close()
  await focused(395)
  for (const init of [
    { code: 'KeyJ', key: 'j', isComposing: true },
    { code: 'KeyX', key: 'x', repeat: true },
    { code: 'KeyM', key: 'm', repeat: true },
    { code: 'KeyT', key: 'T', shiftKey: true, repeat: true },
    { code: 'Space', key: ' ', isComposing: true },
    { code: 'ArrowRight', key: 'ArrowRight', isComposing: true },
  ])
    await card(395).dispatchEvent('keydown', init)
  await focused(395)
  assert.deepEqual(await selected(), [])
  assert.equal(await dialog.count(), 0)
  await press('ControlOrMeta+k')
  const search = page.locator('.quick-search input')
  await search.pressSequentially('jkimx')
  await press('Shift+t')
  await press('Shift+u')
  assert.equal((await search.inputValue()).toLowerCase(), 'jkimxtu')
  await search.fill('Урок 395')
  await search.press('ArrowDown')
  await focused(395)
  await press('Escape')
  await search.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 360, height: 780 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await press('Shift+l')
  await page.locator('.mat-list').waitFor()
  await card(398).focus()
  await press('End')
  await focused(1)
  await press('x')
  await focused(1)
  await press('Escape')
  await press('k')
  await focused(2)
  await press('x')
  await press('Shift+b')
  await page.locator('.work-area').waitFor()
  for (const key of ['j', 'k', 'i', 'x', 'm', 'Shift+t']) await press(key)
  await page.locator('.work-area').waitFor()
  assert.equal(await dialog.count(), 0)
  await press('Shift+u')
  await card(398).waitFor()
  await page.locator('.shelf-selection').waitFor({ state: 'hidden' })
  assert.deepEqual(await plan(), [
    [397, 1],
    [398, 0],
    [396, 0],
  ])
  assert.equal((await db.rpc('state')).items.filter((i) => i.trashed).length, 0)
  assert.deepEqual(errors, [])
  console.log(
    'INBOX KEYS PASS · focus, selection, move and cancel, Today, virtual views, narrow screen, IME, search and board'
  )
} finally {
  await browser?.close()
  await db.stop()
}
