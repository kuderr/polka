import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, result, start, wait } from './fixture.mjs'

const root = await fresh()
let db = await start(root)
let browser
const errors = []
const legacy = process.env.POLKA_HISTORY_LEGACY_TARGET
const previews = process.argv.includes('--preview')
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const live = (id = 1) => db.rpc('board', { id })
const state = () => db.rpc('state')
const label = 'Перед закатом'
let generation
let oldWriter
async function open(lang = 'ru', width = 1280) {
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: width === 360 ? 'dark' : 'light',
    reducedMotion: 'reduce',
    viewport: { width, height: width === 360 ? 720 : 840 },
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.addInitScript(
    ([lang, identity]) => {
      localStorage.setItem('polka.language', lang)
      localStorage.setItem('polka.board.' + identity + '.0', '1')
      Object.defineProperty(navigator, 'clipboard', {
        value: { readText: async () => '', writeText: async () => {} },
        configurable: true,
      })
    },
    [lang, (await state()).identity]
  )
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort('blockedbyclient'))
  await page.goto(await db.link())
  await page.locator('.react-flow__node').first().waitFor()
  return page
}
async function history(page, lang = 'ru') {
  const dict =
    lang === 'ru' ? {} : JSON.parse(await readFile(path.join(dir, 'src', 'locales', lang + '.json'), 'utf8'))
  const tr = (key) => dict[key] || key
  await button(page, tr('Действия с доской')).click()
  const item = page.getByRole('menuitem', { name: tr('История доски'), exact: true })
  await item.focus()
  await page.keyboard.press('Enter')
  const dlg = page.getByRole('dialog', { name: tr('История доски'), exact: true })
  await dlg.locator('.history-sketch').waitFor()
  return dlg
}
const pick = (dlg, title = label) => dlg.locator('.history-point').filter({ hasText: title }).first().click()
async function saved(test) {
  for (let i = 0; i < 80; i++) {
    const file = await live()
    if (test(file.scene)) return file
    await wait(60)
  }
  throw Error('Board change did not arrive')
}
const shot = async (page, name) => {
  if (previews) await page.screenshot({ path: path.join(result, 'history-' + name + '.png') })
}
function checkFit(dlg) {
  return dlg.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return (
      r.left >= 0 &&
      r.right <= innerWidth + 1 &&
      r.top >= 0 &&
      r.bottom <= innerHeight + 1 &&
      [
        el,
        ...el.querySelectorAll(
          '.history-layout,.history-graph,.history-side,.history-body,.history-form,.history-detail,.history-actions,.history-caption,.history-summary'
        ),
      ].every((node) => node.scrollWidth <= node.clientWidth + 1)
    )
  })
}
try {
  await db.rpc('previews', { done: false })
  const lib = await state()
  generation = lib.generation ?? lib.identity
  assert.ok(lib.boardHistory)
  const { ids } = await db.rpc('add', {
    items: [
      { title: 'Лес на закате', body: 'Вчерашняя подпись' },
      { title: 'Мягкий свет', body: 'Сосед' },
      { title: 'Туман', body: 'Скрытый текст' },
      { title: 'Стираем', body: 'Безвозвратная запись' },
    ],
  })
  const card = (id, item, x, y) => ({ id, kind: 'card', x, y, item, w: 210, h: 146 })
  const note = (id, text, x, y) => ({ id, kind: 'note', text, x, y, w: 205, h: 120, tone: 'yellow' })
  const edge = (from, to, text) => ({ id: from + to, from, to, text, start: 'r', end: 'l' })
  await db.rpc('saveBoard', {
    name: 'Свет',
    scope: 0,
    generation,
    board_format: 4,
    scene: {
      nodes: [
        { ...card('a', ids[0], 0, 0), done: true },
        card('b', ids[1], 340, 0),
        note('c', 'Дальний план', 670, 0),
        card('d', ids[2], 340, 244),
        card('e', ids[3], 670, 244),
      ],
      edges: [edge('a', 'b', 'Цвет'), edge('a', 'c', 'Дальний план')],
    },
  })
  browser = await launchBrowser()
  let page = await open()
  const first = await live()
  await page.locator('.node-card[data-id="a"]').click()
  await page.keyboard.press('f')
  await page.locator('.board-focus').waitFor()
  const camera = page.locator('.react-flow__viewport')
  const transform = await camera.evaluate((el) => el.style.transform)
  let dlg = await history(page)
  assert.ok(await checkFit(dlg))
  assert.equal(await dlg.locator('.history-block > small').count(), 0)
  assert.equal(await dlg.locator('.history-choices button').first().getAttribute('title'), 'Лес на закате')
  await page.keyboard.press('Escape')
  await dlg.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Действия с доской')
  assert.equal(await camera.evaluate((el) => el.style.transform), transform)
  await page.locator('.board-focus').waitFor()
  assert.deepEqual(await live(), first)
  dlg = await history(page)
  await button(dlg, 'Назвать версию').click()
  await dlg.getByLabel('Название', { exact: true }).fill(label)
  await button(dlg, 'Сохранить').click()
  await dlg.locator('.history-point').filter({ hasText: label }).waitFor()
  await page.close()
  await db.stop()
  // Run the previous Polka binary when available. It must still be able to
  // save, purge an item and leave the named point valid for this reader.
  if (legacy) {
    const target = process.env.CARGO_TARGET_DIR
    process.env.CARGO_TARGET_DIR = legacy
    oldWriter = (await import('./fixture.mjs?board-history-legacy')).start
    if (target) process.env.CARGO_TARGET_DIR = target
    else delete process.env.CARGO_TARGET_DIR
    db = await oldWriter(root)
    assert.equal((await state()).boardHistory, undefined)
  } else db = await start(root)
  const current = await live()
  const b = { ...current.scene.nodes[1], id: 'b2', x: 562, done: true }
  await db.rpc('saveBoard', {
    ...current,
    board_format: 4,
    generation,
    scene: { nodes: [b, note('today', 'Сегодня', 90, 250)], edges: [] },
  })
  await db.rpc('edit', { id: ids[0], title: 'Лес на закате', body: 'Сегодняшняя подпись', generation })
  await db.rpc('trash', { ids: [ids[2], ids[3]], trashed: true })
  await db.rpc('purge', { ids: [ids[3]] })
  await db.stop()
  db = await start(root)
  page = await open()
  const before = await live()
  dlg = await history(page)
  await pick(dlg)
  await dlg.locator('.history-text').waitFor()
  assert.ok(await checkFit(dlg))
  await shot(page, 'preview')
  assert.equal(await dlg.locator('.history-caption span').innerText(), label)
  assert.equal(await dlg.locator('.history-block > small').innerText(), 'Убран с доски')
  const contents = await dlg.innerText()
  for (const phrase of ['Вчерашняя подпись', 'Сегодняшняя подпись', 'Недоступные связи · Дальний план'])
    assert.ok(contents.includes(phrase), phrase)
  for (const phrase of ['Туман', 'Скрытый текст', 'Стираем', 'Безвозвратная запись'])
    assert.ok(!contents.includes(phrase), phrase)
  assert.deepEqual(await live(), before)
  for (const escape of [true, false]) {
    await button(dlg, 'Восстановить доску').click()
    const cancel = button(dlg, 'Отмена')
    assert.ok(await cancel.evaluate((el) => document.activeElement === el))
    if (escape) await page.keyboard.press('Escape')
    else await cancel.click()
    const selected = dlg.locator('.history-point[aria-pressed=true]').filter({ hasText: label })
    assert.ok(await selected.evaluate((el) => document.activeElement === el))
    assert.deepEqual(await live(), before)
  }
  await button(dlg, 'Сохранить прежний текст отдельной карточкой').click()
  await page.getByText('Прежний текст сохранён на полке', { exact: true }).waitFor()
  const items = (await state()).items
  assert.ok(items.some((i) => i.id !== ids[0] && i.body === 'Вчерашняя подпись'))
  assert.equal(items.find((i) => i.id === ids[0]).body, 'Сегодняшняя подпись')
  await button(dlg, 'Вернуть на доску').click()
  await dlg.waitFor({ state: 'hidden' })
  const restored = await saved((s) => s.nodes.some((n) => n.id === 'a'))
  assert.deepEqual(restored.scene.nodes.slice(0, 2), before.scene.nodes)
  assert.deepEqual(
    restored.scene.edges.map((w) => [w.from, w.to]),
    [['a', 'b2']]
  )
  assert.equal(restored.scene.nodes[2].done, true)
  await page.locator('.node-card[data-id="a"]').waitFor()
  dlg = await history(page)
  await pick(dlg)
  await dlg.locator('.history-choices button').filter({ hasText: 'Мягкий свет' }).click()
  assert.equal(await dlg.locator('.history-block > small').innerText(), 'Блок перемещён')
  assert.deepEqual(await dlg.locator('.history-mark').allInnerTexts(), ['Без отметки', 'Готово'])
  await button(dlg, 'Вернуть прежнюю позицию').click()
  await dlg.waitFor({ state: 'hidden' })
  const moved = await saved((s) => s.nodes[0].x === 340)
  assert.equal(moved.scene.nodes.length, 3)
  assert.equal(moved.scene.nodes[0].id, 'b2')
  assert.equal(moved.scene.nodes[0].done, true)
  await page.locator('.node-card[data-id="b2"]').waitFor()
  dlg = await history(page)
  await pick(dlg)
  await dlg.locator('.history-choices button').filter({ hasText: 'Отметка изменилась' }).click()
  assert.equal(await dlg.locator('.history-block > small').count(), 0)
  assert.deepEqual(await dlg.locator('.history-mark').allInnerTexts(), ['Без отметки', 'Готово'])
  await shot(page, 'marks')
  await dlg.locator('.history-choices button').filter({ hasText: 'В корзине' }).click()
  await button(dlg, 'Восстановить из корзины').click()
  await dlg.locator('.history-choices button').filter({ hasText: 'Туман' }).waitFor()
  assert.equal((await state()).items.find((i) => i.id === ids[2]).trashed, 0)
  await button(dlg, 'Создать вариант').click()
  await dlg.getByLabel('Название', { exact: true }).fill('Вечерний свет')
  await dlg.getByRole('checkbox').click()
  await button(dlg.locator('form'), 'Создать вариант').click()
  await button(page, 'Выбрать доску · Вечерний свет').waitFor()
  const variant = await live(2)
  assert.equal(variant.scene.nodes.length, 4)
  assert.ok(variant.scene.nodes.every((n) => !n.done))
  assert.equal(variant.scene.nodes[0].item, ids[0])
  assert.deepEqual(await live(), moved)
  await page.locator('.node-card[data-id="a"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Сделать независимой', exact: true }).click()
  dlg = page.getByRole('dialog', { name: 'История доски' })
  await button(dlg.locator('form'), 'Сделать независимой').click()
  await dlg.waitFor({ state: 'hidden' })
  assert.notEqual((await live(2)).scene.nodes[0].item, ids[0])
  assert.deepEqual(await live(), moved)
  await page.close()
  // An independent card with the same title is a different material. A
  // placement and its inverse each make one recoverable version.
  const detached = await live(2)
  const addition = {
    generation,
    id: 2,
    ids: [ids[0]],
    scope: detached.scope,
    version: detached.version,
    scene: {
      nodes: [{ id: 'fromSearch', kind: 'card', item: ids[0], x: 1240, y: 120, w: 236, h: 202 }],
      edges: [],
    },
  }
  const placement = await db.rpc('placeBoardCards', { ...addition, mode: 'add' })
  const placed = await live(2)
  assert.deepEqual(placed.scene.nodes.slice(0, -1), detached.scene.nodes)
  const after = await db.rpc('placeBoardCards', { ...addition, mode: 'undo', version: placement.version })
  assert.deepEqual((await live(2)).scene, detached.scene)
  const snapshot = await db.rpc('boardSnapshot', {
    generation,
    id: 2,
    version: after.version,
    to_version: placement.version,
  })
  assert.deepEqual(snapshot.scene, placed.scene)
  assert.deepEqual(await live(), moved)
  page = await open()
  dlg = await history(page)
  await pick(dlg)
  await button(dlg, 'Восстановить доску').click()
  await button(dlg.locator('form'), 'Восстановить доску').click()
  await dlg.waitFor({ state: 'hidden' })
  const full = await saved((s) => s.nodes.length === 4)
  assert.deepEqual(full.scene.nodes, first.scene.nodes.slice(0, 4))
  assert.deepEqual(full.scene.edges, first.scene.edges)
  const request = { id: 1, version: full.version, generation }
  const points = await db.rpc('boardTimeline', request)
  assert.equal(points.points[0].version, moved.version)
  const back = await db.rpc('boardSnapshot', { ...request, to_version: moved.version })
  assert.deepEqual(back.scene, moved.scene)
  const denied = await fetch(db.base + '/api/rpc', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.clip, 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'boardTimeline', ...request }),
  })
  assert.ok([401, 403].includes(denied.status))
  await page.close()
  for (const lang of ['ru', 'en', 'es', 'pt-BR', 'de', 'fr', 'ja', 'zh-CN']) {
    page = await open(lang, 360)
    dlg = await history(page, lang)
    await pick(dlg)
    await dlg.locator('.history-text').waitFor()
    assert.ok(await checkFit(dlg), lang)
    await shot(page, lang + '-360')
    await dlg.locator('.history-actions button').last().click()
    await dlg.locator('form').waitFor()
    assert.ok(await checkFit(dlg), lang + ' form')
    await page.close()
  }
  assert.deepEqual(await live(), full)
  // Delay the old selection until the user has left it. Neither the old
  // card body nor an operation on it can reappear when the request finishes.
  page = await open()
  dlg = await history(page)
  let resume
  const pause = new Promise((resolve) => {
    resume = resolve
  })
  let signal
  const started = new Promise((resolve) => {
    signal = resolve
  })
  await page.route('**/api/rpc', async (route) => {
    const data = route.request().postDataJSON()
    if (data.op !== 'boardSnapshot' || !data.to_version) return route.continue()
    const response = await route.fetch()
    signal()
    await pause
    await route.fulfill({ response }).catch(() => {})
  })
  await pick(dlg)
  await Promise.race([
    started,
    new Promise((_, reject) => {
      setTimeout(() => reject(Error('History preview was never requested')), 12000).unref()
    }),
  ])
  await pick(dlg, 'Сейчас')
  await dlg.locator('.history-sketch').waitFor()
  resume()
  await wait(120)
  assert.equal(await dlg.locator('.history-text').count(), 0)
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('Вчерашняя подпись')), false)
  await page.keyboard.press('Escape')
  await dlg.waitFor({ state: 'hidden' })
  await button(page, 'Действия с доской').click()
  await page.getByRole('menuitem', { name: 'Создать копию', exact: true }).click()
  await button(page, 'Выбрать версию из истории').click()
  await dlg.waitFor()
  await page.close()
  assert.deepEqual(await live(), full)
  if (oldWriter) {
    await db.stop()
    db = await oldWriter(root)
    const trashed = await db.rpc('trashBoard', { id: 1, version: full.version, generation })
    await db.rpc('purgeBoard', { id: 1, version: trashed.version, generation })
    assert.equal((await state()).boards.length, 1)
    await db.stop()
    const { DatabaseSync } = await import('node:sqlite')
    const check = new DatabaseSync(path.join(root, 'polka.sqlite'), { readOnly: true })
    try {
      for (const table of ['board_history', 'board_points', 'board_point_text'])
        assert.equal(check.prepare('SELECT count(*) AS n FROM ' + table + ' WHERE board=1').get().n, 0)
      assert.equal(check.prepare('SELECT count(*) AS n FROM board_point_text WHERE item=?').get(ids[3]).n, 0)
      assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(), [])
    } finally {
      check.close()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Board history PASS · restart, Focus, restore block, text, Trash, variant, whole board, eight locales' +
      (legacy ? ', legacy writer' : '')
  )
} catch (error) {
  for (const page of browser?.contexts().flatMap((c) => c.pages()) ?? []) {
    await page.screenshot({ path: path.join(result, 'history-failure.png') }).catch(() => {})
  }
  console.error(errors)
  throw error
} finally {
  await browser?.close()
  await db.stop()
}
