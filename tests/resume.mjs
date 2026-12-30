import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const root = await fresh()
let db = await start(root)
let browser
try {
  await db.rpc('previews', { done: false })
  const { id: folder } = await db.rpc('folder', { name: 'Занятия' })
  const titles = ['Введение', 'Второй урок', 'Практика', 'Конспект']
  const { ids } = await db.rpc('add', {
    folder,
    items: titles.map((title) => ({ title, body: 'Текст ' + title })),
  })
  const { id: plan } = await db.rpc('plan', { name: 'План недели' })
  await db.rpc('addSteps', { plan, ids: ids.slice(0, 3) })
  const board = await db.rpc('saveBoard', {
    scope: folder,
    name: 'Схема урока',
    scene: {
      nodes: [{ id: 'a', kind: 'note', x: 0, y: 0, w: 230, h: 140, text: 'Итоги занятия', tone: 'blue' }],
      edges: [],
    },
  })
  await db.rpc('saveBoard', { scope: folder, name: 'Другая схема', scene: { nodes: [], edges: [] } })
  const before = await db.rpc('state', { incremental: true })
  const key = 'polka.resume.' + (before.generation ?? before.identity)
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 2560, height: 1416 },
    hasTouch: true,
    colorScheme: 'light',
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const button = (name, parent = page) => parent.getByRole('button', { name, exact: true })
  const drawer = page.locator('.drawer')
  const nav = (name) => button(name, drawer).click()
  const resume = button('Продолжить', drawer)
  const recent = button('Недавние', drawer)
  const row = drawer.locator('.resume-row')
  const current = (name) => row.getByText(name, { exact: true }).waitFor()
  const values = () => page.evaluate((k) => localStorage.getItem(k), key)
  const menu = (name) => page.getByRole('menuitem', { name, exact: true })
  const step = (name) => page.locator('.study-main h2').getByText(name, { exact: true }).waitFor()
  const escape = () => page.keyboard.press('Escape')
  const detail = (name) => page.getByRole('dialog', { name, exact: true })
  const activate = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.goto(db.url)
  await button('Конспект').waitFor()
  assert.equal(await row.count(), 0)
  await nav('Занятия')
  await button('Конспект').click()
  await detail('Конспект').waitFor()
  await escape()
  await current('Конспект')
  await nav('Входящие')
  await page.reload()
  await current('Конспект')
  await page.locator('.page-title h1').getByText('Входящие').waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await resume.press('Enter')
  await detail('Конспект').waitFor()
  await escape()
  await page.locator('.page-title h1').getByText('Занятия').waitFor()

  await nav('План недели')
  await step('Введение')
  await page.locator('.study-row .mat-title').getByText('Второй урок', { exact: true }).click()
  await step('Второй урок')
  await current('Второй урок')
  await page.reload()
  await step('Введение')
  await current('Второй урок')
  await resume.click()
  await step('Второй урок')
  await nav('Схема урока')
  await page.locator('.node-note').getByText('Итоги занятия').waitFor()
  await nav('Все материалы')
  await current('Схема урока')
  const saved = await values()
  assert.equal(JSON.parse(saved).length, 3)
  assert.doesNotMatch(saved, /[А-Яа-я]|https?:|key|token/)
  assert.equal((await db.rpc('state')).rev, before.rev)

  // Restart the same collection on the same origin with a new process instance.
  await page.goto('about:blank')
  await db.stop()
  db = await start(root, db.port)
  assert.notEqual((await db.rpc('state')).instance, before.instance)
  await page.goto(db.url)
  await current('Схема урока')
  await resume.click()
  await page.locator('.node-note').getByText('Итоги занятия').waitFor()
  await recent.press('Enter')
  await menu('План недели · Второй урок').click()
  await step('Второй урок')
  await button('Изучено', page.locator('.study-main')).click()
  await step('Практика')
  await current('Практика')
  await nav('Все материалы')
  await resume.click()
  await step('Практика')
  assert.deepEqual(
    (await db.rpc('state')).steps.filter((st) => st.done).map((st) => st.item),
    [ids[1]]
  )
  await nav('Все материалы')
  await db.rpc('deleteBoard', board)
  await db.rpc('edit', { id: ids[3], title: 'Личный конспект', body: 'Текст' })
  await db.rpc('done', { plan, id: ids[0], done: true })
  await db.rpc('done', { plan, id: ids[2], done: true })
  await activate()
  await current('Личный конспект')
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k))?.length === 1, key)
  assert.equal(JSON.parse(await values()).length, 1)
  await db.rpc('trash', { ids: [ids[3]], trashed: true })
  await activate()
  await row.waitFor({ state: 'hidden' })
  await page.waitForFunction((k) => localStorage.getItem(k) === null, key)
  assert.equal(await values(), null)

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 780 })
  await button('Введение').tap()
  await detail('Введение').waitFor()
  await escape()
  await button('Показать панель').tap()
  await current('Введение')
  await resume.tap()
  await detail('Введение').waitFor()
  await drawer.waitFor({ state: 'hidden' })
  await escape()
  await button('Показать панель').tap()
  await recent.tap()
  await menu('Очистить историю').tap()
  await row.waitFor({ state: 'hidden' })
  assert.equal(await values(), null)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  // A new collection on the same origin can reuse IDs. Never show the old history in it.
  await escape()
  await drawer.waitFor({ state: 'hidden' })
  await button('Введение').tap()
  await detail('Введение').waitFor()
  await page.waitForFunction((k) => localStorage.getItem(k) !== null, key)
  const previous = await values()
  await page.goto('about:blank')
  await db.stop()
  db = await start(await fresh(), db.port)
  const next = await db.rpc('add', { items: [{ title: 'Другой материал', body: 'Текст' }] })
  assert.equal(next.ids[0], ids[0])
  await page.goto(db.url)
  await button('Другой материал').waitFor()
  await button('Показать панель').tap()
  await drawer.waitFor()
  assert.equal(await row.count(), 0)
  assert.equal(await values(), previous)
  assert.deepEqual(errors, [])
  console.log(
    'RESUME PASS · card, study step, board, restart, progress, invalidation, mobile clear and library switch'
  )
} finally {
  await browser?.close()
  await db.stop()
}
