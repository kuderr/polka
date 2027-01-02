import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  reducedMotion: 'reduce',
  hasTouch: true,
  viewport: { width: 360, height: 740 },
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.addInitScript(() => {
  window.writes = []
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text) => window.writes.push(text) },
  })
})
const copies = 'Копирование и экспорт'
const extra = 'Ещё действия'
const source = 'Скопировать ссылку на источник'
const compact = 'Скопировать как Markdown'
const full = 'Сохранить как Markdown…'
const agent = 'Скопировать ID для агента'
const share = 'Поделиться…'
const references = 'Где используется'
const today = 'На сегодня'
const trash = 'В корзину'
const hidden = { state: 'hidden' }
const root = (id) => page.locator(`[data-itemid="${id}"]`)
const card = (id) => root(id).locator('.material-body')
const trigger = (id) => root(id).locator('.item-actions [aria-haspopup=menu]')
const button = (name, parent = page) => parent.getByRole('button', { name, exact: true })
const item = (name) => page.getByRole('menuitem', { name: tr(name), exact: true })
const menu = page.getByRole('menu')
// The parent and its submenu can both outlive a removed card for a frame.
// As long as any menu is visible there is a first visible match.
const menusClosed = () => page.locator('[role=menu]:visible').first().waitFor(hidden)
const key = (stroke) => page.keyboard.press(stroke)
const focused = (locator) => locator.and(page.locator(':focus')).waitFor()
const tick = () =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
const select = (id) => card(id).click({ modifiers: ['ControlOrMeta'] })
const selected = () =>
  page.locator('.material.selected').evaluateAll((rows) => rows.map((r) => +r.dataset.itemid))

async function fits() {
  await tick()
  const box = await menu.evaluate((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return {
      onscreen: left >= -1 && top >= -1 && right <= innerWidth + 1 && bottom <= innerHeight + 1,
      overflow: Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight),
    }
  })
  assert.ok(box.onscreen && box.overflow <= 1, JSON.stringify(box))
}

async function pressAndFocus(stroke, name) {
  await key(stroke)
  await focused(item(name))
  await tick()
  const visible = await item(name).evaluate((row) => {
    const rect = row.getBoundingClientRect()
    const menu = row.closest('[role=menu]').getBoundingClientRect()
    return (
      rect.top >= Math.max(0, menu.top) - 1 &&
      rect.bottom <= Math.min(innerHeight, menu.bottom) + 1 &&
      rect.left >= -1 &&
      rect.right <= innerWidth + 1 &&
      row.scrollWidth <= row.clientWidth + 1
    )
  })
  assert.ok(visible, name)
}

// A narrow viewport can put the popup directly under the opening press.
// Simulate the platforms that send contextmenu before pointerup, independent
// of the operating system running Playwright.
async function releaseAtOrigin(id) {
  await page.setViewportSize({ width: 320, height: 248 })
  await card(id).waitFor()
  await tick()
  const at = { button: 2, clientX: 218, clientY: 117 }
  const open = async () => {
    await card(id).evaluate((target, point) => {
      target.dispatchEvent(new MouseEvent('contextmenu', { ...point, bubbles: true, cancelable: true }))
    }, at)
    await menu.waitFor()
    await tick()
  }
  const details = item('Открыть карточку')
  await open()
  const owner = await page.evaluateHandle(
    ({ clientX, clientY }) => document.elementFromPoint(clientX, clientY)?.closest('[role=menuitem]'),
    at
  )
  assert.ok(owner.asElement(), 'An action must be under the pointer')
  await owner.asElement().dispatchEvent('pointerup', { ...at, pointerType: 'mouse' })
  await tick()
  assert.ok(await menu.isVisible(), 'Releasing the opening press must leave the commands visible')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await details.click()
  await page.locator('.card-dialog[data-state=open]').waitFor()
  await key('Escape')
  await page.locator('.card-dialog').waitFor(hidden)

  // Deliberately dragging to a command and releasing still activates it.
  await open()
  const rect = await details.boundingBox()
  await details.dispatchEvent('pointerup', {
    ...at,
    pointerType: 'mouse',
    clientX: rect.x + 12,
    clientY: rect.y + rect.height / 2,
  })
  await page.locator('.card-dialog[data-state=open]').waitFor()
  await key('Escape')
  await page.locator('.card-dialog').waitFor(hidden)
}

