import assert from 'node:assert/strict'
import { launchBrowser, pasteText } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { connectToMcp, closeMcpClients } from './mcp-client.mjs'

const root = await fresh()
let db = await start(root)
const browser = await launchBrowser()
const context = await browser.newContext({
  locale: 'ru-RU',
  hasTouch: true,
  timezoneId: browser.browserType().name() === 'chromium' ? undefined : 'UTC',
  colorScheme: 'light',
  viewport: { width: 1280, height: 820 },
  reducedMotion: 'reduce',
})
const page = await context.newPage()
const errors = []
context.setDefaultTimeout(7500)
context.on('weberror', (e) => errors.push(e.error().message))
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const menu = (name) => page.getByRole('menuitem', { name, exact: true })
const option = (name) => page.getByRole('option', { name, exact: true })
const dialog = page.locator('.collection-dialog')
const name = dialog.getByLabel('Название', { exact: true })
const sidebar = page.locator('.drawer')
const summary = page.locator('.collection-summary')
const card = (id) => page.locator('.material[data-itemid="' + id + '"] .material-body')
const settings = page.locator('.sort-btn')
const state = () => db.rpc('state')
const localRules = () =>
  page.evaluate(() =>
    JSON.parse(
      localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith('polka.collections.'))) ??
        '[]'
    )
  )
