import assert from 'node:assert/strict'
import { fresh, start } from './fixture.mjs'
import { launchBrowser } from './browser.mjs'
import { connectToMcp, closeMcpClients } from './mcp-client.mjs'
import { workingSet } from './working-set-data.mjs'

const db = await start(await fresh())
let browser
try {
  const { project, first, note, last, child, building, board, tag } = await workingSet(db)
  await db.rpc('agentAccess', { id: 1 })
  const { call } = await connectToMcp(db, { access: 'read' })
  const { library_id } = await call('library_overview')
  const direct = (
    await call('search_materials', {
      library_id,
      folder: project,
      include_subfolders: false,
      tag_ids: [tag],
      added_days: 7,
      time_zone: 'UTC',
      query: 'блики',
    })
  ).items.map((i) => i.id)
  assert.deepEqual(direct, [last, note, first])
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(
    (url) => url.origin !== db.base,
    (route) => route.abort()
  )
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const side = page.locator('.drawer')
  const press = (key) => page.keyboard.press(key)
  const menu = (name) => page.getByRole('menuitem', { name, exact: true })
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const card = (id) => page.locator('.material[data-itemid="' + id + '"] .material-body')
  const picker = page.locator('.place-picker')
  const query = page.locator('.quick-search input')
  const results = async (ids) => {
    await page.waitForFunction((ids) => {
      const items = [...document.querySelectorAll('.material[data-itemid]')].map((el) =>
        Number(el.dataset.itemid)
      )
      return (
        items.length === ids.length &&
        items.every((id, i) => id === ids[i]) &&
        !document.querySelector('[aria-busy=true].quick-search')
      )
    }, ids)
  }
  const hidden = { state: 'hidden' }
  const find = async (value) => {
    await press('ControlOrMeta+k')
    await query.fill(value)
  }
  const newTab = async (value) => {
    await button('Новая вкладка').click()
    const input = picker.getByRole('combobox')
    await input.fill(value)
    await input.press('Enter')
    await picker.waitFor(hidden)
  }
  const choose = async (name = 'Только эта папка') => {
    await button('Область поиска').click()
    await page.getByRole('menuitemradio', { name, exact: true }).click()
  }
  const selected = async (id) => page.locator('[data-itemid="' + id + '"].selected').waitFor()
  const openBoard = async () => page.locator('.react-flow__node[data-id=idea]').waitFor()
  const openSelection = async () => {
    await button('На доску', page.locator('.shelf-selection')).click()
    const row = page.locator('.board-placement [data-board-id="' + board + '"] .tree-target')
    await row.click()
  }
  await page.goto(db.url)
  await button('Этюд о лесе', side).click()
  await find('блики')
  await page.locator('.material').nth(4).waitFor()
  // The text query spans the library. Filtering by a tag narrows it to
  // this branch. Hidden cards must stay out of commands across a tab switch.
  await card(last).press('Space')
  await card(building).press('Space')
  await selected(last)
  await selected(building)
  const tags = page.locator('[data-slot=popover-content]')
  await button('Фильтр по тегам').click()
  await page.getByRole('option', { name: 'Свет', exact: true }).click()
  await button('Готово', tags).click()
  await results([last, note, first, child])
  await selected(last)
  assert.equal(await page.locator('.material.selected').count(), 1)
  await newTab('Схема света')
  await openBoard()
  await tab('Этюд о лесе').click()
  await results([last, note, first, child])
  await selected(last)
  await button('Фильтр по тегам').click()
  await button('Сбросить', tags).click()
  await button('Готово', tags).click()
  await results([last, note, first, child, building])
  await selected(building)
  await selected(last)
  await card(last).press('Escape')
  await page.locator('.shelf-selection').waitFor(hidden)
  await choose()
  await results(direct)
  await card(last).press('Space')
  await selected(last)
  await tab('Схема света').click()
  await openBoard()
  await tab('Этюд о лесе').click()
  await results(direct)
  assert.equal(await query.inputValue(), 'блики')
  await selected(last)
  assert.equal(await query.getAttribute('aria-label'), 'Поиск в папке «Этюд о лесе»')
  console.log('Restored direct scope, query and selection after board switch')
  // Opening a result and stepping through the strip both honor the active
  // search, including the long, text-only result between the two photos.
  const detail = page.locator('.card-dialog[data-state=open]')
  const mark = detail.locator('mark[data-active]')
  const matched = async (id) => {
    await detail.locator('.card-strip-thumb[data-card-id="' + id + '"][aria-current=true]').waitFor()
    await mark.waitFor()
    assert.equal((await mark.textContent()).toLowerCase(), 'блики')
  }
  for (const id of [last, first]) {
    await card(last).press('Enter')
    await matched(last)
    assert.deepEqual(
      await detail
        .locator('.card-strip-thumb[data-card-id]')
        .evaluateAll((buttons) => buttons.map((button) => Number(button.dataset.cardId))),
      direct
    )
    if (id === first) {
      await press('z')
      await detail.and(page.locator('.card-full')).waitFor()
      await press('ArrowRight')
      await matched(note)
      await press('ArrowRight')
      await matched(first)
      await detail.and(page.locator('.card-full')).waitFor()
      await press('Escape')
      await detail.and(page.locator(':not(.card-full)')).waitFor()
      await page.waitForFunction(() => !document.fullscreenElement)
      await matched(first)
    }
    await press('Escape')
    await detail.waitFor(hidden)
    await card(id).and(page.locator(':focus')).waitFor()
    await selected(last)
  }
  await press('Escape')
  await page.locator('.shelf-selection').waitFor(hidden)
  await results(direct)
  await card(note).press('Enter')
  await mark.waitFor()
  assert.equal((await mark.textContent()).toLowerCase(), 'блики')
  await button('Следующее совпадение', detail).click()
  await detail.locator('.passage-count').getByText('2 из 2').waitFor()
  await press('z')
  await detail.and(page.locator('.card-full')).waitFor()
  const ellipsis = detail.locator('.detail-foot [aria-haspopup=menu]')
  await ellipsis.click()
  await menu('На доску').click()
  await page.locator('.board-placement [data-board-id="' + board + '"] .tree-target').click()
  const show = button('Показать', detail)
  await show.waitFor()
  assert.equal(await detail.locator('.passage-count').textContent(), '2 из 2')
  await show.click()
  await openBoard()
  await page.waitForFunction(() => !document.fullscreenElement)
  const readBoard = async () => await call('read_board', { library_id, id: board })
  const seen = await readBoard()
  const placed = seen.blocks.find((b) => b.item === note)
  assert.ok(placed)
  await page.locator('.react-flow__node.selected[data-id="' + placed.id + '"]').waitFor()
  assert.equal(await page.getByRole('tab').count(), 2)
  await tab('Этюд о лесе').click()
  await results(direct)
  assert.equal(await query.inputValue(), 'блики')
  await card(last).press('Space')
  await card(first).press('Space')
  // Neither focus restoration nor the tab switch may revive the selection
  // cleared by Escape. Otherwise Space would unselect the new image.
  await selected(last)
  await selected(first)
  await openSelection()
  const notice = page.locator('.placement-result:not([data-removed=true])').first()
  await button('Отменить', notice).waitFor()
  const withSelection = (await readBoard()).blocks.map((b) => b.item)
  assert.equal(withSelection.filter((item) => item === first).length, 1)
  assert.equal(withSelection.filter((item) => item === last).length, 1)
  await button('Отменить', notice).click()
  await page.waitForFunction(() => !document.querySelector('.placement-result:not([data-removed=true])'))
  assert.deepEqual(
    (await readBoard()).blocks.map((b) => b.item),
    seen.blocks.map((b) => b.item)
  )
  console.log(
    'Full-screen card navigation, passage, placement in an existing tab, selective undo and MCP agree'
  )
  await press('Escape')
  await page.locator('.shelf-selection').waitFor(hidden)
  await query.fill('')
  await results(direct)
  await tab('Схема света').click()
  await openBoard()
  await tab('Этюд о лесе').click()
  await query.waitFor()
  assert.equal(await query.inputValue(), '')
  await results(direct)
  const rule = page.locator('.collection-dialog')
  const checkRule = async (count) => {
    await page.locator('.sort-btn').click()
    await menu('Новая подборка').click()
    const found = rule.locator('[role=status][aria-busy=false]')
    await found.waitFor()
    assert.equal(await found.innerText(), 'Найдено · ' + count)
    await button('Отмена', rule).click()
    await rule.waitFor(hidden)
  }
  await checkRule(3)
  await choose('С подпапками')
  await checkRule(4)
  await choose('Вся библиотека')
  await checkRule(6)
  await choose()
  await results(direct)
  // The new tab and history actions share the search bar in a single tab.
  await button('Закрыть вкладку · Схема света').click()
  await button('Открыть закрытую вкладку').waitFor()
  await query.fill('блики')
  await results(direct)
  for (const width of [320, 381, 621]) {
    await page.setViewportSize({ width, height: 800 })
    const box = await query.boundingBox()
    const scope = await button('Область поиска').boundingBox()
    assert.ok(box.width >= 110 && box.x + box.width <= scope.x + 1, 'Search at ' + width)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await page.setViewportSize({ width: 1280, height: 840 })
  await button('Открыть закрытую вкладку').click()
  await openBoard()
  await tab('Этюд о лесе').click()
  await results(direct)
  assert.equal(await query.inputValue(), 'блики')
  await query.focus()
  await press('Escape')
  await query.waitFor(hidden)
  await page.locator('.sort-btn').click()
  await menu('Новая подборка').click()
  await rule.getByLabel('Название', { exact: true }).fill('Свет недели')
  await rule.getByRole('combobox', { name: 'Добавлено' }).click()
  await page.getByRole('option', { name: 'За 7 дней', exact: true }).click()
  await button('Сохранить', rule).click()
  await rule.waitFor(hidden)
  await tab('Свет недели').waitFor()
  await results([last, note, first, child])
  await find('блики')
  await results([last, note, first, child])
  await card(note).press('Space')
  await selected(note)
  await button('Закрыть вкладку · Свет недели').click()
  await openBoard()
  await button('Открыть закрытую вкладку').click()
  await tab('Свет недели').waitFor()
  await selected(note)
  await results([last, note, first, child])
  assert.equal(await query.inputValue(), 'блики')
  await tab('Схема света').click()
  await newTab('Свет недели')
  await results([last, note, first, child])
  assert.equal(await page.getByRole('tab').count(), 2)
  assert.deepEqual(errors, [])
  console.log(
    'WORKING SET PASS · preserved explicit empty scope, filtered collection, restore and picker identity'
  )
} finally {
  await closeMcpClients()
  await browser?.close()
  await db.stop()
}
