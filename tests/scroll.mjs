// Jump to a linked card near the end of a large folder. Scroll directly to
// arbitrary rows, switch representations, then use the keyboard to jump back.
import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { start, fresh, result } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 800 },
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(7500)
const B = (name, parent = page) => parent.getByRole('button', { name, exact: true })
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const amount = 2003
const checkVisible = async (id) =>
  page.waitForFunction((wanted) => {
    const button = document.activeElement
    const box = button?.getBoundingClientRect()
    return (
      button?.closest('article')?.dataset.itemid === String(wanted) &&
      box.top >= 52 &&
      box.bottom <=
        (document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight) + 1
    )
  }, id)
async function seeCards() {
  await page.waitForFunction(() => {
    const grid = document.querySelector('[data-windowed]')
    if (!grid) return false
    const box = grid.getBoundingClientRect()
    const cards = Array.from(grid.querySelectorAll('article'))
    const rows = cards.map((el) => el.getBoundingClientRect())
    return (
      box.height > 20000 &&
      rows.some((r) => r.top >= 50 && r.bottom <= innerHeight) &&
      rows[0].top <= Math.max(240, box.top + 1) &&
      rows.at(-1).bottom >= Math.min(innerHeight - 2, box.bottom - 2)
    )
  })
  const cards = page.locator('.material')
  const count = await cards.count()
  assert.ok(count > 0 && count < 180, 'Expected a bounded DOM, got ' + count)
  assert.ok(
    await cards.evaluateAll((els) => new Set(els.map((el) => el.offsetHeight)).size === 1),
    'Rows should be uniform'
  )
}
try {
  await db.rpc('previews', { done: false })
  const folder = (await db.rpc('folder', { name: 'Film' })).id
  for (let offset = 0; offset < amount; offset += 500) {
    const items = Array.from({ length: Math.min(500, amount - offset) }, (_, j) => {
      const id = offset + j + 1
      return {
        title: id === 1 ? 'Unique old key' : id % 4 === 0 ? 'A long title '.repeat(21) + id : 'Card ' + id,
        body: 'Entry ' + id,
      }
    })
    await db.rpc('add', { folder, items })
  }
  await page.goto(db.url)
  await page.locator('.material').first().waitFor()
  await seeCards()
  await page.keyboard.press('ControlOrMeta+k')
  await page.locator('.quick-search input').fill('Unique old key')
  const target = page.locator('[data-itemid="1"]')
  await target.hover()
  await B('Действия · Unique old key', target).click()
  await page.getByRole('menuitem', { name: 'Ещё действия' }).click()
  await page.getByRole('menuitem', { name: 'Где используется' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Film/ }).click()
  await page.getByRole('heading', { name: 'Film' }).waitFor()
  await checkVisible(1)
  await seeCards()
  await page.keyboard.press('Home')
  await checkVisible(amount)
  await page.keyboard.press('Shift+End')
  await checkVisible(1)
  await page
    .locator('.shelf-selection')
    .getByText('Выбрано ' + amount, { exact: true })
    .waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ArrowLeft')
  await checkVisible(2)
  for (const key of ['Shift+g', 'Shift+l']) {
    await page.keyboard.press(key)
    await page.locator(key === 'Shift+g' ? '.mat-grid' : '.mat-list').waitFor()
    for (const width of [1280, 691, 360, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      for (const ratio of [0.22, 0.7, 0.95, 1, 0]) {
        await page.evaluate((r) => window.scrollTo(0, document.documentElement.scrollHeight * r), ratio)
        await seeCards()
        if (ratio === 1) await page.locator('[data-itemid="1"]').waitFor()
        if (ratio === 0) await page.locator('[data-itemid="' + amount + '"]').waitFor()
      }
    }
  }
  // A dragged card can be virtualized away before a cancelled drop.
  // Dispatch dragend directly on the old, detached surface.
  const source = await page.locator('.material-surface').first().elementHandle()
  await source.evaluate((el) => {
    el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() }))
  })
  await page.locator('body.item-dragging').waitFor()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.locator('[data-itemid="1"]').waitFor()
  assert.equal(await source.evaluate((el) => el.isConnected), false)
  await source.evaluate((el) => el.dispatchEvent(new DragEvent('dragend', { bubbles: true })))
  assert.equal(await page.locator('body.item-dragging').count(), 0)
  await source.dispose()
  await page.evaluate(() => window.scrollTo(0, 0))
  const first = page.locator('[data-itemid="' + amount + '"] .material-body')
  await first.focus()
  for (let n = 1; n <= 14; n++) {
    await page.keyboard.press('Shift+ArrowDown')
    await checkVisible(amount - n)
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Home')
  await checkVisible(amount)
  await page.keyboard.press('Alt+End')
  await checkVisible(amount)
  await page.waitForFunction(
    () => [...document.querySelectorAll('article[data-itemid]')].at(-1)?.dataset.itemid === '2003'
  )
  await seeCards()
  await page.reload()
  await page.waitForFunction(() => document.querySelector('article[data-itemid]')?.dataset.itemid === '2002')
  await seeCards()
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'Reopen the saved folder from its first row')
  assert.deepEqual(errors, [])
  console.log(
    'SCROLL PASS · 2,003 varied titles, grid/list, 4 layouts, deep reference, Home, End, range selection, cancel offscreen drag, deep reorder, reload, bounded DOM'
  )
} catch (err) {
  console.log(errors.slice(0, 2))
  console.log(
    await page.evaluate(() => ({
      position: scrollY,
      height: document.documentElement.scrollHeight,
      start: document.querySelector('.material')?.dataset.itemid,
      end: [...document.querySelectorAll('.material')].at(-1)?.dataset.itemid,
      focus: document.activeElement?.outerHTML.slice(0, 140),
    }))
  )
  await page.screenshot({ path: path.join(result, 'scroll-error.png') })
  throw err
} finally {
  await browser.close()
  await db.stop()
}