const target = ({ id, version }) => ({ id, expected_version: version })
async function expectCards(ids) {
  await page.waitForFunction((ids) => {
    const rows = [...document.querySelectorAll('.material[data-itemid]')].map((el) =>
      Number(el.dataset.itemid)
    )
    const status = document.querySelector('.collection-summary [role=status][aria-busy=false]')
    return (
      status?.textContent === 'Найдено · ' + ids.length &&
      rows.length === ids.length &&
      rows.every((id, i) => id === ids[i])
    )
  }, ids)
}
async function expectDate(id, created, timeZone) {
  const date = page.locator('.material[data-itemid="' + id + '"] .list-date')
  const [short, full] = await page.evaluate(
    ({ created, timeZone }) => {
      const format = (options) => new Intl.DateTimeFormat('ru', { ...options, timeZone }).format(created)
      return [
        format({ day: 'numeric', month: 'short', year: 'numeric' }).replace(/\.? (\d{4}) г\.$/, ' $1'),
        format({ dateStyle: 'long', timeStyle: 'short' }),
      ]
    },
    { created, timeZone }
  )
  assert.equal(await date.textContent(), short)
  assert.ok((await date.getAttribute('title')).startsWith('Добавлено ' + full))
}
async function choose(label, value) {
  await dialog.getByRole('combobox', { name: label }).click()
  await option(value).click()
}
async function save() {
  await button('Сохранить', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function discard() {
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
}
async function whileRechecking(change, inspect) {
  const gate = Promise.withResolvers()
  const hold = async (route) => {
    if (route.request().postDataJSON().op === 'filterMaterials') await gate.promise
    await route.continue()
  }
  await page.route('**/api/rpc', hold)
  try {
    await change()
    await summary.locator('[aria-busy=true]').waitFor({ state: 'attached' })
    await inspect()
  } finally {
    gate.resolve()
  }
  await summary.locator('[aria-busy=false]').waitFor()
  await page.unroute('**/api/rpc', hold)
}

try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 4 })
  const { call } = await connectToMcp(db, { access: 'full' })
  const { generation } = await call('library_overview')
  const run = (tool, args = {}) => call(tool, { generation, ...args })
  const tag = async (id) => (await run('list_tags')).tags.find((t) => t.id === id)
  const material = async (id) => target(await run('read_material', { id }))
  const folder = (await run('create_folder', { name: 'Практика' })).id
  const nested = (await run('create_folder', { name: 'Сцена', parent: folder })).id
  const light = (await run('create_tag', { name: 'Свет', color: '#dc8a18' })).id
  const course = (await run('create_tag', { name: 'Курс' })).id
  const add = async (folder, items) => (await run('add_materials', { folder, items })).ordered
  const [first, link] = await add(folder, [
    { body: 'Блики на воде', tag_ids: [light] },
    { url: 'https://example.org/stage', tag_ids: [light] },
  ])
  const [child] = await add(nested, [{ body: 'Сценический свет', tag_ids: [light] }])
  await add(0, [{ body: 'За пределами папки', tag_ids: [light] }])
  const plan = await run('create_study_list', { name: 'Съёмка', items: [child, first] })
  await run('set_study_progress', { ...target(plan), items: [first], done: true })
  const board = await run('create_board', {
    name: 'Схема',
    scope: folder,
    blocks: [{ id: 'one', item: first }],
  })
  const baseline = await state()
  const day = 86400000
  const created = baseline.items.find((i) => i.id === first).created
  const midnight = (Math.floor(created / day) + 7) * day
  const cdp = browser.browserType().name() === 'chromium' ? await context.newCDPSession(page) : null
  await cdp?.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
  await page.clock.install({ time: new Date(midnight - 1800000) })
  await page.goto(db.url)
  await button('Практика', sidebar).click()
  // Before the first save there is one action across the whole row. It
  // has no disclosure arrow, second tab stop or empty group to collapse.
  const collections = button('Подборки', sidebar)
  const create = button('Новая подборка', sidebar)
  assert.equal(await collections.getAttribute('aria-haspopup'), 'dialog')
  assert.equal(await collections.getAttribute('aria-expanded'), null)
  assert.equal(await create.count(), 0)
  await collections.press('Enter')
  await name.fill('Черновик')
  await discard()
  await collections.and(page.locator(':focus')).waitFor()
  await collections.press('Shift+F10')
  await menu('Новая подборка').waitFor()
  assert.equal(await menu('Свернуть').count(), 0)
  assert.equal(await menu('Раскрыть').count(), 0)
  await menu('Новая подборка').press('Enter')
  assert.equal(await name.inputValue(), '')
  await discard()
  await collections.and(page.locator(':focus')).waitFor()
  const mainMenu = button('Главное меню')
  await mainMenu.click()
  await menu('Новая подборка').click()
  assert.equal(await name.inputValue(), '')
  await discard()
  await mainMenu.and(page.locator(':focus')).waitFor()
  assert.deepEqual(await localRules(), [])
  await sidebar.locator('.tree-find').click()
  const filter = sidebar.locator('.drawer-search input')
  await filter.fill('Нет такой папки')
  await sidebar.getByText('Ничего не найдено').waitFor()
  assert.equal(await collections.count(), 0)
  await filter.press('Escape')
  await collections.waitFor()
  await button('Фильтр по тегам').click()
  await option('Свет').click()
  await button('Готово').click()
  await settings.click()
  await menu('Заметки').click()
  await settings.click()
  await menu('Новая подборка').click()
  await dialog.locator('input:focus').waitFor()
  await name.fill('Свет за 7 дней')
  await choose('Добавлено', 'За 7 дней')
  await dialog.getByText('Найдено · 2').waitFor()
  await name.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  assert.equal((await localRules()).length, 0)
  await discard()
  await page.locator('.sort-btn:focus').waitFor()
  await settings.press('Enter')
  await menu('Новая подборка').press('Enter')
  await name.fill('Свет за 7 дней')
  await choose('Добавлено', 'За 7 дней')
  await dialog.getByText('Найдено · 2').waitFor()
  await name.press('Enter')
  await expectCards([child, first])
  assert.equal(await collections.getAttribute('aria-expanded'), 'true')
  await collections.click()
  assert.equal(await button('Свет за 7 дней', sidebar).count(), 0)
  await collections.press('Space')
  await button('Свет за 7 дней', sidebar).waitFor()
  await create.click()
  assert.equal(await name.inputValue(), '')
  await discard()
  await create.and(page.locator(':focus')).waitFor()
  const [rule] = await localRules()
  assert.equal(rule.folder, folder)
  assert.deepEqual(rule.tags.ids, [light])
  assert.equal(rule.kind, 'note')
  assert.equal(rule.addedDays, 7)
  assert.equal((await state()).rev, baseline.rev)
  await page.reload()
  await expectCards([child, first])
  const find = 'Найти папку, список или подборку'
  await button(find, sidebar).click()
  const lookup = sidebar.getByLabel(find, { exact: true })
  await lookup.fill('семь')
  assert.equal(await collections.count(), 0)
  assert.equal(await button('Свет за 7 дней', sidebar).count(), 0)
  await lookup.fill('7 дней')
  await button('Свет за 7 дней', sidebar).waitFor()
  await lookup.press('Escape')
  await page.locator('.collection-rule').click()
  await dialog.getByRole('checkbox').click()
  await dialog.getByText('Найдено · 1').waitFor()
  await save()
  await expectCards([first])
  // A direct folder can have no matches on the first recursive page.
  const direct = []
  let offset = 0
  do {
    const result = await run('search_materials', {
      folder,
      kind: 'note',
      tag_ids: [light],
      added_days: 7,
      time_zone: 'UTC',
      as_of_ms: midnight - 1,
      offset,
      limit: 1,
    })
    if (!offset) assert.equal(result.items[0].id, child)
    direct.push(...result.items.filter((item) => item.folder === folder).map((item) => item.id))
    offset = result.next_offset
  } while (offset != null)
  await expectCards(direct)
  const scoped = await run('search_materials', {
    folder,
    include_subfolders: false,
    kind: 'note',
    tag_ids: [light],
    added_days: 7,
    time_zone: 'UTC',
    as_of_ms: midnight - 1,
    limit: 1,
  })
  assert.deepEqual(
    scoped.items.map((row) => row.id),
    direct
  )
  assert.equal(scoped.next_offset ?? null, null)
  await page.locator('.collection-rule').click()
  await dialog.getByRole('checkbox').click()
  await choose('Тип', 'Ссылки')
  await save()
  await expectCards([link])
  await page.locator('.collection-rule').click()
  await choose('Тип', 'Заметки')
  await save()
  await expectCards([child, first])

  // Cross a real local midnight in one live tab, then change its time zone.
  await button('Список', page.locator('.view-toggle')).click()
  await expectDate(first, created, 'UTC')
  await page.clock.fastForward(1801000)
  await expectCards([])
  await page.getByText('Пока нет совпадений').waitFor()
  if (cdp) {
    const update = page.waitForRequest(
      (req) => req.url().endsWith('/api/rpc') && req.postDataJSON().filter?.time_zone === 'Pacific/Honolulu'
    )
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Pacific/Honolulu' })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const request = (await update).postDataJSON()
    assert.equal(request.filter.include_subfolders, true)
    await expectCards((await run('search_materials', request.filter)).items.map((i) => i.id))
    await page.clock.setSystemTime(new Date(created + 86400000))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expectCards([child, first])
    await expectDate(first, created, 'Pacific/Honolulu')
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
  }
  await page.clock.setSystemTime(new Date(created + 86400000))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expectCards([child, first])
  await expectDate(first, created, 'UTC')
  await button('Полка', page.locator('.view-toggle')).click()

  const [match, other] = await add(folder, [
    { body: 'Свет на рассвете', tag_ids: [light] },
    { body: 'План курса', tag_ids: [course] },
  ])
  await expectCards([match, child, first])
  const compare = async (tagId) => {
    const ids = []
    let offset = 0
    do {
      const result = await run('search_materials', {
        folder,
        kind: 'note',
        tag_ids: [tagId],
        added_days: 7,
        time_zone: 'UTC',
        as_of_ms: created + 86400000,
        limit: 1,
        offset,
      })
      ids.push(...result.items.map((row) => row.id))
      offset = result.next_offset
    } while (offset != null)
    await expectCards(ids)
    assert.equal(new Set(ids).size, ids.length)
  }
  await compare(light)
  await settings.click()
  await menu('Сначала старые').click()
  await expectCards([first, child, match])
  await settings.click()
  await menu('Сначала новые').click()
  await page.locator('.collection-rule').click()
  await button('Добавить тег', dialog).click()
  await option('Курс').click()
  await button('Готово').click()
  await dialog.getByText('Найдено · 4').waitFor()
  await button('Все', dialog).click()
  await dialog.getByText('Найдено · 0').waitFor()
  await discard()
  await expectCards([match, child, first])

  // Rechecking a changed catalog must not expose stale bulk actions.
  await card(first).click({ modifiers: ['ControlOrMeta'] })
  await card(child).click({ modifiers: ['ControlOrMeta'] })
  await page.locator('.shelf-selection').getByText('Выбрано 2').waitFor()
  await card(child).click({ button: 'right' })
  await menu('В корзину').waitFor()
  await whileRechecking(
    async () =>
      run('set_material_tags', { mode: 'remove', items: [await material(first)], tag_ids: [light] }),
    async () => {
      await menu('В корзину').waitFor({ state: 'hidden' })
      assert.equal(await card(first).count(), 0)
      assert.equal(await card(child).count(), 1)
      assert.equal(await page.locator('.shelf-selection').count(), 0)
      await page.keyboard.press('Delete')
      await card(child).press('m')
      assert.equal(await page.getByRole('dialog').count(), 0)
      await settings.click()
      assert.ok(await menu('Выбрать все').isDisabled())
      await page.keyboard.press('Escape')
    }
  )
  await expectCards([match, child])
  await page.locator('.shelf-selection').getByText('Выбрано 1').waitFor()
  await page.keyboard.press('Escape')
  await whileRechecking(
    async () => run('set_material_tags', { mode: 'add', items: [await material(first)], tag_ids: [light] }),
    async () => {
      assert.equal(await card(first).count(), 0)
      assert.equal(await card(child).count(), 1)
      await card(child).press('ControlOrMeta+a')
      assert.equal(await page.locator('.material.selected').count(), 0)
      assert.ok(await page.evaluate(() => getSelection().isCollapsed))
      const right = await page.evaluate(() => document.body.getBoundingClientRect().right)
      await page.mouse.click(right - 5, page.viewportSize().height - 10, { button: 'right' })
      assert.ok(await menu('Выделить всё').isDisabled())
      await page.keyboard.press('Escape')
    }
  )
  await expectCards([match, child, first])

  await pasteText(page, 'Сохранить без тегов')
  await page.getByText('Добавлено · 1', { exact: true }).waitFor()
  const captured = (await run('search_materials', { query: 'Сохранить без тегов' })).items
  assert.equal(captured.length, 1)
  assert.equal(captured[0].folder, 0)
  assert.deepEqual(captured[0].tag_ids, [])
  await expectCards([match, child, first])
  await button('Поиск').click()
  await page.getByLabel('Поиск в подборке').fill('Блики')
  await expectCards([first])
  await button('Закрыть поиск').click()
  await expectCards([match, child, first])
  await card(first).click({ modifiers: ['ControlOrMeta'] })
  for (const view of ['Список', 'Галерея', 'Полка']) {
    await button(view, page.locator('.view-toggle')).click()
    await page.locator('.material.selected[data-itemid="' + first + '"]').waitFor()
  }
  await page.keyboard.press('Escape')
  await card(first).click()
  const detail = page.getByRole('dialog')
  await button('Изменить', detail).click()
  await button('Снять тег «Свет»', detail).click()
  await button('Сохранить', detail).click()
  await button('Изменить', detail).waitFor()
  await page.keyboard.press('Escape')
  await expectCards([match, child])
  await compare(light)
  await run('set_material_tags', { mode: 'add', items: [await material(first)], tag_ids: [light] })
  await expectCards([match, child, first])
  const removed = await run('delete_materials', { items: [await material(child)] })
  await expectCards([match, first])
  await run('restore_items', { kind: 'material', items: removed.items.map(target) })
  await expectCards([match, child, first])
  await run('update_tag', { ...target(await tag(light)), name: 'Освещение' })
  await summary.getByText('Освещение').waitFor()
  await expectCards([match, child, first])

  // The merged source and a removed folder must both fail closed.
  await run('merge_tags', {
    ...target(await tag(light)),
    to: course,
    to_version: (await tag(course)).version,
  })
  await summary.getByText('Тег недоступен').waitFor()
  await expectCards([])
  await page.locator('.collection-rule').click()
  assert.ok(await button('Сохранить', dialog).isDisabled())
  await button('Снять тег «Тег недоступен»', dialog).click()
  await button('Добавить тег', dialog).click()
  await option('Курс').click()
  await button('Готово').click()
  await name.fill('Заметки к курсу')
  await save()
  await expectCards([other, match, child, first])
  await compare(course)
  assert.equal((await localRules())[0].id, rule.id)
  const project = (await call('library_overview')).folders.find((f) => f.id === folder)
  const removedFolder = await run('delete_folder', target(project))
  await summary.getByText('Папка не найдена').waitFor()
  await expectCards([])
  await run('restore_items', { kind: 'folder', items: [target(removedFolder)] })
  await expectCards([other, match, child, first])

  // An old editor cannot overwrite a rename from another tab.
  await page.locator('.collection-rule').click()
  await name.fill('Устаревшее название')
  const peer = await context.newPage()
  await peer.goto(db.base)
  await peer.locator('.collection-rule').click()
  await peer.locator('.collection-dialog input').fill('За эту неделю')
  await whileRechecking(
    () => button('Сохранить', peer.locator('.collection-dialog')).click(),
    async () => assert.equal(await card(first).count(), 1)
  )
  await dialog.getByText('Данные изменились. Открой окно заново.').waitFor()
  assert.ok(await button('Сохранить', dialog).isDisabled())
  await discard()
  await peer.close()
  await page.bringToFront()
  await page.getByRole('heading', { name: 'За эту неделю' }).waitFor()

  // Simulate a plain HTTP host without Web Locks. Concurrent saves of
  // separate rules must both survive. No storage lock means no write.
  const otherPage = await context.newPage()
  await otherPage.goto(db.base)
  await otherPage.locator('.collection-rule').waitFor()
  await Promise.all(
    [page, otherPage].map(async (tab) => {
      await tab.evaluate(() => {
        Object.defineProperty(navigator, 'locks', { value: undefined })
      })
    })
  )
  await otherPage.locator('.sort-btn').click()
  await otherPage.getByRole('menuitem', { name: 'Новая подборка' }).click()
  const second = otherPage.locator('.collection-dialog')
  await second.getByLabel('Название', { exact: true }).fill('Без тегов')
  await button('Без тегов', second).click()
  await second.getByText('Найдено · 1').waitFor()
  await page.locator('.collection-rule').click()
  await name.fill('Курс за неделю')
  const version = (await localRules())[0].version
  await Promise.all([save(), button('Сохранить', second).click()])
  await second.waitFor({ state: 'hidden' })
  const saved = await localRules()
  assert.equal(saved[0].version, version + 1)
  assert.equal(saved[0].name, 'Курс за неделю')
  assert.equal(saved[1].name, 'Без тегов')
  await button('Действия с подборкой', otherPage).click()
  await otherPage.getByRole('menuitem', { name: 'Удалить подборку' }).click()
  await whileRechecking(
    () => button('Удалить', second).click(),
    async () => assert.equal(await card(first).count(), 1)
  )
  await second.waitFor({ state: 'hidden' })
  await otherPage.close()
  await page.bringToFront()
  assert.equal((await localRules()).length, 1)
  await page.locator('.collection-rule').click()
  await name.fill('Заблокировано')
  await page.evaluate(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined })
  })
  await button('Сохранить', dialog).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal((await localRules())[0].name, 'Курс за неделю')
  await discard()
  await page.reload()
  await button('Курс за неделю', sidebar).click()
  await expectCards([other, match, child, first])
  await page.locator('.collection-rule').click()
  await name.fill('Не сохранено')
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('polka.collections.')) throw new DOMException('Denied', 'QuotaExceededError')
      return write.call(this, key, value)
    }
  })
  await button('Сохранить', dialog).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal((await localRules())[0].name, 'Курс за неделю')
  await discard()
  await page.reload()
  await expectCards([other, match, child, first])

  const before = await state()
  const scene = await db.rpc('board', { id: board.id, generation })
  assert.equal(scene.scene.nodes[0].item, first)
  assert.deepEqual(
    before.steps.filter((step) => step.plan === plan.id).map((step) => [step.item, !!step.done]),
    [
      [child, false],
      [first, true],
    ]
  )
  await closeMcpClients()
  // Keep the browser origin (including device storage) while switching libraries.
  const port = db.port
  await page.goto('about:blank')
  await db.stop()
  db = await start(await fresh(), port)
  await db.rpc('previews', { done: false })
  await db.rpc('folder', { name: 'Новая библиотека' })
  await page.goto(db.url)
  await button('Новая библиотека', sidebar).waitFor()
  assert.equal(await button('Курс за неделю', sidebar).count(), 0)
  await collections.waitFor()
  // Connecting to a server without live filters must not offer a dead entry.
  const legacy = async (route) => {
    if (route.request().postDataJSON().op !== 'state') return route.continue()
    const response = await route.fetch()
    const catalog = await response.json()
    delete catalog.materialFilters
    await route.fulfill({ response, json: catalog })
  }
  await page.route('**/api/rpc', legacy)
  await page.reload()
  await button('Новая библиотека', sidebar).waitFor()
  assert.equal(await collections.count(), 0)
  await mainMenu.click()
  await menu('Новый список').waitFor()
  assert.equal(await menu('Новая подборка').count(), 0)
  await page.keyboard.press('Escape')
  await page.unroute('**/api/rpc', legacy)
  await page.goto('about:blank')
  await db.stop()
  db = await start(root, port)
  await page.goto(db.url)
  await button('Курс за неделю', sidebar).click()
  await expectCards([other, match, child, first])
  await button('Курс за неделю', sidebar).press('Shift+F10')
  await menu('Удалить подборку').click()
  await dialog.getByText('Все материалы останутся на своих местах.').waitFor()
  await discard()
  assert.equal((await localRules()).length, 1)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('.drawer-toggle').tap()
  await button('Действия · Курс за неделю', sidebar).tap()
  await menu('Изменить подборку').click()
  await dialog.waitFor()
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await discard()
  await button('Действия с подборкой').click()
  await menu('Удалить подборку').click()
  await button('Удалить', dialog).click()
  await page.getByRole('heading', { name: 'Все материалы' }).waitFor()
  assert.deepEqual(await localRules(), [])
  const drawer = page.locator('.drawer-toggle')
  await drawer.tap()
  await collections.locator('svg').tap()
  await name.fill('Не сохранять')
  await button('Отмена', dialog).tap()
  await drawer.and(page.locator(':focus')).waitFor()
  assert.deepEqual(await localRules(), [])
  const after = await state()
  for (const field of ['items', 'itemTags', 'steps', 'boards', 'orders'])
    assert.deepEqual(after[field], before[field])
  assert.deepEqual(await db.rpc('board', { id: board.id, generation }), scene)

  // An unrelated save must not tear down the virtual shelf and lose the
  // reader's position while the server rechecks the rule.
  await page.setViewportSize({ width: 1280, height: 820 })
  await db.rpc('add', {
    generation,
    folder,
    items: Array.from({ length: 164 }, (_, i) => ({ body: 'Сцена ' + i })),
  })
  await button('Практика', sidebar).click()
  await collections.click()
  await name.fill('Все сцены')
  await choose('Добавлено', 'За 7 дней')
  await save()
  await summary.locator('[aria-busy=false]').waitFor()
  await page.locator('.collection-rule:focus, .sort-btn:focus').waitFor()
  await page.evaluate(() => window.scrollTo(0, 3200))
  const anchor = await page.waitForFunction(
    () =>
      window.scrollY > 2000 &&
      [...document.querySelectorAll('.material')].find((el) => {
        const { top } = el.getBoundingClientRect()
        return top > 100 && top < 500
      })?.dataset.itemid
  )
  const id = await anchor.jsonValue()
  await card(id).focus()
  const y = await page.evaluate(() => window.scrollY)
  async function expectAnchor() {
    assert.equal(await card(id).count(), 1)
    assert.ok(await card(id).evaluate((el) => el === document.activeElement))
    assert.equal(await page.evaluate(() => window.scrollY), y)
  }
  const unrelated = () => db.rpc('add', { generation, items: [{ body: 'Вне подборки' }] })
  await whileRechecking(unrelated, expectAnchor)
  await expectAnchor()

  // Another save can reach the server before it answers the first check.
  // Delay the next catalog snapshot so that the two revisions really differ.
  const snapshot = Promise.withResolvers()
  let raced = false
  await page.route('**/api/rpc', async (route) => {
    const { op } = route.request().postDataJSON()
    if (op === 'filterMaterials' && !raced) {
      raced = true
      await unrelated()
    } else if (op === 'state' && raced) await snapshot.promise
    await route.continue()
  })
  try {
    const reply = page.waitForResponse(
      (r) => r.url().endsWith('/api/rpc') && r.request().postDataJSON().op === 'filterMaterials'
    )
    await unrelated()
    await reply
    await expectAnchor()
  } finally {
    snapshot.resolve()
  }
  await summary.locator('[aria-busy=false]').waitFor()
  await expectAnchor()
  assert.deepEqual(errors, [])
  console.log(
    'Saved filters PASS · shelf and MCP, live updates, clock, stale edits, library isolation and deletion'
  )
} catch (error) {
  if (errors.length) console.error(errors)
  throw error
} finally {
  await closeMcpClients()
  await browser.close()
  await db.stop()
}
