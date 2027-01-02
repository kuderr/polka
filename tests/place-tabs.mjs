import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 1 })
  const folder = async (name, folder = 0) => (await db.rpc('folder', { name, folder })).id
  const root = await folder('Освещение')
  const film = await folder('Монтаж')
  const place = await folder('Референсы', root)
  await folder('Референсы', film)
  const { ids } = await db.rpc('add', {
    folder: place,
    items: Array.from({ length: 220 }, (_, i) => ({
      title: 'Полутень ' + i,
      body: i === 9 ? 'Рисунок света. '.repeat(4000) + 'Дифракция' : 'Рисунок света',
      tag_names: ['Свет'],
    })),
  })
  const state = () => db.rpc('state')
  const initial = await state()
  const generation = initial.generation ?? initial.identity
  const save = (data) => db.rpc('saveBoard', { ...data, board_format: 4, generation })
  const read = (id) => db.rpc('board', { id, generation })
  const board = async (name, node, target) => {
    const note = { id: node, kind: 'note', text: name, x: 0, y: 0, w: 240, h: 150, tone: 'mint' }
    const nodes = [note]
    if (target) nodes.push({ ...note, x: 340, id: 'link', text: '', link: { board: target, node: 'c' } })
    return (await save({ name, scope: place, scene: { nodes, edges: [] } })).id
  }
  const c = await board('Подробности', 'c')
  const a = await board('Схема света', 'a', c)
  const b = await board('Наброски', 'b')
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    hasTouch: true,
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 820 },
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.stack ?? err.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const side = page.locator('.drawer')
  const pick = button('Новая вкладка')
  const restore = button('Открыть закрытую вкладку')
  const dialog = page.getByRole('dialog', { name: 'Новая вкладка' })
  const input = dialog.getByRole('combobox')
  const tabs = page.locator('.place-tabs [role=tab]')
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const close = (name) => button('Закрыть вкладку · ' + name).click()
  const names = () => tabs.allTextContents()
  const node = (id) => page.locator('.react-flow__node[data-id="' + id + '"]')
  const active = async (id) => {
    await node(id).waitFor()
    assert.equal(await page.locator('.work-area .react-flow').count(), 1)
  }
  const camera = () =>
    page.locator('.work-area .react-flow__viewport').evaluate((el) => getComputedStyle(el).transform)
  const card = (id) => page.locator('.material[data-itemid="' + id + '"]')
  const search = page.locator('.quick-search input')
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const open = async (name, parent = '') => {
    await pick.click()
    // Let the picker take focus itself. In WebKit, fill() immediately after
    // opening could leave an empty query and Enter would open All items.
    await input.and(page.locator(':focus')).waitFor()
    const query = parent ? parent + ' ' + name : name
    await page.keyboard.insertText(query)
    assert.equal(await input.inputValue(), query)
    await dialog.getByRole('option', { name, exact: true, selected: true }).waitFor()
    await page.keyboard.press('Enter')
    await dialog.waitFor({ state: 'hidden' })
  }
  let block,
    replacement,
    denied = false,
    offline = false
  await page.route('**/api/rpc', async (route) => {
    const args = route.request().postDataJSON()
    if (args.op === 'saveBoard' && offline) return route.abort()
    if (args.op === 'state' && denied) return route.fulfill({ status: 403, json: { error: 'No access' } })
    if (args.op === 'state' && replacement) return route.fulfill({ json: replacement })
    if (block?.match(args)) {
      const hold = block
      block = undefined
      const response = hold.stage === 'response' && (await route.fetch())
      hold.signal()
      await hold.gate
      if (response) return route.fulfill({ response })
    }
    await route.continue().catch(() => {})
  })
  const delay = (match, stage = 'request') => {
    const { promise, resolve, reject: rejectWait } = Promise.withResolvers()
    const { promise: gate, resolve: release } = Promise.withResolvers()
    block = { match, signal: resolve, gate, stage }
    const timeout = setTimeout(() => rejectWait(Error('Missing request ' + match)), 7500)
    return { start: promise.finally(() => clearTimeout(timeout)), release }
  }
  await page.goto(db.url)
  await button('Освещение', side).click()
  await button('Референсы', side).click()
  await card(ids.at(-1)).waitFor()
  // A single destination has no strip. Browser-reserved keys stay untouched.
  assert.deepEqual(await names(), [])
  assert.ok(
    await page.evaluate(() =>
      ['KeyT', 'KeyW', 'KeyT', 'Digit1', 'Digit8', 'Digit9'].every((code, i) =>
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            code,
            bubbles: true,
            cancelable: true,
            [/Mac/.test(navigator.platform) ? 'metaKey' : 'ctrlKey']: true,
            shiftKey: i === 2,
          })
        )
      )
    )
  )
  await pick.press('Enter')
  await button('Папки', dialog).click()
  await input.fill('Референсы')
  const rows = dialog.getByRole('option')
  assert.deepEqual((await rows.allTextContents()).map((text) => text.replace('Уже открыта', '')).sort(), [
    'РеференсыМонтаж',
    'РеференсыОсвещение',
  ])
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await input.dispatchEvent('keydown', { key: 'Escape', code: 'Escape', isComposing: true })
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true })
  await input.press('Escape')
  await page.locator('.place-new:focus').waitFor()
  assert.deepEqual(await names(), [])
  await pick.click()
  await button('Доски', dialog).click()
  await input.fill('Освещение')
  await input.press('ArrowDown')
  assert.equal(await rows.nth(1).getAttribute('aria-selected'), 'true')
  await input.press('ArrowUp')
  await input.fill('Схема света')
  await input.press('Enter')
  await active('a')
  assert.equal(await tabs.and(page.locator('[aria-keyshortcuts]')).count(), 0)
  assert.ok(
    await page.evaluate(() =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'Digit1',
          bubbles: true,
          cancelable: true,
          [/Mac/.test(navigator.platform) ? 'metaKey' : 'ctrlKey']: true,
        })
      )
    )
  )
  await button('Увеличить').click()
  await tab('Референсы').click()
  await card(ids.at(-1))
    .locator('.material-body')
    .click({ modifiers: ['ControlOrMeta'] })
  await button('На доску', page.locator('.selection')).click()
  await page.locator('.node-card').waitFor()
  assert.deepEqual(await names(), ['Референсы', 'Схема света'])
  await tab('Референсы').click()
  await card(ids.at(-1)).and(page.locator('.selected')).waitFor()
  const pending = delay((args) => args.op === 'state')
  await tab('Схема света').click()
  await pending.start
  await close('Схема света')
  pending.release()
  await restore.waitFor()
  await wait(250)
  assert.deepEqual(await names(), [])
  assert.ok(await restore.isVisible())
  await restore.click()
  await active('a')
  const returning = delay((args) => args.op === 'state')
  await tab('Референсы').click()
  await returning.start
  await tab('Схема света').click()
  returning.release()
  await wait(200)
  assert.equal(await tab('Схема света').getAttribute('aria-selected'), 'true')
  await button('Наброски', side).click({ modifiers: ['ControlOrMeta'] })
  await tab('Наброски').waitFor()
  await active('a')
  assert.deepEqual(await names(), ['Референсы', 'Схема света', 'Наброски'])
  await tab('Схема света').press('ArrowRight')
  await page.locator('.place-tabs [role=tab]:focus').press('Delete')
  await tab('Наброски').waitFor({ state: 'hidden' })
  await active('a')
  await restore.click()
  await active('b')

  await button('Подробности', side).press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Открыть в новой вкладке', exact: true }).click()
  await active('c')
  await tab('Подробности').click({ button: 'middle' })
  await active('b')
  await button('Подробности', side).click({ button: 'middle' })
  await tab('Подробности').waitFor()
  await active('b')
  await close('Подробности')
  await active('b')

  // Preempt a pending same-folder board read before it can replace the editor.
  const loading = delay((args) => args.op === 'board' && args.id === a)
  await tab('Схема света').click()
  await loading.start
  await tab('Наброски').click()
  await active('b')
  loading.release()
  await wait(100)
  await active('b')

  // No stale save, no shared undo stack, and one mounted canvas.
  const editor = page.locator('textarea.board-editor')
  const edit = async (id, text) => {
    await node(id).dblclick()
    await editor.fill(text)
  }
  const saving = delay((args) => args.op === 'saveBoard' && args.id === b)
  await edit('b', 'Наброски 2')
  await tab('Схема света').click()
  await saving.start
  await active('b')
  saving.release()
  await active('a')
  assert.equal((await read(b)).scene.nodes[0].text, 'Наброски 2')
  await edit('a', 'Новый свет')
  await tab('Наброски').click()
  await active('b')
  await page.keyboard.press('ControlOrMeta+z')
  await node('b').getByText('Наброски', { exact: true }).waitFor()
  assert.equal((await read(a)).scene.nodes[0].text, 'Новый свет')
  await tab('Схема света').click()
  await active('a')
  await page.keyboard.press('ControlOrMeta+z')
  await node('a').getByText('Схема света', { exact: true }).waitFor()
  assert.equal((await read(b)).scene.nodes[0].text, 'Наброски')

  // Focus, viewport and selection outlive a close and a restore.
  await node('a').click()
  await page.keyboard.press('f')
  await page.locator('.board-focus').waitFor()
  await button('Увеличить').click()
  await wait(300)
  const focused = await camera()
  await close('Схема света')
  await active('b')
  await restore.click()
  await active('a')
  await page.locator('.focus-root.selected').waitFor()
  assert.equal(await camera(), focused)
  await page.keyboard.press('Escape')
  await page.locator('.board-focus').waitFor({ state: 'hidden' })

  // Follow an anchor to a board that is already open under a library search.
  // Its search must not hide the requested block. Undo still belongs to it.
  await open('Подробности')
  await active('c')
  await edit('c', 'Другая заметка')
  await editor.press('Escape')
  await page.getByRole('status', { name: 'Все изменения сохранены' }).waitFor()
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('полутень')
  await card(ids.at(-1)).waitFor()
  await tab('Схема света').click()
  await active('a')
  await node('link').dblclick()
  await active('c')
  await page.locator('.board-back').waitFor()
  await page.keyboard.press('ControlOrMeta+z')
  await node('c').getByText('Подробности', { exact: true }).waitFor()
  await tab('Наброски').click()
  await active('b')
  assert.equal(await page.locator('.board-back').count(), 0)
  await tab('Подробности').click()
  await page.locator('.board-back').click()
  await active('a')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await node('a').getByText('Новый свет', { exact: true }).waitFor()
  assert.deepEqual(await names(), ['Референсы', 'Схема света', 'Наброски', 'Подробности'])
  await tab('Референсы').click()
  await page.locator('.material.selected').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.sort-btn').click()
  await page.getByRole('menuitem', { name: 'Заметки', exact: true }).click()
  const filters = page.locator('.tag-popover')
  const changeFilter = async (clear = false) => {
    await button('Фильтр по тегам').click()
    if (clear) await button('Сбросить', filters).click()
    else await filters.getByRole('option', { name: 'Свет', exact: true }).click()
    await button('Готово', filters).click()
    await filters.waitFor({ state: 'hidden' })
  }
  await changeFilter()
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('полутень')
  const settled = () => page.locator('.quick-search[aria-busy=false]').waitFor()
  await settled()
  await page.evaluate(() => window.scrollTo(0, 3100))
  await wait(180)
  const visible = await page
    .locator('.material')
    .evaluateAll(
      (nodes) =>
        nodes.find(
          (e) => e.getBoundingClientRect().top > 120 && e.getBoundingClientRect().bottom < innerHeight - 90
        )?.dataset.itemid
    )
  assert.ok(visible)
  await card(visible)
    .locator('.material-body')
    .click({ modifiers: ['ControlOrMeta'] })
  const offset = () =>
    card(visible).evaluate(
      (el) =>
        el.getBoundingClientRect().top - document.querySelector('.app-header').getBoundingClientRect().bottom
    )
  const saved = await offset()
  // Keep the shelf still while measuring restoration. Enter avoids the
  // scroll-into-view step of a Playwright click on the sticky header.
  await tab('Схема света').press('Enter')
  await active('a')
  const prepend = (count) =>
    db.rpc('add', {
      folder: place,
      items: Array.from({ length: count }, (_, i) => ({
        title: 'Полутень. Этюд ' + i,
        body: 'Образец',
        tag_names: ['Свет'],
      })),
    })
  await prepend(6)
  await open('Референсы', 'Освещение')
  const folderActive = () => tab('Референсы').and(page.locator('[aria-selected=true]')).waitFor()
  await folderActive()
  await settled()
  await card(visible).and(page.locator('.selected')).waitFor()
  assert.ok(Math.abs((await offset()) - saved) < 2)
  assert.equal(await search.inputValue(), 'полутень')
  await page.locator('.sort-btn.active-filter').waitFor()
  await page.locator('.tag-filter.active-filter').waitFor()
  assert.equal((await names()).length, 4)

  // A watch update can overtake the response that verifies the switch.
  // Keep the new directory and complete the original picker selection.
  await tab('Схема света').press('Enter')
  await active('a')
  const earlier = delay((args) => args.op === 'state', 'response')
  await open('Референсы', 'Освещение')
  await earlier.start
  await db.rpc('folder', { name: 'Раскадровки' })
  await button('Раскадровки', side).waitFor()
  earlier.release()
  await folderActive()
  await settled()
  await card(visible).and(page.locator('.selected')).waitFor()
  assert.equal(await search.inputValue(), 'полутень')
  assert.ok(await button('Раскадровки', side).isVisible())

  // A second insert wraps the selected card onto another row. Preserve
  // its viewport offset across switches even if the first column changed.
  await tab('Схема света').press('Enter')
  await active('a')
  await prepend(2)
  await tab('Референсы').press('Enter')
  await folderActive()
  await settled()
  await card(visible).and(page.locator('.selected')).waitFor()
  assert.ok(Math.abs((await offset()) - saved) < 2)

  // A full-body match can arrive later than the shelf excerpt. Wait for
  // that selection, but never undo a newer filter while the request runs.
  await search.fill('дифракция')
  await settled()
  await card(ids[9])
    .locator('.material-body')
    .click({ modifiers: ['ControlOrMeta'] })
  await tab('Схема света').click()
  await active('a')
  const lookup = delay((args) => args.op === 'bodySearch')
  await tab('Референсы').click()
  await lookup.start
  assert.equal(await page.locator('.material.selected').count(), 0)
  lookup.release()
  await card(ids[9]).and(page.locator('.selected')).waitFor()
  await tab('Схема света').click()
  await active('a')
  const next = delay((args) => args.op === 'bodySearch')
  await tab('Референсы').click()
  await next.start
  await changeFilter(true)
  await tab('Схема света').click()
  await active('a')
  next.release()
  await tab('Референсы').click()
  await settled()
  assert.equal(await page.locator('.tag-filter.active-filter,.material.selected').count(), 0)

  // The agent alternates reads by ID. It never navigates the person's UI.
  await search.focus()
  const { call, send } = await connectToMcp(db, { access: 'read' })
  await inspectTools(send, 1)
  const overview = await call('library_overview')
  function references(name) {
    const parent = overview.folders.find((f) => f.name === name)
    return overview.folders.find((f) => f.parent === parent.id && f.name === 'Референсы').id
  }
  const folderId = references('Освещение')
  const boardId = overview.boards.find((b) => b.scope === folderId && b.name === 'Схема света').id
  const rev = (await state()).rev
  for (let turn = 0; turn < 2; turn++) {
    const items = await call('search_materials', { folder: folderId, query: 'дифракция' })
    assert.deepEqual(
      items.items.map((i) => i.id),
      [ids[9]]
    )
    const model = await call('read_board', { id: boardId })
    assert.ok(JSON.stringify(model.blocks).includes('Новый свет'))
  }
  assert.equal((await state()).rev, rev)
  assert.ok(await search.evaluate((el) => document.activeElement === el))
  assert.equal(await search.inputValue(), 'дифракция')
  assert.equal(await tab('Референсы').getAttribute('aria-selected'), 'true')
  await button('Закрыть поиск').click()

  // Renames follow the same ID. Removed boards cannot be reopened through
  // history or the agent. A different version cannot inherit a local redo.
  await db.rpc('renameBoard', { id: b, version: (await read(b)).version, generation, name: 'Эскизы' })
  await refresh()
  await tab('Эскизы').click()
  await active('b')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await tab('Схема света').click()
  await active('a')
  assert.equal((await read(b)).scene.nodes[0].text, 'Наброски')
  await close('Эскизы')
  await restore.waitFor()
  await db.rpc('trashBoard', { id: b, version: (await read(b)).version, generation })
  await refresh()
  await restore.waitFor({ state: 'hidden' })
  await call('read_board', { id: b }, true)
  await open('Референсы', 'Монтаж')
  await tab('Референсы · Монтаж').waitFor()
  await close('Референсы · Монтаж')
  await active('a')
  await restore.waitFor()
  const removed = references('Монтаж')
  await db.rpc('deleteFolder', { id: removed, generation })
  await refresh()
  await restore.waitFor({ state: 'hidden' })
  await call('search_materials', { folder: removed }, true)
  await db.rpc('agentAccess', { id: 0 })
  await call('library_overview', {}, true)
  await active('a')

  // An ordinary tree click replaces the current destination. First save
  // assigns an ID while Close is waiting for the pending editor.
  await button('Монтаж', side).click()
  await tab('Монтаж').waitFor()
  assert.deepEqual(await names(), ['Референсы', 'Монтаж', 'Подробности'])
  await button('Доска').click()
  await page.locator('.blank-board').waitFor()
  await page.locator('.react-flow__pane').click({ button: 'right', position: { x: 235, y: 220 } })
  await page.getByRole('menuitem', { name: 'Новый стикер', exact: true }).click()
  const creating = delay((args) => args.op === 'saveBoard' && !args.id)
  await editor.fill('Первая правка')
  await close('Доска')
  await creating.start
  creating.release()
  await restore.waitFor()
  assert.deepEqual(await names(), ['Референсы', 'Подробности'])
  await restore.click()
  await page.locator('.node-note').getByText('Первая правка', { exact: true }).waitFor()

  // Keep the live editor and local draft through a rejected save.
  offline = true
  await page.locator('.node-note').dblclick()
  await editor.fill('Проверить контровой свет')
  await close('Доска')
  await page.locator('.board-conflict').waitFor()
  assert.equal((await names()).length, 3)
  assert.ok(
    await page.evaluate(() =>
      Object.keys(localStorage).some(
        (key) =>
          key.startsWith('polka.draft.') && localStorage.getItem(key).includes('Проверить контровой свет')
      )
    )
  )
  offline = false
  await tab('Референсы').click()
  await card(ids.at(-1)).waitFor()
  await tab('Доска').click()
  await page.locator('.node-note').getByText('Проверить контровой свет', { exact: true }).waitFor()

  // The strip and history remain usable on a phone.
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 740 })
  await button('Закрыть вкладку · Подробности').tap()
  await pick.tap()
  await button('Недавно закрытые', dialog).tap()
  await dialog.getByRole('option', { name: 'Подробности' }).tap()
  await active('c')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize({ width: 1280, height: 820 })
  await close('Подробности')
  await restore.waitFor()
  denied = true
  await refresh()
  await pick.waitFor({ state: 'hidden' })
  assert.deepEqual(await names(), [])
  // A denial can arrive while React Flow is measuring the returning board.
  // The warning replaces the tab strip and the same canvas fills its new space.
  const warning = page.locator('.warning[role=alert]')
  await warning.waitFor()
  const boardSize = () =>
    page.locator('.work-area .react-flow__renderer').evaluate(async (canvas) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      return canvas.clientHeight
    })
  const deniedHeight = await boardSize()
  assert.ok(deniedHeight > 0)
  denied = false
  await refresh()
  await pick.waitFor()
  assert.equal(await restore.count(), 0)
  await warning.waitFor({ state: 'hidden' })
  assert.ok((await boardSize()) > deniedHeight)

  // A notification outlives the render that created it. Opening its board in
  // the background before following the action must keep the original tab.
  await button('Корзина', side).click()
  await button('Восстановить', page.locator('.removed-row[data-board-id="' + b + '"]')).click()
  const notices = page.locator('[data-sonner-toast]:not([data-removed=true])')
  const restored = button('Открыть', notices)
  await restored.waitFor()
  await button('Эскизы', side).click({ button: 'middle' })
  await tab('Эскизы').waitFor()
  await restored.click()
  await active('b')
  assert.deepEqual(await names(), ['Корзина', 'Эскизы'])
  await close('Корзина')

  // A shortcut's follow-up goes through the same tab-aware navigation as
  // the sidebar, even after another tab has become active.
  await button('На сегодня', side).click()
  await open('Референсы', 'Освещение')
  await card(ids.at(-1)).waitFor()
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('полутень 219')
  await card(ids.at(-1)).locator('.material-body').press('Shift+t')
  const follow = button('Перейти', notices)
  await follow.waitFor()
  await open('Монтаж')
  await tab('Монтаж').waitFor()
  await follow.click()
  await page.locator('[role=tab][aria-selected=true]').getByText('На сегодня').waitFor()
  assert.deepEqual(await names(), ['На сегодня', 'Референсы', 'Монтаж'])
  await tab('Референсы').click()
  await search.waitFor()
  assert.equal(await search.inputValue(), 'полутень 219')

  // Deleting a folder falls back to All. Its open tab owns the search and
  // selection even when another client removed the folder.
  await button('Все материалы', side).click()
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('полутень 219')
  await card(ids.at(-1)).locator('.material-body').press('Space')
  await tab('Монтаж').click()
  await tab('Монтаж').and(page.locator('[aria-selected=true]')).waitFor()
  await db.rpc('deleteFolder', { id: film, generation })
  await refresh()
  await tab('Монтаж').waitFor({ state: 'hidden' })
  await card(ids.at(-1)).and(page.locator('.selected')).waitFor()
  assert.equal(await search.inputValue(), 'полутень 219')

  // Removing the active board from the tree goes to its sibling. Restore
  // that sibling's selection and Focus instead of loading a second copy.
  const sibling = (await state()).boards.find((board) => board.scope === place)
  const siblingNode = (await read(sibling.id)).scene.nodes[0].id
  const temporaryId = await board('Временная доска', 'temporary')
  await refresh()
  await open(sibling.name)
  await active(siblingNode)
  await node(siblingNode).click()
  await page.keyboard.press('f')
  await page.locator('.board-focus').waitFor()
  await tab('На сегодня').click()
  const temporary = button('Временная доска', side)
  await temporary.click()
  await active('temporary')
  // An external removal keeps a recoverable destination in the active tab.
  await db.rpc('trashBoard', { id: temporaryId, version: (await read(temporaryId)).version, generation })
  await refresh()
  await page.getByText('Доска в корзине', { exact: true }).waitFor()
  await tab('Временная доска').and(page.locator('[aria-selected=true]')).waitFor()
  await button('Восстановить', page.locator('.board-unavailable')).click()
  await active('temporary')
  await temporary.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Удалить доску', exact: true }).click()
  await button('В корзину', page.getByRole('dialog', { name: 'Удалить доску?' })).click()
  await active(siblingNode)
  await page.locator('.focus-root.selected').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.board-focus').waitFor({ state: 'hidden' })

  await open('Схема света')
  await active('a')
  await open('Подробности')
  await active('c')
  await close('Подробности')
  await restore.waitFor()
  const freshState = await state()
  replacement = { ...freshState, rev: freshState.rev + 1, generation: 'other-library' }
  await refresh()
  await tabs.first().waitFor({ state: 'hidden' })
  assert.equal(await restore.count(), 0)
  // The replacement library must finish measuring the shelf after the
  // old board has unmounted, even when its last read was still in flight.
  await page.locator('.material').first().waitFor()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.equal(await page.locator('.work-area .react-flow').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PLACE TABS PASS')
} finally {
  await closeMcpClients()
  await browser?.close()
  await db.stop()
}
