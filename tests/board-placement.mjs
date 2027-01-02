import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start, wait } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const db = await start(await fresh())
const errors = []
let browser
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const item = (parent, name) => parent.getByRole('menuitem', { name, exact: true })
const state = () => db.rpc('state')
const read = (id) => db.rpc('board', { id })
async function until(id, check) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const file = await read(id)
    if (check(file)) return file
    await wait(50)
  }
  throw Error('Board change did not arrive')
}

async function open(active = 0) {
  const page = await browser.newPage({
    locale: 'ru-RU',
    hasTouch: true,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 820 },
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(9000)
  await page.addInitScript(
    ([identity, id]) => {
      localStorage.setItem('polka.sidebar', '0')
      if (id) localStorage.setItem('polka.board.' + identity + '.0', String(id))
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: async () => '', writeText: async () => {} },
      })
    },
    [(await state()).identity, active]
  )
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  await page.goto(await db.link())
  await page
    .locator(active ? '.work-area' : '.material')
    .first()
    .waitFor()
  return page
}

async function editNote(page, text) {
  await page.locator('.node-note').first().dblclick()
  const editor = page.getByLabel('Текст на доске')
  await editor.fill(text)
  await editor.press('ControlOrMeta+Enter')
}

try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 3 })
  const folder = async (name, folder = 0) => (await db.rpc('folder', { name, folder })).id
  const master = await folder('Мастерская')
  const nested = await folder('Свет', master)
  const archive = await folder('Архив')
  const cover = (await readFile(path.join(dir, 'public/examples/forest.jpg'))).toString('base64')
  const [a, b] = (
    await db.rpc('add', {
      folder: master,
      items: [
        { title: 'Этюд утра', body: 'Свет в окне' },
        { title: 'Этюд леса', url: 'https://example.org/forest', screenshot: cover },
      ],
    })
  ).ids
  const [c] = (await db.rpc('add', { folder: archive, items: [{ title: 'Этюд реки', body: 'Отражение' }] }))
    .ids
  const sources = (await state()).items
  const makeBoard = async (scope, name, extra = []) =>
    (
      await db.rpc('saveBoard', {
        name,
        scope,
        scene: {
          nodes: [
            { id: 'idea', kind: 'note', text: 'Тени', x: -100, y: 80, w: 200, h: 140, tone: 'blue' },
            ...extra,
          ],
          edges: extra.length ? [{ id: 'wire', from: 'idea', to: 'reference', text: 'Проверить' }] : [],
        },
      })
    ).id
  const destination = await makeBoard(nested, 'Палитра', [
    { id: 'reference', kind: 'card', item: a, done: true, x: 300, y: 70, w: 236, h: 202 },
    { id: 'copy', kind: 'note', text: 'Тени', x: 300, y: 450, w: 200, h: 140, tone: 'blue' },
  ])
  const other = await makeBoard(archive, 'Палитра')
  const shared = await makeBoard(0, 'Коллаж')
  const baseline = await read(destination)
  const unrelated = await read(other)
  const before = await state()
  const generation = before.generation ?? before.identity
  browser = await launchBrowser()
  const page = await open()
  const shelf = page.locator('.quick-search input')
  const dialog = page.locator('.board-placement[data-state=open]')
  const filter = dialog.getByLabel('Найти доску', { exact: true })
  const row = (id) => dialog.locator('[data-board-id="' + id + '"] .tree-target')
  const toast = page.locator('[data-sonner-toast].placement-result:not([data-removed=true])').first()
  const selection = button(page.locator('.shelf-selection'), 'На доску')
  const card = (id) => page.locator('[data-itemid="' + id + '"]')
  const body = (id) => card(id).locator('.material-body')
  const more = (id) => card(id).locator('[aria-haspopup=menu]')
  const chosen = () =>
    page.locator('.material.selected').evaluateAll((els) => els.map((el) => Number(el.dataset.itemid)))
  const press = (key) => page.keyboard.press(key)
  async function single(id) {
    await more(id).click()
    await item(page, 'На доску').click()
    await filter.waitFor()
  }
  async function focused(locator) {
    await locator.evaluate(
      (el) =>
        new Promise((resolve, reject) => {
          let count = 0
          const check = () => {
            if (document.activeElement === el) resolve()
            else if (++count < 100) requestAnimationFrame(check)
            else reject(Error('Lost focus to ' + document.activeElement?.outerHTML.slice(0, 170)))
          }
          check()
        })
    )
  }
  await button(page.locator('.app-header'), 'Поиск').click()
  await shelf.fill('этюд')
  await body(a).waitFor()
  await body(a).focus()
  await press('Shift+b')
  assert.equal(await page.locator('.work-area').count(), 0)
  assert.equal(await button(page, 'Доска').count(), 0)
  await press('Shift+F10')
  await item(page, 'На доску').focus()
  await press('Enter')
  await focused(filter)
  assert.equal(await item(dialog, 'Палитра').count(), 2)
  assert.equal(await row(destination).getAttribute('aria-description'), 'Мастерская › Свет')
  assert.equal(await row(other).getAttribute('aria-description'), 'Архив')
  await filter.fill('пал маст')
  await filter.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await focused(filter)
  await press('Enter')
  await focused(row(destination))
  await row(destination).dispatchEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true })
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await focused(body(a))
  assert.equal(await shelf.inputValue(), 'этюд')
  assert.equal((await state()).rev, before.rev)

  // Reverse the click order. Preserve existing layout, progress and both
  // same-text notes, even though only two of the three references are new.
  for (const id of [a, b, c]) {
    await body(id).focus()
    await press('Space')
  }
  const order = await chosen()
  assert.deepEqual(order, [c, b, a])
  await selection.click()
  await filter.fill('пал свет')
  await press('Enter')
  await focused(row(destination))
  await press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await focused(selection)
  assert.deepEqual(await chosen(), order)
  assert.equal(await shelf.inputValue(), 'этюд')
  await toast.getByText('Добавлено 2 · Уже было 1').waitFor()
  const placed = await read(destination)
  assert.deepEqual(placed.scene.nodes.slice(0, 3), baseline.scene.nodes)
  assert.deepEqual(placed.scene.edges, baseline.scene.edges)
  assert.deepEqual(
    placed.scene.nodes.slice(3).map((n) => n.item),
    [c, b]
  )
  assert.ok(placed.scene.nodes.slice(3).every((n) => n.x > 536))
  assert.notEqual(placed.scene.nodes.at(-1).h, 202)
  assert.deepEqual(await read(other), unrelated)
  assert.deepEqual((await state()).items, sources)
  const { call, send } = await connectToMcp(db, { access: 'read_write' })
  await inspectTools(send, 3)
  const overview = await call('library_overview')
  assert.equal(overview.generation, generation)
  assert.deepEqual(
    (await call('search_materials', { query: 'этюд' })).items.map((i) => i.id),
    order
  )
  const seen = await call('read_board', { id: destination, generation, expected_version: placed.version })
  assert.deepEqual(
    seen.blocks.filter((n) => n.item).map((n) => n.item),
    [a, c, b]
  )
  await button(toast, 'Отменить').click()
  const reverted = await until(destination, (file) => file.version > placed.version)
  assert.deepEqual(reverted.scene, baseline.scene)
  await focused(selection)
  assert.deepEqual(await chosen(), order)

  // Narrow, dark and touch. A named board receives the whole selection in
  // one transaction. Undo leaves the new empty destination available.
  await page.setViewportSize({ width: 360, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await selection.tap()
  assert.equal(await dialog.locator('[data-group=recent] .tree-target').textContent(), 'Палитра')
  await filter.fill('Туман')
  await item(dialog, 'Новая доска').tap()
  const name = dialog.getByLabel('Название доски', { exact: true })
  assert.equal(await name.inputValue(), 'Туман')
  await name.fill('Туман на воде')
  await dialog.getByRole('combobox').tap()
  await page.getByRole('option', { name: 'Входящие', exact: true }).tap()
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await button(dialog, 'Создать и добавить').tap()
  await dialog.waitFor({ state: 'hidden' })
  await focused(selection)
  const created = (await state()).boards.find((b) => b.name === 'Туман на воде')
  assert.equal(created.scope, -1)
  assert.deepEqual(
    (await read(created.id)).scene.nodes.map((n) => n.item),
    order
  )
  await press('ControlOrMeta+z')
  await until(created.id, (file) => file.scene.nodes.length === 0)
  assert.deepEqual(await chosen(), order)
  await press('Escape')
  await selection.waitFor({ state: 'hidden' })

  // Hold a real read or write while another client acts. Escape during a
  // slow read must not allow the delayed response to trigger a write.
  let blocked
  let offline = false
  let noWatch = false
  let noRead = false
  let noUndo = false
  const writes = []
  await page.route('**/api/rpc', async (route) => {
    const data = route.request().postDataJSON()
    if (offline && data.op === 'saveBoard') return route.abort()
    if (data.op === 'placeBoardCards') writes.push(data)
    if (
      (noWatch && data.op === 'watch') ||
      (noRead && data.op === 'state') ||
      (noUndo && data.op === 'placeBoardCards' && data.mode === 'undo')
    )
      return route.abort()
    if (blocked?.op === data.op) {
      const current = blocked
      current.entered.resolve()
      await current.release.promise
    }
    await route.continue().catch(() => {})
  })
  function pause(op) {
    const task = { op, entered: Promise.withResolvers(), release: Promise.withResolvers() }
    blocked = task
    return {
      started: () =>
        Promise.race([
          task.entered.promise,
          new Promise((_, reject) => {
            setTimeout(() => reject(Error('Missing ' + op)), 7000).unref()
          }),
        ]),
      resume: () => {
        blocked = undefined
        task.release.resolve()
      },
    }
  }
  await single(b)
  const slow = pause('board')
  await row(shared).tap()
  await slow.started()
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  slow.resume()
  await focused(more(b))
  await single(b)
  const deleting = pause('board')
  await row(other).tap()
  await deleting.started()
  await db.rpc('trashBoard', { id: other, generation, version: unrelated.version })
  deleting.resume()
  await dialog.getByRole('alert').waitFor()
  await row(other).waitFor({ state: 'detached' })
  assert.equal(writes.length, 0)
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1280, height: 820 })

  const second = await open(shared)
  await single(b)
  const stale = pause('placeBoardCards')
  await row(shared).click()
  await stale.started()
  await editNote(second, 'Изменено в другом окне')
  const changed = await until(shared, (file) => file.scene.nodes[0].text === 'Изменено в другом окне')
  stale.resume()
  await dialog.getByRole('alert').filter({ hasText: 'Доска изменилась в другом окне' }).waitFor()
  assert.deepEqual(await read(shared), changed)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].scene.nodes.length, 1)
  assert.equal(writes[0].generation, generation)
  await row(shared).click()
  await dialog.waitFor({ state: 'hidden' })
  await focused(more(b))
  const latest = await read(shared)
  assert.equal(latest.scene.nodes[0].text, 'Изменено в другом окне')
  assert.equal(latest.scene.nodes[1].item, b)
  await second.locator('.node-card').waitFor()

  const add = {
    generation,
    id: shared,
    expected_version: latest.version,
    operations: [
      { op: 'add_node', node: { id: 'agent', kind: 'card', item: c, x: 750, y: 80, w: 236, h: 202 } },
    ],
  }
  await call('patch_board', { ...add, dry_run: true })
  assert.deepEqual(await read(shared), latest)
  const updated = await call('patch_board', add)
  await button(toast, 'Отменить').click()
  await page.getByText('Доска изменилась в другом окне', { exact: true }).first().waitFor()
  assert.equal((await read(shared)).version, updated.version)
  await second.locator('.node-card[data-id=agent]').waitFor()
  await second.close()

  // Choosing an existing reference is a read. Show is the only explicit
  // navigation and must arrive at the exact block written by the agent.
  await single(c)
  await row(shared).click()
  await dialog.waitFor({ state: 'hidden' })
  await toast.getByText('Уже на доске «Коллаж»').waitFor()
  assert.equal(await button(toast, 'Отменить').count(), 0)
  assert.equal((await read(shared)).version, updated.version)
  await button(toast, 'Показать').click()
  await page.locator('.react-flow__node.selected[data-id=agent]:focus').waitFor()

  // Closing search can reopen the same editor before Show is clicked.
  await press('ControlOrMeta+k')
  await shelf.fill('этюд')
  await single(c)
  await row(shared).click()
  await dialog.waitFor({ state: 'hidden' })
  await button(page, 'Закрыть поиск').click()
  await button(page, 'Вместить доску').click()
  await page.locator('.node-note').first().click()
  await page.locator('.react-flow__node.selected[data-id=idea]').waitFor()
  await toast.getByText('Уже на доске «Коллаж»').waitFor()
  await button(toast, 'Показать').click()
  await page.locator('.react-flow__node.selected[data-id=agent]:focus').waitFor()

  offline = true
  await button(page, 'Вместить доску').click()
  await editNote(page, 'Локальные правки')
  await page.locator('.board-conflict').waitFor()
  await press('ControlOrMeta+k')
  await shelf.fill('этюд')
  await body(a).waitFor()
  await single(a)
  await row(shared).click()
  await dialog.getByText('Сначала сохрани правки на этой доске.').waitFor()
  assert.equal((await read(shared)).version, updated.version)
  assert.ok(
    await page.evaluate(() =>
      Object.keys(localStorage).some(
        (k) => k.startsWith('polka.draft.') && localStorage.getItem(k)?.includes('Локальные правки')
      )
    )
  )
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  offline = false
  await button(page, 'Закрыть поиск').click()
  await until(shared, (file) => file.scene.nodes[0].text === 'Локальные правки')
  assert.deepEqual((await state()).items, sources)

  // The committed version can be newer than the catalog. A failed refresh
  // followed by a failed undo still permits retrying that exact inverse.
  noWatch = true
  async function reloadSearch(query = 'этюд') {
    await page.reload()
    await page.locator('.work-area').waitFor()
    await press('ControlOrMeta+k')
    await shelf.fill(query)
    await page.locator('.material').first().waitFor()
  }
  await reloadSearch()
  await single(b)
  noRead = true
  await row(destination).click()
  await dialog.waitFor({ state: 'hidden' })
  const saved = await read(destination)
  assert.equal(saved.scene.nodes.at(-1).item, b)
  noRead = false
  noUndo = true
  await button(toast, 'Отменить').click()
  await page
    .locator('[data-sonner-toast]')
    .filter({ hasText: 'Не удалось связаться с Polka' })
    .first()
    .waitFor()
  assert.equal(writes.at(-1).mode, 'undo')
  assert.equal(writes.at(-1).version, saved.version)
  noUndo = false
  await button(toast, 'Отменить').click()
  assert.deepEqual((await until(destination, (file) => file.version > saved.version)).scene, baseline.scene)
  await single(a)
  await filter.fill('Сумерки')
  await item(dialog, 'Новая доска').click()
  noRead = true
  await button(dialog, 'Создать и добавить').click()
  await dialog.waitFor({ state: 'hidden' })
  const newest = (await state()).boards.find((b) => b.name === 'Сумерки')
  noRead = false
  await button(toast, 'Отменить').click()
  await until(newest.id, (file) => file.scene.nodes.length === 0)

  // Removing a source already on the destination is not a board edit.
  // Guard both the no-op and the partial-overlap write.
  for (const partial of [false, true]) {
    await reloadSearch()
    if (partial) {
      for (const id of [b, a]) {
        await body(id).focus()
        await press('Space')
      }
      await selection.click()
    } else await single(a)
    const pending = pause(partial ? 'placeBoardCards' : 'board')
    const before = await read(destination)
    const count = writes.length
    await row(destination).click()
    await pending.started()
    await db.rpc('trash', { ids: [a], trashed: true })
    pending.resume()
    await dialog.getByRole('alert').filter({ hasText: 'Материал недоступен' }).waitFor()
    assert.equal(writes.length, count + Number(partial))
    if (partial) assert.deepEqual(writes.at(-1).ids, [b, a])
    assert.deepEqual(await read(destination), before)
    await press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    if (!partial) await focused(shelf)
    await db.rpc('trash', { ids: [a], trashed: false })
  }

  // Both the shelf and a long open passage keep their own scroll position.
  const passage = 'Сравнить витражи утром и вечером.\n\n'.repeat(100)
  await db.rpc('add', {
    items: Array.from({ length: 60 }, (_, i) => ({ title: 'Витраж ' + (i + 1), body: passage })),
  })
  await reloadSearch('витраж')
  await page.waitForFunction(() => document.documentElement.scrollHeight > 1700)
  await page.evaluate(() => window.scrollTo(0, 900))
  const visible = await page.waitForFunction(() => {
    for (const card of document.querySelectorAll('.material')) {
      const top = card.getBoundingClientRect().top
      if (top > 140 && top < 510) return Number(card.dataset.itemid)
    }
  })
  const current = await visible.jsonValue()
  await body(current).focus()
  const y = await page.evaluate(() => window.scrollY)
  assert.ok(y > 0)
  await press('Enter')
  const detail = page.locator('.card-dialog[data-state=open]')
  const ellipsis = detail.locator('.detail-foot [aria-haspopup=menu]')
  const pane = detail.locator('.detail-pane:has(.detail-main) > [data-slot=scroll-area-viewport]')
  await pane.locator('mark[data-active]').first().waitFor()
  const scroll = await pane.evaluate((el) => {
    el.scrollTop = 500
    return el.scrollTop
  })
  assert.ok(scroll > 0)
  // Reflow after a non-wheel scroll must not reveal the first match again.
  // WebKit may compensate for the changing 5vh padding by anchoring a
  // visible line. Check that the same passage stays at the reading edge.
  const readingLine = () =>
    pane.evaluate((el) => {
      const top = el.getBoundingClientRect().top
      return [...el.querySelectorAll('mark')].findIndex((mark) => mark.getBoundingClientRect().top >= top)
    })
  const line = await readingLine()
  assert.ok(line > 0)
  for (const height of [760, 820]) {
    await page.setViewportSize({ width: 1280, height })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    assert.equal(await readingLine(), line)
  }
  const beforeMenu = await pane.evaluate((el) => el.scrollTop)
  async function fromDetail() {
    await ellipsis.click()
    await item(page, 'На доску').click()
    await focused(filter)
  }
  await fromDetail()
  await press('Escape')
  await focused(ellipsis)
  await fromDetail()
  await row(destination).click()
  await focused(ellipsis)
  assert.equal(await pane.evaluate((el) => el.scrollTop), beforeMenu)
  assert.equal((await read(destination)).scene.nodes.at(-1).item, current)
  await button(detail, 'Отменить').click()
  await button(detail, 'Показать').waitFor({ state: 'hidden' })
  assert.deepEqual((await read(destination)).scene, baseline.scene)
  await press('Escape')
  await focused(body(current))
  assert.equal(await shelf.inputValue(), 'витраж')
  assert.equal(await page.evaluate(() => window.scrollY), y)
  await single(current)
  await row(destination).click()
  await focused(more(current))
  assert.equal(await page.evaluate(() => window.scrollY), y)
  await body(current).click()
  await fromDetail()
  await row(destination).click()
  await button(detail, 'Показать').click()
  const anchor = (await read(destination)).scene.nodes.at(-1).id
  await page.locator('.react-flow__node.selected[data-id="' + anchor + '"]:focus').waitFor()

  // An older server still has Board view but cannot safely place references
  // from search. Never fall back to a blind saveBoard or to opening a board.
  await page.route('**/api/rpc', async (route) => {
    if (route.request().postDataJSON().op !== 'state') return route.fallback()
    const response = await route.fetch()
    const json = await response.json()
    delete json.boardPlacement
    await route.fulfill({ response, json })
  })
  await reloadSearch()
  await more(a).click()
  await item(page, 'Переместить').waitFor()
  assert.equal(await item(page, 'На доску').count(), 0)
  await press('Escape')
  await body(a).focus()
  await press('Space')
  await page.locator('.shelf-selection').waitFor()
  assert.equal(await selection.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'BOARD PLACEMENT PASS · search, paths, keyboard, touch, new board, partial overlap, undo, two windows, draft, MCP and exact Show'
  )
} finally {
  await browser?.close()
  await closeMcpClients()
  await db.stop()
}
