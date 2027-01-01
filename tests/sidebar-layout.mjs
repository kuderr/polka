import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  reducedMotion: 'reduce',
  viewport: { width: 2560, height: 1416 },
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const toggle = page.locator('.drawer-toggle')
const desktop = page.locator('.desktop-drawer')
const sheet = page.locator('.mobile-drawer')
const handle = desktop.getByRole('separator', { name: 'Ширина панели' })
const views = page.locator('.view-toggle')
const grid = page.locator('.mat-grid[data-windowed]')
const modes = { Полка: '.mat-grid', Галерея: '.mat-gallery', Список: '.mat-list', Доска: '.board-frame' }
const key = (stroke) => page.keyboard.press(stroke)
const paint = () =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  )

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= 1, `${message}: ${expected} → ${actual}`)
}

async function layout() {
  await paint()
  return page.evaluate(() => {
    const rect = (el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      if (width <= 0 || height <= 0 || x < -1 || x + width > innerWidth + 1)
        throw Error('Clipped or hidden: ' + el.outerHTML.slice(0, 100))
      return [x, y, width, height]
    }
    const header = [...document.querySelectorAll('.app-header button, .nav-divider, .crumbs [aria-current]')]
      .filter((node) => node.getClientRects().length)
      .map(rect)
    const heading = document.querySelector('.page-title h1')
    const buttons = [...document.querySelectorAll('.view-toggle button')].map(rect)
    return {
      header: [rect(document.querySelector('.app-header')), ...header],
      folder: heading.textContent,
      title: rect(heading),
      buttons,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }
  })
}

function same(actual, expected, context) {
  assert.equal(actual.length, expected.length, context)
  for (const [i, coords] of actual.entries())
    coords.forEach((value, j) => near(value, expected[i][j], `${context} element ${i} coordinate ${j}`))
}

async function checkModes(width, height) {
  await page.setViewportSize({ width, height })
  const mobile = width === 390
  await desktop.waitFor({ state: mobile ? 'detached' : 'visible' })
  const base = await layout()
  await page.locator('.nav-divider').waitFor()
  if (!mobile) {
    const crumb = page.locator('.crumbs [aria-current="page"]')
    assert.ok(await crumb.isVisible())
    assert.equal(await crumb.textContent(), 'Кино')
  }
  // Only the heading needs to move when the tree displaces the content.
  // At 2560px the entire tree fits in the unused margin.
  const shift = mobile || width === 2560 ? 0 : (await desktop.boundingBox()).width
  for (const [name, selector] of Object.entries(modes)) {
    const view = views.getByRole('button', { name, exact: true })
    await view.click()
    await page.locator(selector).waitFor()
    assert.equal(await view.getAttribute('aria-pressed'), 'true')
    for (const open of [false, true]) {
      const context = `${width} ${name} drawer=${open}`
      if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click()
      if (mobile && open) await sheet.waitFor()
      if (!mobile) await desktop.waitFor({ state: open ? 'visible' : 'hidden' })
      assert.equal(await toggle.getAttribute('aria-expanded'), String(open), context)
      if (open) {
        const id = await toggle.getAttribute('aria-controls')
        assert.ok(id, context + ' missing aria-controls')
        assert.equal(id, await page.locator('.drawer').getAttribute('id'))
      }
      const current = await layout()
      assert.equal(current.folder, 'Кино', context)
      assert.ok(current.overflow <= 1, context + ' horizontal overflow')
      same(current.header, base.header, context + ' header')
      assert.equal(current.buttons.length, 4)
      same(current.buttons, base.buttons, context + ' view switcher')
      const expected = [...base.title]
      if (!open) expected[0] -= shift
      same([current.title], [expected], context + ' heading')
      if (mobile && open) {
        const box = await sheet.boundingBox()
        near(box.x, 0, 'Mobile tree left edge')
        assert.ok(box.width > width / 2 && box.width < width, 'Sheet leaves room for dismissal')
        assert.ok(await sheet.evaluate((el) => el.contains(document.activeElement)), 'Focus in sheet')
        await key('Escape')
        await sheet.waitFor({ state: 'detached' })
        await page.waitForFunction(() => document.activeElement?.matches('.drawer-toggle'))
      }
    }
  }
  await views.getByRole('button', { name: 'Полка' }).click()
  await grid.waitFor()
}