async function inspect(id, { link = false, pair = false, search = false } = {}) {
  const tap = page.viewportSize().width === 360
  const activate = (row) => (tap ? row.tap() : row.click())
  await activate(trigger(id))
  await menu.waitFor()
  await fits()
  for (const command of [today, 'Теги', 'Переместить', trash]) await item(command).waitFor()
  if (!search) await item('На доску').waitFor()
  if (pair) {
    for (const command of [share, compact, 'Снять выделение', 'В другой список', 'В начало'])
      await item(command).waitFor()
    for (const command of [copies, extra, 'Открыть карточку', references])
      assert.equal(await item(command).count(), 0)
  } else {
    await item('Открыть карточку').waitFor()
    for (const command of [share, references]) assert.equal(await item(command).count(), 0)
    assert.equal(await hint('Открыть карточку'), 'Enter')
    assert.equal(await item('Открыть источник').count(), Number(link))
    await activate(item(copies))
    await item(full).waitFor()
    for (const command of [compact, agent, share]) await item(command).waitFor()
    assert.equal(await item(source).count(), Number(link))
    if (tap) {
      await fits()
      await item('Назад · ' + copies).tap()
    } else {
      await item(full).press('ArrowLeft')
    }
    await focused(item(copies))
    await activate(item(extra))
    await item(references).waitFor()
    await item('В другой список').waitFor()
    assert.equal(await hint('Выбрать'), tr('Пробел'))
    assert.equal(await item('В начало').count(), Number(!search))
    await key('Escape')
    await focused(item(extra))
    if (!tap && link && !search) {
      // A pending hover must not reopen a group dismissed right after a click.
      await page.waitForTimeout(150)
      assert.equal(await menu.count(), 1)
      await focused(item(extra))
    }
  }
  await key('Escape')
  await menusClosed()
  await focused(trigger(id))
}

const hint = (name) => item(name).locator('[data-slot$="-shortcut"]').textContent()

async function keys(id) {
  await card(id).scrollIntoViewIfNeeded()
  await card(id).focus()
  await tick()
  await key('Shift+F10')
  await item(copies).waitFor()
  assert.equal(await hint('Открыть карточку'), 'Enter')
  await pressAndFocus('End', trash)
  await pressAndFocus('ArrowUp', extra)
  await pressAndFocus('ArrowRight', references)
  await pressAndFocus('ArrowDown', 'В другой список')
  await pressAndFocus('End', 'Выбрать')
  assert.equal(await hint('Выбрать'), tr('Пробел'))
  await pressAndFocus('ArrowLeft', extra)
  await pressAndFocus('ArrowUp', copies)
  await pressAndFocus('ArrowRight', source)
  await pressAndFocus('End', share)
  await pressAndFocus('ArrowUp', full)
  await pressAndFocus('ArrowLeft', copies)
  await pressAndFocus('Enter', source)
  await pressAndFocus('Escape', copies)
  await key('Escape')
  await focused(card(id))
}

async function checkAlternatives(id) {
  // The focused card always supports Enter and Space. Surface explicitly
  // remapped keys instead when a user has chosen another shortcut.
  for (const [openItem, shelfSelect, openKey, selectKey, openPress, selectPress] of [
    ['Shift+KeyP', 'Shift+KeyO', 'Shift + P', 'Shift + O', 'Shift+p', 'Shift+o'],
    ['', '', 'Enter', 'Пробел', 'Enter', 'Space'],
    ['KeyI', 'KeyX', 'Enter', 'Пробел', 'i', 'x'],
  ]) {
    await page.evaluate(
      (map) => {
        localStorage.setItem('polka.shortcuts', JSON.stringify(map))
        window.dispatchEvent(new StorageEvent('storage', { key: 'polka.shortcuts' }))
      },
      { openItem, shelfSelect }
    )
    await card(id).press('Shift+F10')
    assert.equal(await hint('Открыть карточку'), openKey)
    await item(extra).press('ArrowRight')
    assert.equal(await hint('Выбрать'), selectKey)
    await pressAndFocus('Escape', extra)
    await key('Escape')
    await focused(card(id))
    await key(openPress)
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    await key('Escape')
    await dialog.waitFor(hidden)
    await focused(card(id))
    await key(selectPress)
    await root(id).and(page.locator('.selected')).waitFor()
    await card(id).press('Space')
    await page.locator('.shelf-selection').waitFor(hidden)
  }
}

async function cancelAction(id, group, command, context = false) {
  const origin = context ? card(id) : trigger(id)
  await origin.press(context ? 'Shift+F10' : 'Enter')
  await item(group).press('ArrowRight')
  await item(command).press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  if (command === share) await dialog.locator('.pack-header').waitFor()
  if (command === references) await dialog.getByText('Папка', { exact: true }).waitFor()
  await key('Escape')
  await dialog.waitFor(hidden)
  await focused(origin)
}

