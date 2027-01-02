import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, result, start } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 840 },
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
await page.addInitScript(() => {
  window.writes = []
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        if (window.denyClipboard) throw Error('Clipboard unavailable')
        window.writes.push(text)
      },
    },
  })
})
const B = (name, parent = page) => parent.getByRole('button', { name, exact: true })
const menu = (name) => page.getByRole('menuitem', { name, exact: true })
const dialog = page.getByRole('dialog')
const side = page.locator('.drawer')
const item = page.locator('.material').filter({ hasText: 'Exposure' })
const copy = 'Скопировать как Markdown'
const agent = 'Скопировать ID для агента'
const copies = 'Копирование и экспорт'
const more = 'Ещё действия'
const jump = 'Где используется'
const stateRevision = async () => (await db.rpc('state')).rev
let calls = 0
async function assertWrite(text) {
  await page.waitForFunction((count) => window.writes.length >= count, ++calls)
  const writes = await page.evaluate(() => window.writes)
  assert.equal(writes.length, calls)
  assert.equal(writes.at(-1), text)
}
async function fromCard(command) {
  await item.hover()
  await B('Действия · Exposure', item).click()
  if (command === agent || command === copy) await menu(copies).click()
  if (command === jump) await menu(more).click()
  await menu(command).click()
}
async function used() {
  await fromCard(jump)
  await dialog.getByText('Папка', { exact: true }).waitFor()
}
async function refusesReference() {
  const before = await stateRevision()
  await B('Ещё', dialog).click()
  await menu(copies).click()
  await menu(agent).click()
  const unavailable = page.getByText('Материал недоступен', { exact: true }).first()
  const outcome = await Promise.race([
    page.waitForFunction((count) => window.writes.length > count, calls).then(() => 'copied'),
    unavailable.waitFor().then(() => 'rejected'),
  ])
  assert.equal(outcome, 'rejected', 'An unverified anchor must not be copied')
  assert.equal(await page.evaluate(() => window.writes.length), calls)
  assert.equal(await stateRevision(), before, 'Reference validation must not write to the library')
  await unavailable.waitFor({ state: 'hidden' })
}
try {
  await db.rpc('previews', { done: false })
  const folder = (await db.rpc('folder', { name: 'Camera' })).id
  const other = (await db.rpc('folder', { name: 'Workshop' })).id
  const [a, b, c] = (
    await db.rpc('add', {
      folder,
      items: [
        { title: 'Exposure', url: 'https://example.test/exp', body: 'Private annotations from this card' },
        { title: 'Private note', body: 'Not part of a Markdown selection' },
        { title: 'Focus', url: 'https://example.test/near(2)' },
      ],
    })
  ).ids
  await db.rpc('addSteps', { plan: 1, ids: [b, a, c] })
  await db.rpc('done', { plan: 1, id: a, done: true })
  const node = (item, x) => ({ id: 'c' + item, kind: 'card', item, x, y: 100, w: 220, h: 200 })
  const scene = { nodes: [node(b, 30), node(a, 4200)], edges: [] }
  let board = await db.rpc('saveBoard', { scope: other, name: 'Parallel study', scene })
  const alternate = await db.rpc('saveBoard', {
    name: 'Other route',
    scene: { nodes: [{ ...node(a, 50), id: 'lesson-start' }], edges: [] },
  })
  await db.rpc('saveBoard', {
    scope: folder,
    name: 'Second sketch',
    scene: { nodes: [node(c, 200)], edges: [] },
  })
  const initial = await db.rpc('state')
  const library = initial.generation ?? initial.identity
  assert.match(library, /^[a-f0-9]{32}$/)
  const ref = (id) => `Polka · library_id=${library} · material_id=${id}`
  const exposure = '[Exposure](https://example.test/exp)'
  const focus = '[Focus](https://example.test/near%282%29)'
  const shelf = '- ' + focus + '\n- Private note\n- ' + exposure
  await page.goto(db.url)
  await B('Camera', side).click()
  await item.waitFor()
  await fromCard(copy)
  await assertWrite('- ' + exposure)
  await fromCard(agent)
  await assertWrite(ref(a))
  await page.evaluate(() => (window.denyClipboard = true))
  await fromCard(agent)
  const manual = dialog.getByRole('textbox', { name: 'Скопируй выделенный текст' })
  assert.equal(await manual.inputValue(), ref(a))
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.evaluate(() => (window.denyClipboard = false))
  assert.equal(await page.evaluate(() => window.writes.length), calls)
  const note = page.locator(`[data-itemid="${b}"] .material-body`)
  await note.press('Shift+F10')
  await menu(copies).press('ArrowRight')
  assert.equal(await menu('Скопировать ссылку на источник').count(), 0)
  await menu(agent).click()
  await assertWrite(ref(b))
  await B('Действия с папкой').click()
  await menu(copy).click()
  await assertWrite(shelf)
  await B('Exposure', item).click({ modifiers: ['ControlOrMeta'] })
  await page
    .locator('.material')
    .filter({ hasText: 'Focus' })
    .locator('.material-body')
    .click({ modifiers: ['ControlOrMeta'] })
  await page.keyboard.press('Shift+m')
  await assertWrite('- ' + focus + '\n- ' + exposure)
  const bar = page.locator('.shelf-selection')
  for (const width of [320, 360, 390, 681, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await B(copy, bar).waitFor()
    const { x, width: w } = await bar.boundingBox()
    assert.ok(x >= -1 && x + w <= width + 1, 'Selection off screen ' + width)
  }
  await B(copy, bar).click()
  await assertWrite('- ' + focus + '\n- ' + exposure)
  await B('Снять выделение', bar).click()
  await used()
  const room = dialog.getByRole('button', { name: /Parallel study/ })
  await room.waitFor()
  assert.equal(await dialog.locator('.reference-places button').count(), 4)
  assert.equal(await dialog.getByText('Second sketch').count(), 0)
  await page.screenshot({ path: path.join(result, 'references.png') })
  await dialog.getByRole('button', { name: /На сегодня/ }).click()
  await page.locator('.study-main h2').getByText('Exposure').waitFor()
  await B('Выбрать список').click()
  await menu(copy).click()
  await assertWrite('- [ ] Private note\n- [x] ' + exposure + '\n- [ ] ' + focus)
  await B('Карточка', page.locator('.study-main')).click()
  await B('Ещё', dialog).click()
  await menu(more).click()
  await menu(jump).click()
  await room.waitFor()
  await page.keyboard.press('Escape')
  await B('Ещё', dialog).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await B('Camera', side).click()
  // Following a reference from an open card closes both layers and retains
  // the exact board occurrence, even if the item is on several boards.
  await B('Exposure', item).press('Enter')
  await B('Ещё', dialog).click()
  await menu(more).click()
  await menu(jump).click()
  const target = page.locator('.react-flow__node.selected').filter({ hasText: 'Exposure' })
  await dialog.getByRole('button', { name: /Other route/ }).click()
  await dialog.waitFor({ state: 'hidden' })
  await target.click({ button: 'right' })
  await menu(agent).click()
  await assertWrite(ref(a) + ` · board_id=${alternate.id} · node_id=lesson-start`)
  await B('Camera', side).click()
  await used()
  await room.click()
  await target.waitFor()
  await page.waitForFunction(() => {
    const box = document.querySelector('.react-flow__node.selected')?.getBoundingClientRect()
    return box && box.left > 240 && box.right < innerWidth && box.top > 120 && box.bottom < innerHeight
  })
  const anchored = ref(a) + ` · board_id=${board.id} · node_id=c${a}`
  await target.click({ button: 'right' })
  await menu(agent).click()
  await assertWrite(anchored)
  await target.locator('.live-open').click()
  await B('Ещё', dialog).click()
  await menu(more).click()
  await menu(jump).click()
  await room.waitFor()
  await page.keyboard.press('Escape')
  await B('Ещё', dialog).click()
  await menu(copies).click()
  await menu(agent).click()
  await assertWrite(anchored)
  await B('Закрыть', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await db.rpc('state')).rev, initial.rev, 'Copy and navigation must be read only')

  // An open detail keeps its original board occurrence. A second client can
  // remove that node or reuse its ID for a different material before Copy.
  await target.locator('.live-open').click()
  const failBoardRead = (route) => {
    const data = route.request().postDataJSON()
    return data.op === 'board' && data.id === board.id ? route.abort('failed') : route.continue()
  }
  await page.route(db.base + '/api/rpc', failBoardRead)
  await refusesReference()
  await page.unroute(db.base + '/api/rpc', failBoardRead)
  for (const nodes of [[node(b, 30)], [node(b, 30), { ...node(c, 4200), id: 'c' + a }]]) {
    board = await db.rpc('saveBoard', {
      ...board,
      scope: other,
      name: 'Parallel study',
      scene: { nodes, edges: [] },
    })
    await refusesReference()
  }
  board = await db.rpc('saveBoard', { ...board, scope: other, name: 'Parallel study', scene })
  await B('Ещё', dialog).click()
  await menu(copies).click()
  await menu(agent).click()
  await assertWrite(anchored)
  await B('Закрыть', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  await B('Все материалы', side).click()
  await used()
  await room.waitFor()
  const rename = await db.rpc('renameBoard', { ...board, name: 'Reference A' })
  const refresh = async () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await refresh()
  const updated = dialog.getByRole('button', { name: /Reference A/ })
  await updated.waitFor()
  await db.rpc('deleteBoard', rename)
  await refresh()
  await updated.waitFor({ state: 'hidden' })
  assert.deepEqual((await db.rpc('usages', { id: a })).boards, [alternate.id])
  await db.rpc('deleteBoard', alternate)
  await refresh()
  await dialog.getByRole('button', { name: /Other route/ }).waitFor({ state: 'hidden' })
  assert.deepEqual((await db.rpc('usages', { id: a })).boards, [])
  await dialog.getByRole('button', { name: /Camera/ }).click()
  await page.getByRole('heading', { name: 'Camera' }).waitFor()
  await item.waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'SHARING PASS · Markdown, selection order, study progress, visible references, two board identities, stale anchors and failed reads refused, live update, navigation and board focus'
  )
} catch (err) {
  await page.screenshot({ path: path.join(result, 'sharing-error.png') })
  console.log((await page.locator('body').innerText()).slice(0, 800))
  throw err
} finally {
  await browser.close()
  await db.stop()
}