async function resizeTree() {
  const base = await layout()
  const width = (await desktop.boundingBox()).width
  await handle.press('ArrowRight')
  await paint()
  assert.ok((await desktop.boundingBox()).width > width)
  await handle.press('ArrowLeft')
  await paint()
  near((await desktop.boundingBox()).width, width, 'ArrowLeft')
  const box = await handle.boundingBox()
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(width + 70, y, { steps: 4 })
  await page.mouse.up()
  await paint()
  const resized = (await desktop.boundingBox()).width
  near(resized, width + 70, 'Drag width')
  near(Number(await handle.getAttribute('aria-valuenow')), resized, 'Accessible width')
  near((await page.locator('.main-region').boundingBox()).x, resized, 'Content clears tree')
  same((await layout()).header, base.header, 'Resized header')
  await page.reload()
  await grid.waitFor()
  await desktop.waitFor()
  near((await desktop.boundingBox()).width, resized, 'Saved width')
  await toggle.click()
  await desktop.waitFor({ state: 'hidden' })
  await page.reload()
  await grid.waitFor()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await key('ControlOrMeta+b')
  await desktop.waitFor()
}

// Align a real card under the sticky header. A change in the column count
// may change scrollY substantially while keeping that same card in sight.
async function anchor() {
  await grid.evaluate((el) => scrollBy(0, el.getBoundingClientRect().top + el.offsetHeight / 2))
  await paint()
  const id = await grid.evaluate((el) => {
    const edge = document.querySelector('.app-header').getBoundingClientRect().bottom + 4
    const card = [...el.querySelectorAll('article')].find((node) => node.getBoundingClientRect().top >= edge)
    scrollBy(0, card.getBoundingClientRect().top - edge)
    return card.dataset.itemid
  })
  const card = grid.locator('article[data-itemid="' + id + '"]')
  return async () => {
    await paint()
    await card.waitFor()
    const offset = await card.evaluate(
      (node) =>
        node.getBoundingClientRect().top -
        document.querySelector('.app-header').getBoundingClientRect().bottom
    )
    near(offset, 4, 'Anchor ' + id)
  }
}

async function checkLock(button, dialog) {
  const before = await layout()
  const position = await page.evaluate(() => scrollY)
  assert.ok(position > 0)
  await button.click()
  await dialog.waitFor()
  await page.waitForFunction(() => getComputedStyle(document.body).overflowY === 'hidden')
  same((await layout()).header, before.header, 'Locked header')
  const locked = await page.evaluate(() => scrollY)
  near(locked, position, 'Opening modal')
  await page.mouse.move(page.viewportSize().width - 25, 300)
  await page.mouse.wheel(0, 560)
  await paint()
  near(await page.evaluate(() => scrollY), locked, 'Wheel behind modal')
  await key('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.waitForFunction(() => getComputedStyle(document.body).overflowY !== 'hidden')
  same((await layout()).header, before.header, 'Unlocked header')
  near(await page.evaluate(() => scrollY), position, 'Restored scroll position')
}

let db
try {
  db = await start(await fresh())
  await db.rpc('previews', { done: false })
  const { id: project } = await db.rpc('folder', { name: 'Подборка материалов для курса по монтажу' })
  const { id: folder } = await db.rpc('folder', { folder: project, name: 'Кино' })
  const items = Array.from({ length: 300 }, (_, i) => ({ body: 'Кадр ' + i }))
  const { ids } = await db.rpc('add', { folder, items })
  await page.goto(db.url)
  await desktop.getByRole('button', { name: 'Найти папку или список' }).click()
  await desktop.getByLabel('Поиск по папкам и спискам').fill('кино')
  await desktop.getByRole('button', { name: 'Кино', exact: true }).click()
  await page.getByRole('heading', { name: 'Кино' }).waitFor()
  await grid.waitFor()
  await checkModes(2560, 1416)
  await checkModes(1440, 900)
  await resizeTree()
  const checkAnchor = await anchor()
  await checkAnchor()
  await key('ControlOrMeta+b')
  await desktop.waitFor({ state: 'hidden' })
  await checkAnchor()
  await toggle.click()
  await desktop.waitFor()
  await checkAnchor()
  await checkLock(page.locator('.add-btn'), page.getByRole('dialog'))
  await checkAnchor()
  // Wait for the shelf to render the first row before resizing. WebKit
  // can otherwise deliver the scroll event after the viewport change.
  await page.evaluate(() => scrollTo(0, 0))
  await grid.locator(`article[data-itemid="${ids.at(-1)}"]`).waitFor()
  await paint()
  assert.equal(await page.evaluate(() => scrollY), 0)
  await checkModes(1024, 768)
  await checkModes(390, 780)
  const checkMobile = await anchor()
  await checkMobile()
  await checkLock(toggle, sheet)
  await checkMobile()
  await page.setViewportSize({ width: 1440, height: 900 })
  await desktop.waitFor()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  assert.deepEqual(errors, [])
  console.log(
    'SIDEBAR LAYOUT PASS · 4 sizes, 4 modes, tree resize, persistence, modal scroll lock and virtual shelf position'
  )
} finally {
  await db?.stop()
  await browser.close()
}