async function compareClients(note, link, second) {
  await db.rpc('agentAccess', { id: 3 })
  async function connect(access, level) {
    const client = await connectToMcp(db, { access })
    await inspectTools(client.send, level)
    return client.call
  }
  const read = await connect('read', 1)
  const add = await connect('read_add', 2)
  const edit = await connect('read_write', 3)
  const { library_id: generation } = await read('library_overview')
  const match = await read('search_materials', { query: 'Туман' })
  assert.deepEqual(
    match.items.map((row) => row.id),
    [link]
  )
  const material = (id) => read('read_material', { id, library_id: generation })
  const original = await material(link)
  const guard = ({ id, version }) => ({ id, expected_version: version })
  const tag = await db.rpc('createTag', { generation, name: 'Проверить' })
  const folder = await db.rpc('folder', { name: 'Практика' })
  await card(link).press('Shift+F10')
  await item(copies).press('ArrowRight')
  await item(agent).press('Enter')
  await page.waitForFunction(() => window.writes.length === 1)
  assert.equal(
    await page.evaluate(() => window.writes[0]),
    `Polka · library_id=${generation} · material_id=${link}`
  )

  // The selection was made in reverse shelf order. Both clients see the shelf order.
  await select(note)
  await select(link)
  await card(note).press('Shift+F10')
  await item(today).click()
  await page.locator('.shelf-selection').waitFor(hidden)
  const plan = await read('read_study_list', { id: 1 })
  assert.deepEqual(
    plan.steps.map((s) => s.id),
    [link, note]
  )
  const append = { generation, plan: 1, items: [note, second], expected_version: plan.version }
  assert.equal((await read('append_to_list', append, true)).code, 'access_denied')
  assert.equal((await add('append_to_list', append)).count, 1)
  const batch = { generation, items: [guard(original), guard(await material(note))] }
  const tags = { ...batch, tag_ids: [tag.id], mode: 'add' }
  assert.equal((await add('set_material_tags', tags, true)).code, 'access_denied')
  const tagged = await edit('set_material_tags', tags)
  const move = { ...batch, folder: folder.id }
  assert.equal((await edit('move_materials', move, true)).code, 'conflict')
  const moved = await edit('move_materials', { ...move, items: tagged.items.map(guard) })
  assert.deepEqual(moved.ids, [link, note])
  assert.equal((await edit('set_material_tags', { ...tags, items: moved.items.map(guard) })).changed, false)
  for (const id of [link, note]) {
    await root(id).locator('.list-folder').getByText('Практика').waitFor()
    await root(id).locator('.tag-summary').getByText('Проверить').waitFor()
  }
  const dialog = page.getByRole('dialog')
  await card(link).press('Shift+F10')
  await item('Теги').click()
  await button('Снять', dialog).click()
  await dialog.getByRole('option', { name: 'Проверить', exact: true }).click()
  await button('Применить', dialog).click()
  await dialog.waitFor(hidden)
  await card(link).press('Shift+F10')
  await item('Переместить').click()
  await button('Входящие', dialog).click()
  await dialog.waitFor(hidden)
  const changed = await material(link)
  assert.equal(changed.folder, 0)
  assert.deepEqual(changed.tag_ids, [])
  assert.equal(changed.url, original.url)
  assert.equal((await material(note)).folder, folder.id)
  await button(today, page.locator('.app-header')).click()
  await page.locator('.study-row').nth(2).waitFor()
  assert.deepEqual(
    await page.locator('[data-study-item]').evaluateAll((rows) => rows.map((r) => +r.dataset.studyItem)),
    [link, note, second]
  )
}

