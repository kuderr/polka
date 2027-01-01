import assert from 'node:assert/strict'
import { launchBrowser, dragTo } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'

const source = await start(await fresh())
const target = await start(await fresh())
let browser
const errors = []
const state = () => target.rpc('state')
async function until(test, why) {
  for (let i = 0; i < 85; i++) {
    const s = await state()
    if (test(s)) return s
    await wait(60)
  }
  throw Error(why)
}
async function send(db, op, data) {
  const zip = Buffer.isBuffer(data)
  const r = await fetch(db.base + '/api/share/' + op, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + db.key,
      'Content-Type': zip ? 'application/zip' : 'application/json',
    },
    body: zip ? data : JSON.stringify(data),
  })
  assert.ok(r.ok, op + ' ' + r.status)
  return op === 'export' ? Buffer.from(await r.arrayBuffer()) : r.json()
}
try {
  await source.rpc('previews', { done: false })
  await target.rpc('previews', { done: false })
  const { ids } = await source.rpc('add', {
    items: [
      { title: 'Цвет', body: 'Дальний план' },
      { title: 'Туман', body: 'Уменьшить контраст' },
    ],
  })
  const card = (id, item, x) => ({ id, kind: 'card', item, x, y: 0, w: 224, h: 155 })
  const scene = {
    nodes: [{ ...card('one', ids[0], 0), done: true }, card('two', ids[1], 325)],
    edges: [{ id: 'path', from: 'one', to: 'two', start: 'r', end: 'l', text: 'Оттенки' }],
  }
  const b = await source.rpc('saveBoard', { name: 'Разбор', scene })
  const startState = await source.rpc('state')
  const selection = {
    name: 'Пример',
    boards: [b],
    generation: startState.generation ?? startState.identity,
    includeProgress: true,
  }
  const { digest } = await send(source, 'preview', selection)
  const pack = await send(source, 'export', { ...selection, digest })
  const plan = await send(target, 'inspect', pack)
  await send(target, 'import?digest=' + plan.digest, pack)
  const project = (await target.rpc('folder', { name: 'Курс' })).id
  const nested = (await target.rpc('folder', { name: 'Занятие', folder: project })).id
  const initial = await state()
  const origin = initial.folders.find((f) => f.name === 'Пример')
  const id = initial.boards[0].id
  const read = () => target.rpc('board', { id })
  const original = await read()
  assert.equal(original.scope, origin.id)
  assert.ok(initial.treeMoves)
  assert.equal(original.scene.nodes.filter((n) => n.done).length, 1)
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1270, height: 840 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.message + ' ' + e.stack))
  await page.addInitScript(() => localStorage.setItem('polka.language', 'ru'))
  await page.goto(target.url)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const item = (name) => page.getByRole('menuitem', { name, exact: true })
  const sidebar = page.locator('.drawer')
  const folder = (name) => sidebar.locator('.tree-folder .tree-target').filter({ hasText: name })
  const row = sidebar.locator('.tree-board .tree-target').filter({ hasText: 'Разбор' })
  const selected = sidebar.locator('.tree-board [aria-current=page]').filter({ hasText: 'Разбор' })
  const opened = page.locator('.react-flow__node').first()
  const at = (scope) =>
    until((s) => s.boards.find((b) => b.id === id)?.scope === scope, 'Board did not move to ' + scope)
  await button('Раскрыть Пример', sidebar).click()
  await row.waitFor()
  // A MIME type and an ID from another tab never authorize a move.
  await folder('Курс').evaluate((el, id) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('application/x-polka-tree', String(id))
    dataTransfer.setData('text/plain', 'This is not a note')
    for (const type of ['dragover', 'drop'])
      el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
  }, id)
  assert.deepEqual((await state()).items, initial.items)
  assert.equal((await read()).scope, origin.id)
  await dragTo(row, folder('Курс'))
  await at(project)
  await folder('Занятие').waitFor()
  assert.equal(await selected.count(), 0)
  await row.click()
  await selected.waitFor()
  await opened.waitFor()
  await dragTo(row, folder('Занятие'))
  await at(nested)
  await selected.waitFor()
  await opened.waitFor()
  assert.equal(await sidebar.locator('.tree-over,.tree-dragging').count(), 0)
  assert.deepEqual((await read()).scene, original.scene)
  // Removing the imported container sends root materials to the Inbox.
  // The moved board keeps its identity, references, wires and progress.
  await folder('Пример').click({ button: 'right' })
  await item('Удалить папку').press('Enter')
  await button('Удалить', page.getByRole('dialog', { name: 'Удалить папку?' })).click()
  const kept = await until(
    (s) => !s.folders.some((f) => f.id === origin.id),
    'Source project was not deleted'
  )
  assert.deepEqual(
    kept.items.map((i) => i.id),
    initial.items.map((i) => i.id)
  )
  assert.ok(kept.items.every((i) => i.folder === 0 && !i.trashed))
  assert.deepEqual((await read()).scene, original.scene)
  await selected.waitFor()
  await opened.waitFor()

  // A parent cannot become its own descendant.
  await dragTo(folder('Курс'), folder('Занятие'))
  assert.equal((await state()).folders.find((f) => f.id === project).parent, 0)
  await dragTo(folder('Занятие'), button('Проекты', sidebar))
  await until((s) => s.folders.find((f) => f.id === nested).parent === 0, 'Promote subfolder to root')
  await dragTo(folder('Занятие'), folder('Курс'))
  await until((s) => s.folders.find((f) => f.id === nested).parent === project, 'Nest a project')
  await selected.waitFor()
  // The same action is reachable by keyboard without dragging.
  await row.focus()
  await page.keyboard.press('Shift+F10')
  await item('Переместить').press('Enter')
  const picker = page.getByRole('dialog', { name: 'Переместить', exact: true })
  assert.ok(await button('Занятие', picker).isDisabled())
  await button('Входящие', picker).press('Enter')
  await picker.waitFor({ state: 'hidden' })
  await at(-1)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('polka.place'))?.type === 'inbox')
  await selected.waitFor()
  await opened.waitFor()
  await button('Действия с доской').click()
  await item('Переместить').press('Enter')
  await button('Все материалы', picker).press('Enter')
  await picker.waitFor({ state: 'hidden' })
  await at(0)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('polka.place'))?.type === 'all')
  await selected.waitFor()
  await opened.waitFor()
  await page.reload()
  await selected.waitFor()
  await opened.waitFor()
  assert.equal((await read()).scope, 0)
  assert.deepEqual((await read()).scene, original.scene)
  assert.deepEqual(errors, [])
  console.log(
    'Tree moves passed · .polka import, active and inactive boards, project removal, references, folders, cycles, keyboard, reload'
  )
} finally {
  await browser?.close()
  await target.stop()
  await source.stop()
}
