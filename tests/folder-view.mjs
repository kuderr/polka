import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 860 },
  colorScheme: 'dark',
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const side = page.locator('.drawer')
const options = page.locator('.view-options')
const mode = button('Вид папки', options)
const shelf = page.locator('.folder-shelf')
const entry = (id) => shelf.locator('.folder-entry[data-folder-id="' + id + '"]')
const card = (id) => page.locator('.material[data-itemid="' + id + '"] .material-body')
const direct = 'Папки и материалы'
const recursive = 'Все вложенные'
const back = button('Назад', page.locator('.page-title'))

async function choose(name) {
  await mode.click()
  const choice = (label) => page.getByRole('menuitemradio', { name: label, exact: true })
  assert.equal(await choice(name === direct ? recursive : direct).getAttribute('aria-checked'), 'true')
  await choice(name).click()
  await page.getByRole('menu').waitFor({ state: 'hidden' })
}
async function materials(ids, selector = '.material') {
  if (ids.length) await card(ids[0]).waitFor()
  const actual = await page
    .locator(selector)
    .evaluateAll((nodes) => nodes.map((node) => +node.dataset.itemid))
  assert.deepEqual(actual, ids)
}
async function folders(rows) {
  await shelf.waitFor()
  assert.equal(await shelf.locator('.folder-entry').count(), rows.length)
  for (const [id, name, count] of rows) {
    await entry(id).waitFor()
    assert.equal(await entry(id).getAttribute('aria-label'), name)
    assert.equal(await entry(id).locator('.folder-count').innerText(), String(count))
    assert.equal(await entry(id).getAttribute('aria-description'), 'Материалы · ' + count)
  }
}
async function mobileLayout(view) {
  assert.equal(await shelf.getAttribute('data-view'), view)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  const fits = await shelf.locator('.folder-count').evaluateAll((counts) =>
    counts.every((el) => {
      const box = el.getBoundingClientRect()
      const row = el.closest('.folder-entry').getBoundingClientRect()
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.right <= row.right &&
        box.bottom <= row.bottom &&
        row.right <= innerWidth
      )
    })
  )
  assert.ok(fits, 'Folder count clipped in ' + view)
}

let db
const folder = async (name, parent) => (await db.rpc('folder', { name, folder: parent })).id
const add = async (folder, ...titles) =>
  (await db.rpc('add', { folder, items: titles.map((title) => ({ title, body: title })) })).ids
try {
  db = await start(await fresh())
  await db.rpc('previews', { done: false })
  const project = await folder('Кинозал')
  const light = await folder('Цвет и свет', project)
  const deep = await folder('Вечер', light)
  const scenesName = 'Площадки для вечерней съёмки на набережной'
  const scenes = await folder(scenesName, project)
  const stage = await folder('Съёмка', scenes)
  const empty = await folder('Пустая сцена', scenes)
  const [first, second] = await add(project, 'Пролог', 'Раскадровка')
  const [lamp] = await add(light, 'Контровой свет')
  const [snow, removed] = await add(deep, 'Метель в лесу', 'Метель в корзине')
  const [take] = await add(stage, 'Второй дубль')
  const [outside] = await add(0, 'Метель за окном')
  await db.rpc('trash', { ids: [removed], trashed: true })
  const initial = [snow, second, take, lamp, first]
  const reordered = [snow, first, take, lamp, second]
  await db.rpc('arrange', { scope: project, ids: initial })
  const children = [
    [light, 'Цвет и свет', 2],
    [scenes, scenesName, 1],
  ]

  await page.goto(db.url)
  await card(outside).waitFor()
  assert.equal(await mode.count(), 0)
  await button('Кинозал', side).click()
  await mode.waitFor()
  await materials(initial)
  assert.equal(await shelf.count(), 0)
  await choose(direct)
  await folders(children)
  await materials([second, first])

  await card(second).press('ControlOrMeta+a')
  await page.getByText('Выбрано 2', { exact: true }).waitFor()
  await materials([second, first], '.material.selected')
  await page.keyboard.press('Escape')
  await page.locator('.shelf-selection').waitFor({ state: 'hidden' })
  // Only the two direct cards should trade places in the saved project order.
  await card(second).press('Alt+ArrowRight')
  await page.getByText('Порядок сохранён', { exact: true }).waitFor()
  const saved = await db.rpc('state')
  assert.deepEqual(saved.orders.find((o) => o.scope === project).ids, reordered)
  await materials([first, second])

  await entry(light).click({ button: 'right' })
  const menu = page.getByRole('menu')
  await menu.getByRole('menuitem', { name: 'Переименовать или перенести' }).waitFor()
  await menu.getByRole('menuitem', { name: 'Открыть', exact: true }).click()
  await page.getByRole('heading', { name: 'Цвет и свет', exact: true }).waitFor()
  await materials([snow, lamp])
  assert.equal(await shelf.count(), 0)
  await back.click()
  await entry(scenes).click()
  await card(take).waitFor()
  await choose(direct)
  const studios = [
    [stage, 'Съёмка', 1],
    [empty, 'Пустая сцена', 0],
  ]
  await folders(studios)
  await materials([])
  assert.equal(await page.locator('.content .empty').count(), 0)
  await entry(stage).click()
  await materials([take])
  assert.equal(await mode.count(), 0)
  await back.click()
  await folders(studios)
  await back.click()
  await folders(children)
  await page.reload()
  await folders(children)
  await materials([first, second])

  await button('Поиск').click()
  await page.getByLabel('Поиск по всей библиотеке').fill('мЕтЕлЬ')
  await materials([outside, snow])
  assert.equal(await shelf.count(), 0)
  assert.equal(await mode.count(), 0)
  await button('Закрыть поиск').click()
  await shelf.waitFor()
  await button('Доска', options).click()
  await button('Выбрать с полки').click()
  const picker = page.locator('.board-picker')
  await picker.getByText('Метель в лесу', { exact: true }).waitFor()
  assert.deepEqual(
    await picker.locator('.board-match strong').allTextContents(),
    reordered.map((id) => saved.items.find((item) => item.id === id).title)
  )
  assert.equal(await mode.count(), 0)
  await button('Закрыть материалы', picker).click()
  await button('Полка', options).click()
  await folders(children)

  await button('Скрыть панель').click()
  await button('Показать панель').waitFor()
  await folders(children)
  assert.equal(await page.locator('.folder-bar').count(), 0)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 360, height: 780 })
  await mobileLayout('grid')
  await button('Список', options).click()
  await folders(children)
  await materials([first, second])
  await mobileLayout('list')
  await choose(recursive)
  await shelf.waitFor({ state: 'hidden' })
  await materials(reordered)
  await choose(direct)
  await page.reload()
  await folders(children)
  await materials([first, second])

  // Reuse the origin and folder ID so the test detects a preference shared across libraries.
  await page.goto('about:blank')
  await db.stop()
  db = await start(await fresh(), db.port)
  await db.rpc('previews', { done: false })
  const other = await folder('Новая библиотека')
  assert.equal(other, project)
  const [nested] = await add(await folder('Другой проект', other), 'Материал второй библиотеки')
  assert.notEqual((await db.rpc('state')).identity, saved.identity)
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.goto(db.url)
  await button('Показать панель').click()
  await button('Новая библиотека', side).click()
  await mode.waitFor()
  await materials([nested])
  assert.equal(await shelf.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'FOLDER VIEW PASS · scoped modes, counts, selection, order, navigation, search, board, list and mobile'
  )
} finally {
  await browser.close()
  await db?.stop()
}
