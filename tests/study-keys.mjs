import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'
import { twoPages, uploadFile } from './reader.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const { id: folder } = await db.rpc('folder', { name: 'Школа' })
  const titles = ['Вводная', 'Удалённая', 'Практика', 'Итоги']
  const { ids } = await db.rpc('add', {
    folder,
    items: titles
      .filter((title) => title !== 'Практика')
      .map((title) => ({ title, body: 'Текст · ' + title })),
  })
  const file = await uploadFile(db, 'Практика.pdf', twoPages(), folder)
  ids.splice(2, 0, file)
  await db.rpc('edit', { id: file, title: titles[2], body: 'Текст · Практика' })
  const { id: plan } = await db.rpc('plan', { name: 'Уроки' })
  await db.rpc('addSteps', { plan, ids })
  await db.rpc('addSteps', { plan: 1, ids: [ids[2]] })
  await db.rpc('trash', { ids: [ids[1]], trashed: true })
  const before = (await db.rpc('state')).steps

  const { call, send } = await connectToMcp(db, { access: 'read' })
  await inspectTools(send, 1)
  const overview = await call('library_overview')
  const found = await call('search_materials', { folder, kind: 'file', query: 'Практика' })
  assert.deepEqual(
    found.items.map((item) => item.id),
    [file]
  )
  const snapshot = () =>
    Promise.all([
      call('read_material', { id: file }),
      call('read_study_list', { id: plan }),
      call('read_study_list', { id: 1 }),
    ])
  const readings = await snapshot()
  assert.equal(readings[0].filename, 'Практика.pdf')
  const denied = await call(
    'set_study_progress',
    {
      generation: overview.library_id,
      id: plan,
      expected_version: readings[1].version,
      items: [file],
      done: true,
      dry_run: true,
    },
    true
  )
  assert.equal(denied.code, 'access_denied')
  const revision = (await db.rpc('state')).rev

  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1250, height: 840 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const key = (stroke) => page.keyboard.press(stroke)
  const active = async (i) => {
    await page.locator('.study-main h2').getByText(titles[i], { exact: true }).waitFor()
    assert.equal(
      await page.locator('.study-row.active [aria-current=step]').getAttribute('data-study-item'),
      String(ids[i])
    )
  }
  const main = page.locator('.study-main')
  const sidebar = page.locator('.desktop-drawer')
  const next = button('Следующий шаг', main)
  const prev = button('Предыдущий шаг', main)
  await page.goto(db.url)
  await button('Уроки', sidebar).click()
  await active(0)
  assert.equal(await page.locator('.study-row').count(), 3)
  assert.ok(await prev.isDisabled())
  assert.deepEqual(await main.locator('kbd:visible').allTextContents(), ['K', 'J', 'G', 'I'])
  await key('k')
  await active(0)
  await page.evaluate(() =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'о', code: 'KeyJ', bubbles: true, cancelable: true })
    )
  )
  await active(2)
  await key('j')
  await active(3)
  assert.ok(await next.isDisabled())
  await key('j')
  await active(3)
  await key('k')
  await active(2)
  await prev.click()
  await active(0)
  await next.click()
  await active(2)

  // Typing, composition, held keys, menus and dialogs must not act on the study plan.
  await button('Найти папку или список', sidebar).click()
  const search = sidebar.getByLabel('Поиск по папкам и спискам')
  await search.pressSequentially('jkgi')
  assert.equal(await search.inputValue(), 'jkgi')
  await key('Escape')
  await search.waitFor({ state: 'hidden' })
  await active(2)
  await page.evaluate(() => {
    for (const code of ['KeyJ', 'KeyG', 'KeyI']) {
      for (const option of [{ isComposing: true }, { keyCode: 229 }, { prevented: true }]) {
        const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...option })
        if (option.prevented) event.preventDefault()
        document.dispatchEvent(event)
      }
    }
  })
  await active(2)
  await button('Изменить шаг · Практика').click()
  const menu = page.getByRole('menu')
  await menu.waitFor()
  await key('j')
  await key('g')
  await key('Escape')
  await menu.waitFor({ state: 'detached' })
  await active(2)
  await key('i')
  const dialog = page.getByRole('dialog', { name: titles[2], exact: true })
  await dialog.waitFor()
  await key('j')
  await key('g')
  await button('Открыть PDF').press('Enter')
  await dialog.locator('.pdf-page[aria-busy=false]').waitFor()
  await page.evaluate(() =>
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })
    )
  )
  await dialog.getByText('1 / 2', { exact: true }).waitFor()
  await key('ArrowRight')
  await dialog.getByText('2 / 2', { exact: true }).waitFor()
  await key('g')
  await key('j')
  await key('Escape')
  await button('Открыть PDF').press('Enter')
  await dialog.getByText('2 / 2', { exact: true }).waitFor()
  await key('Escape')
  await button('Открыть PDF').waitFor()
  await key('Escape')
  await dialog.waitFor({ state: 'detached' })
  await active(2)
  assert.deepEqual((await db.rpc('state')).steps, before)
  assert.deepEqual(await snapshot(), readings)
  assert.equal((await db.rpc('state')).rev, revision)

  const activeButton = page.locator('.study-row.active [data-study-item]')
  await activeButton.focus()
  await key('ArrowUp')
  await active(0)
  assert.ok(await activeButton.evaluate((el) => el === document.activeElement))
  await key('ArrowDown')
  await active(2)
  assert.ok(await activeButton.evaluate((el) => el === document.activeElement))
  await page.keyboard.down('g')
  await active(3)
  await page.locator('.study-row.active [data-study-item]:focus').waitFor()
  await page.keyboard.down('g')
  await page.keyboard.up('g')
  await key('k')
  await button('Вернуть к изучению', main).waitFor()
  const steps = async () => (await db.rpc('state')).steps
  assert.deepEqual(
    await steps(),
    before.map((st) => (st.plan === plan && st.item === ids[2] ? { ...st, done: 1 } : st))
  )
  await key('g')
  await button('Изучено', main).waitFor()
  await active(2)
  assert.deepEqual(await steps(), before)

  // Preferences apply in an already-open plan. The disabled action remains available by button.
  await page.evaluate(() => {
    const key = 'polka.shortcuts'
    localStorage.setItem(key, JSON.stringify({ nextItem: 'Shift+KeyJ', markDone: '' }))
    window.dispatchEvent(new StorageEvent('storage', { key }))
  })
  await next.locator('kbd').getByText('Shift + J').waitFor()
  assert.equal(await button('Изучено', main).locator('kbd').count(), 0)
  await key('j')
  await key('g')
  await active(2)
  await key('Shift+j')
  await active(3)
  await page.setViewportSize({ width: 390, height: 780 })
  await prev.click()
  await active(2)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  assert.deepEqual(await steps(), before)
  assert.deepEqual(errors, [])
  console.log('STUDY KEYS PASS · navigation, progress, card, menu, input, IME, remapping and mobile')
} finally {
  await browser?.close()
  await closeMcpClients()
  await db.stop()
}