try {
  await db.rpc('previews', { done: false })
  const {
    ids: [note, link, second],
  } = await db.rpc('add', {
    items: [
      { title: 'Памятка', body: 'Выбрать свет' },
      { title: 'Туман', url: 'https://example.test/fog' },
      { title: 'Список', body: 'Проверить небо' },
    ],
  })
  const before = (await db.rpc('state')).rev
  await page.goto(db.url)
  await releaseAtOrigin(second)
  assert.equal((await db.rpc('state')).rev, before)
  for (const width of [360, 1280]) {
    await page.emulateMedia({ colorScheme: width === 360 ? 'dark' : 'light' })
    await page.setViewportSize({ width, height: width === 360 ? 740 : 835 })
    await inspect(link, { link: true })
    await inspect(note)
    await select(note)
    await select(link)
    await inspect(link, { pair: true })
    assert.deepEqual(await selected(), [link, note])
    await button('Снять выделение').click()
    await key('ControlOrMeta+k')
    const query = page.locator('.quick-search input')
    await query.fill('Туман')
    await card(note).waitFor(hidden)
    await inspect(link, { link: true, search: true })
    assert.equal(await query.inputValue(), 'Туман')
    await button('Закрыть поиск').click()
    await card(note).waitFor()
    await keys(link)
    await cancelAction(link, extra, 'В другой список')
    for (const context of [false, true]) {
      await cancelAction(link, extra, references, context)
      await cancelAction(link, copies, share, context)
    }
  }
  await checkAlternatives(link)
  await trigger(link).press('Enter')
  await item(copies).press('ArrowRight')
  await item(full).waitFor()
  await page.setViewportSize({ width: 360, height: 740 })
  await focused(item(copies))
  await pressAndFocus('ArrowRight', source)
  await fits()
  await pressAndFocus('Escape', copies)
  await key('Escape')
  await menusClosed()
  await page.setViewportSize({ width: 1280, height: 835 })
  await key('Shift+l')
  await page.locator('.list-head').waitFor()
  await page.setViewportSize({ width: 320, height: 248 })
  // Finish in the initial language for the remaining shelf checks.
  for (const locale of [...Object.keys(languages).filter((code) => code !== 'ru'), 'ru']) {
    await chooseLanguage(locale, false)
    await page.evaluate((code) => {
      localStorage.setItem('polka.language', code)
      window.dispatchEvent(new StorageEvent('storage', { key: 'polka.language' }))
    }, locale)
    await page.locator(`html[lang="${locale}"]`).waitFor()
    await keys(link)
  }
  assert.equal((await db.rpc('state')).rev, before)
  assert.deepEqual(await page.evaluate(() => window.writes), [])

  // Both entry points must close if their target or part of the selection disappears.
  await page.setViewportSize({ width: 1280, height: 835 })
  await tick()
  async function remove(id, trashed) {
    await db.rpc('trash', { ids: [id], trashed })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await card(id).waitFor({ state: trashed ? 'hidden' : 'visible' })
  }
  for (const entry of ['context', 'button']) {
    const open = () => (entry === 'context' ? card(link).press('Shift+F10') : trigger(link).press('Enter'))
    const popup = page.locator(`[data-slot="${entry === 'context' ? 'context' : 'dropdown'}-menu-content"]`)
    for (const redirect of [null, second]) {
      await open()
      await item(copies).press('ArrowRight')
      await item(full).waitFor()
      await focused(item(source))
      // Check the actual focus handoff at unmount, before a later frame can
      // mask a loss. A newer focus target must also survive that handoff.
      await popup.evaluate((el, redirect) => {
        window.cardAtClose = null
        el.addEventListener(
          'focusScope.autoFocusOnUnmount',
          () => {
            if (redirect) document.querySelector(`[data-itemid="${redirect}"] .material-body`).focus()
            queueMicrotask(() => {
              window.cardAtClose = Number(
                document.activeElement?.closest('[data-itemid]')?.dataset.itemid || 0
              )
            })
          },
          { once: true }
        )
      }, redirect)
      await Promise.all([menusClosed(), remove(link, true)])
      await page.waitForFunction(() => window.cardAtClose !== null)
      assert.equal(await page.evaluate(() => window.cardAtClose), redirect ?? note, entry)
      await focused(card(redirect ?? note))
      await remove(link, false)
    }
    await select(link)
    await select(note)
    await open()
    await item(compact).waitFor()
    await Promise.all([menusClosed(), remove(note, true)])
    await focused(entry === 'context' ? card(link) : trigger(link))
    assert.deepEqual(await selected(), [link])
    await button('Снять выделение').click()
    await remove(note, false)
  }
  assert.deepEqual(await page.evaluate(() => window.writes), [])

  // Secondary shelf actions still act on the original card.
  await trigger(link).press('Enter')
  await item(extra).press('ArrowRight')
  await item('Выбрать').press('Enter')
  await root(link).and(page.locator('.selected')).waitFor()
  await card(link).press('Shift+F10')
  await item(extra).press('ArrowRight')
  await item('Снять выделение').press('Enter')
  await page.locator('.shelf-selection').waitFor(hidden)
  await trigger(link).click()
  await item(extra).click()
  await item('В начало').click()
  await root(link).and(page.locator('.material').first()).waitFor()
  await compareClients(note, link, second)
  assert.deepEqual(errors, [])
  console.log('CARD MENU PASS · link, note, selection, search, keyboard, touch, disappearing targets and MCP')
} finally {
  await closeMcpClients()
  await browser.close()
  await db.stop()
}
