import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'
import { start, fresh, wait, result } from './fixture.mjs'

const db = await start(await fresh())
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
const problems = []
async function open() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce' })
  page.on('pageerror', (err) => problems.push(err.message))
  page.setDefaultTimeout(4600)
  await page.goto(await db.link())
  await B('Доска', page).click()
  await page.locator('.node-note').first().waitFor()
  return page
}
const B = (name, parent) => parent.getByRole('button', { name, exact: true })
async function change(page, text) {
  await page.locator('.node-note').first().dblclick()
  const editor = page.getByLabel('Текст на доске')
  await editor.fill(text)
  await editor.press('Control+Enter')
}
async function check(id, fn) {
  for (let i = 0; i < 80; i++) {
    const file = await db.rpc('board', { id })
    if (fn(file.scene)) return file
    await wait(70)
  }
  throw Error('Timed out waiting for ' + id + ' ' + fn)
}
let a, b
try {
  await db.rpc('previews', { done: false })
  const card = (await db.rpc('add', { items: [{ title: 'Проверяемая карточка', body: 'Текст' }] })).ids[0]
  const { id } = await db.rpc('saveBoard', {
    name: 'Схема',
    scene: {
      nodes: [
        { id: 'a', kind: 'note', x: 200, y: 220, w: 230, h: 190, text: 'Идея', tone: 'blue' },
        { id: 'b', kind: 'card', x: 560, y: 220, w: 236, h: 200, item: card },
      ],
      edges: [{ id: 'wire', from: 'a', to: 'b', start: 'r', end: 'l' }],
    },
  })
  a = await open()
  b = await open()
  let pause = false
  await b.route('**/api/rpc', (r) => {
    const args = r.request().postDataJSON()
    if (pause && args.op === 'state') return r.abort()
    return r.continue()
  })
  pause = true
  await change(a, 'Изменено в первом окне')
  await check(id, (s) => s.nodes[0].text === 'Изменено в первом окне')
  await change(b, 'Изменено во втором окне')
  await B('Сохранить копию', b).waitFor()
  pause = false
  await b.screenshot({ path: path.join(result, 'board-conflict.png') })
  await B('Сохранить копию', b).click()
  const d = b.getByRole('dialog')
  await d.getByLabel('Название доски').fill('Локальная копия')
  await B('Сохранить', d).click()
  await d.waitFor({ state: 'hidden' })
  const info = (await db.rpc('state')).boards
  const copy = info.find((f) => f.name === 'Локальная копия')
  assert.ok(copy)
  await check(copy.id, (s) => s.nodes[0].text === 'Изменено во втором окне')
  await check(id, (s) => s.nodes[0].text === 'Изменено в первом окне')
  await b.close()
  b = null
  let offline = true
  await a.route('**/api/rpc', async (r) => {
    if (r.request().postDataJSON().op === 'saveBoard' && offline) return r.abort()
    return r.continue()
  })
  await change(a, 'Черновик без связи')
  await a.locator('.board-conflict').waitFor()
  const kept = await a.evaluate(() =>
    Object.keys(localStorage).some(
      (k) => k.startsWith('polka.draft.') && localStorage.getItem(k)?.includes('Черновик без связи')
    )
  )
  assert.ok(kept)
  offline = false
  await a.reload()
  await a.getByText('Черновик без связи').waitFor()
  await check(id, (s) => s.nodes[0].text === 'Черновик без связи')
  await a.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('polka.draft.')))
  await a.locator('.node-card').dblclick()
  const dialog = a.getByRole('dialog')
  await B('Изменить', dialog).click()
  await dialog.getByLabel('Название').fill('Обновлено на доске')
  await B('Сохранить', dialog).click()
  await a.waitForFunction(
    () => document.querySelector('.live-caption strong')?.textContent === 'Обновлено на доске'
  )
  assert.equal((await db.rpc('state')).items[0].title, 'Обновлено на доске')
  await a.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await db.rpc('trash', { ids: [card], trashed: true })
  await a.evaluate(() => window.dispatchEvent(new Event('focus')))
  await a.locator('.board-missing').waitFor()
  await db.rpc('trash', { ids: [card], trashed: false })
  await a.evaluate(() => window.dispatchEvent(new Event('focus')))
  await a.locator('.live-caption').waitFor()
  await db.rpc('trash', { ids: [card], trashed: true })
  await db.rpc('purge', { ids: [card] })
  await a.evaluate(() => window.dispatchEvent(new Event('focus')))
  await a.locator('.node-card').waitFor({ state: 'detached' })
  await check(id, (s) => s.nodes.length === 1 && s.edges.length === 0)
  await a.getByText('Черновик без связи').waitFor()
  assert.deepEqual(problems, [])
  console.log(
    'BOARD SYNC PASS · stale edit, fork, offline draft and reload, live source edit, trash/restore, permanent deletion of references'
  )
} catch (err) {
  for (const [name, page] of [
    ['one', a],
    ['two', b],
  ])
    if (page && !page.isClosed())
      await page.screenshot({ path: path.join(result, 'sync-failure-' + name + '.png') })
  throw err
} finally {
  await browser.close()
  await db.stop()
}
