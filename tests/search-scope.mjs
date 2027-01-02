import assert from 'node:assert/strict'
import { launchBrowser, pressTab } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 1 })
  const { call, send } = await connectToMcp(db, { access: 'read' })
  const tools = await inspectTools(send, 1)
  assert.ok(tools.find((t) => t.name === 'search_materials').inputSchema.properties.include_subfolders)
  const { library_id: generation } = await call('library_overview')
  const folder = async (name, folder) => (await db.rpc('folder', { name, folder, generation })).id
  const tag = async (name) => (await db.rpc('createTag', { name, generation })).id
  const project = await folder('Освещение')
  const child = await folder('Озеро', project)
  const longName = 'Наблюдения за цветом и светом в северных широтах'
  const other = await folder(longName)
  const light = await tag('Свет'),
    forest = await tag('Подлесок')
  const add = async (folder, title, body, tag_ids = [light]) =>
    (await db.rpc('add', { folder, items: [{ title, body, tag_ids }], generation })).ids[0]
  const first = await add(project, 'Вечер', 'Небо. '.repeat(400) + 'Сумерки. Полутень.')
  const second = await add(other, 'Café', 'Сумерки', [light, forest])
  const inbox = await add(0, 'Утро', 'Тишина')
  const removed = await add(project, 'Черновик', 'Сумерки')
  await db.rpc('trash', { ids: [removed], trashed: true, generation })

  // Walk each MCP result one row at a time, then compare the same library in the browser.
  async function ids(args) {
    const found = []
    let offset = 0
    do {
      const page = await call('search_materials', { ...args, library_id: generation, offset, limit: 1 })
      found.push(...page.items.map((m) => m.id))
      offset = page.next_offset
      if (offset != null) assert.equal(offset, found.length)
    } while (offset != null)
    return found
  }
  const both = { query: 'Сумерки', tag_ids: [light] }
  const all = await ids(both)
  assert.deepEqual(all, [second, first])
  assert.deepEqual(await ids({ ...both, folder: project }), [first])
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const key = (value) => page.keyboard.press(value)
  const input = page.locator('.quick-search input')
  const trigger = page.getByRole('button', { name: 'Область поиска', exact: true })
  const option = (name) => page.getByRole('option', { name, exact: true })
  const choose = (name) => page.getByRole('menuitemradio', { name, exact: true })
  const go = (name) => page.locator('.drawer').getByRole('button', { name, exact: true }).click()
  const focused = () => page.locator('.quick-search input:focus').waitFor()
  async function find(value) {
    await key('ControlOrMeta+k')
    await input.fill(value)
  }
  async function scope(name) {
    const value = await input.inputValue()
    await trigger.click()
    await choose(name).click()
    await focused()
    assert.equal(await input.inputValue(), value)
  }
  async function results(expected, label) {
    await page.waitForFunction((ids) => {
      const cards = [...document.querySelectorAll('.material[data-itemid]')]
      return (
        document.querySelector('.quick-search[aria-busy="false"]') &&
        cards.length === ids.length &&
        cards.every((el, i) => +el.dataset.itemid === ids[i])
      )
    }, expected)
    assert.equal(await page.locator('.search-count [aria-hidden]').textContent(), String(expected.length))
    if (label) assert.equal(await input.getAttribute('aria-label'), label)
  }

  await page.goto(db.url)
  await go('Освещение')
  const full = 'Поиск по всей библиотеке'
  const direct = 'Поиск в папке «Освещение»'
  const recursive = direct + ' и подпапках'
  // An existing shelf tag is a query in its own right. Switching to the
  // whole library should work before typing any text, including in Inbox.
  const filter = page.getByRole('button', { name: 'Фильтр по тегам', exact: true })
  const filterPanel = page.locator('[data-slot=popover-content]')
  const finishFilter = () => filterPanel.getByRole('button', { name: 'Готово' }).click()
  await filter.click()
  await option('Свет').click()
  await finishFilter()
  await find('')
  await scope('Вся библиотека')
  await results([inbox, ...all], full)
  await scope('Только эта папка')
  await results([first], direct)
  await key('Escape')
  await filter.click()
  await filterPanel.getByRole('button', { name: 'Сбросить' }).click()
  await finishFilter()
  await find('Сумерки')
  await results(all, full)
  // An implicit tag filter changes scope as well as the tag predicate.
  // Both cards match the tag, but only one belongs to this project.
  const selected = () =>
    page.locator('.material.selected').evaluateAll((rows) => rows.map((el) => +el.dataset.itemid))
  const toggle = (id) => page.locator(`[data-itemid="${id}"] .material-body`).press('Space')
  const tags = async (enable) => {
    await filter.click()
    if (enable) await option('Свет').click()
    else await filterPanel.getByRole('button', { name: 'Сбросить' }).click()
    await finishFilter()
    await results(enable ? [first] : all, enable ? recursive : full)
  }
  for (const id of all) await toggle(id)
  assert.deepEqual(await selected(), all)
  await tags(true)
  assert.deepEqual(await selected(), [first])
  await tags(false)
  assert.deepEqual(await selected(), all)
  await tags(true)
  await toggle(first)
  await tags(false)
  assert.deepEqual(await selected(), [])
  await input.fill('#Свет Сумерки')
  await results([first], recursive)
  await scope('Вся библиотека')
  await results(all, full)
  await input.fill('#')
  await option('Подлесок').waitFor()
  await scope('Только эта папка')
  await option('Свет').waitFor()
  assert.equal(await option('Свет').getAttribute('aria-description'), '1')
  assert.equal(await option('Подлесок').count(), 0)
  await key('ArrowDown')
  await key('Enter')
  assert.equal(await input.inputValue(), '#Свет ')
  await results([first], direct)
  await input.fill('#НетТакогоТега')
  await results([], direct)
  await key('Escape')
  const mode = page.getByRole('button', { name: 'Вид папки', exact: true })
  await mode.click()
  await choose('Папки и материалы').click()
  await db.rpc('move', { ids: [second], folder: child, generation })
  await page.locator('.folder-count').getByText('1', { exact: true }).first().waitFor()
  await find('#Свет Сумерки')
  await results(await ids({ ...both, folder: project, include_subfolders: false }), direct)
  await pressTab(page)
  await page.locator('.search-scope:focus').waitFor()
  await key('Enter')
  await page.locator('[role=menuitemradio]:focus').waitFor()
  await key('End')
  await choose('С подпапками').and(page.locator(':focus')).waitFor()
  await key('Enter')
  await focused()
  await results(await ids({ ...both, folder: project }), recursive)
  for (const [query, expected] of [
    ['Освещение', all],
    ['Café', [second]],
    ['Café'.normalize('NFD'), [second]],
    ['Освещение\ufeffCafé', [second]],
    ['Освещение\u0085Café', []],
  ]) {
    const viaMcp = await ids({ folder: project, query })
    assert.deepEqual(viaMcp, expected)
    await input.fill(query)
    await results(viaMcp, recursive)
  }
  await input.fill('Café')
  await results([second], recursive)
  await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 })
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await focused()
  await key('Escape')
  await page.locator('.folder-shelf').waitFor()

  // An old Enter must never open the new scope's first result, even if a
  // deferred note finishes after the field has regained focus.
  let resume
  const delay = new Promise((resolve) => {
    resume = resolve
  })
  await page.route(db.base + '/api/rpc', async (route) => {
    const data = route.request().postDataJSON()
    if (data.op === 'bodySearch' && data.terms.includes('сумерки')) await delay
    await route.continue()
  })
  await find('Сумерки')
  await key('Enter')
  await scope('Только эта папка')
  resume()
  await results([first], direct)
  await focused()
  await input.fill('Полутень')
  await key('ArrowDown')
  await page.locator('[data-itemid="' + first + '"] .material-body:focus').waitFor()
  await key('Escape')
  await go('Входящие')
  await find('#Свет')
  await results(await ids({ folder: 0, tag_ids: [light] }), 'Поиск во входящих')
  await scope('Вся библиотека')
  await results([inbox, ...all], full)
  await input.fill('')
  await results([inbox, ...all], full)
  await scope('Входящие')
  await results([inbox], 'Поиск во входящих')
  await go('Корзина')
  await find('Сумерки')
  await results([removed], 'Поиск в корзине')
  assert.equal(await trigger.count(), 0)
  await go(longName)
  await page.setViewportSize({ width: 360, height: 740 })
  await find('Сумерки')
  await trigger.tap()
  await choose(longName).tap()
  await focused()
  await results([], 'Поиск в папке «' + longName + '»')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  assert.ok((await input.boundingBox()).width > 100)

  // A scroll with focus still in the field may unmount the first result.
  // ArrowDown navigates by result ID, even at the bottom of the virtual shelf.
  const batch = await db.rpc('add', {
    folder: other,
    generation,
    items: Array.from({ length: 240 }, (_, i) => ({ title: 'Кадр ' + i, body: 'Серия' })),
  })
  await input.fill('Серия')
  await page.locator('.search-count [aria-hidden]', { hasText: '240' }).waitFor()
  const card = (id) => page.locator('[data-itemid="' + id + '"] .material-body')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await card(batch.ids[0]).waitFor()
  await card(batch.ids.at(-1)).waitFor({ state: 'detached' })
  await focused()
  await key('ArrowDown')
  await page.locator('.material-body:focus').waitFor()
  assert.equal(
    await page.locator('.material:has(.material-body:focus)').getAttribute('data-itemid'),
    String(batch.ids.at(-1))
  )
  assert.deepEqual(errors, [])
  console.log(
    'SEARCH SCOPE PASS · direct, recursive, Inbox, Trash, tags, delayed focus, mobile and paged MCP'
  )
} finally {
  await closeMcpClients()
  await browser?.close()
  await db.stop()
}
