// A single column of 100,000 large cards exceeds the layout height of common browsers.
import assert from 'node:assert/strict'
import { maxShelfHeight } from '../src/cardWindow.ts'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const total = 100_000
const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  for (let offset = 0; offset < total; offset += 1000) {
    const items = Array.from({ length: 1000 }, (_, i) => ({ body: 'Card ' + (offset + i + 1) }))
    const added = await db.rpc('add', { items })
    assert.equal(added.count, items.length)
    assert.equal(added.ids.at(-1), offset + items.length)
  }
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 620, height: 800 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  async function visible(mode, target, focus = false) {
    const result = await page
      .waitForFunction(
        ({ mode, target, focus, total, maxShelfHeight }) => {
          function sample() {
            const root = document.querySelector('.mat-' + mode + '[data-windowed]')
            if (!root) return
            const cards = root.querySelectorAll('article[data-itemid]')
            if (!cards.length) return
            // A resize can keep the same first card while the previous layout's
            // spacers are still in place. Wait for the new row pitch as well.
            const css = getComputedStyle(root)
            const columns = mode === 'list' ? 1 : css.gridTemplateColumns.split(' ').length
            const gap = parseFloat(css.rowGap) || 0
            const stride = parseFloat(getComputedStyle(cards[0]).height) + gap
            const expected = Math.min(maxShelfHeight, Math.ceil(total / columns) * stride)
            if (Math.abs(root.getBoundingClientRect().height + gap - expected) > 8) return
            const header = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0
            const ids = []
            for (const card of cards) {
              const box = card.getBoundingClientRect()
              const top = Math.max(header, box.top),
                bottom = Math.min(innerHeight, box.bottom)
              if (bottom <= top) continue
              // A clamped coordinate can leave the last item in the DOM but outside the painted area.
              const hit = document.elementFromPoint(box.left + box.width / 2, (top + bottom) / 2)
              if (hit?.closest('article') === card) ids.push(Number(card.dataset.itemid))
            }
            if (focus && document.activeElement?.closest('article')?.dataset.itemid !== String(target)) return
            const found =
              target === 'middle' ? ids.some((id) => Math.abs(id - total / 2) <= 2) : ids.includes(target)
            if (found) return { ids, count: cards.length }
          }
          const current = sample()
          const key = current && [innerWidth, mode, target, focus, ...current.ids].join(',')
          const settled = key && window.lastShelfSample === key
          window.lastShelfSample = key
          return settled ? current : false
        },
        { mode, target, focus, total, maxShelfHeight }
      )
      .catch(async (error) => {
        const state = await page.evaluate(() => {
          const root = document.querySelector('[data-windowed]')
          return {
            width: innerWidth,
            scrollY,
            height: document.documentElement.scrollHeight,
            style: root?.getAttribute('style'),
            first: root?.firstElementChild?.getAttribute('data-itemid'),
            last: root?.lastElementChild?.getAttribute('data-itemid'),
            top: root?.firstElementChild?.getBoundingClientRect().top,
            active: document.activeElement?.closest('article')?.getAttribute('data-itemid'),
          }
        })
        console.error({ mode, target, focus, state })
        throw error
      })
    const { ids, count } = await result.jsonValue()
    await result.dispose()
    assert.ok(count < 180, 'Expected a bounded DOM, got ' + count)
    return ids[0]
  }
  const jump = async (ratio) => {
    await page.evaluate(
      (r) => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * r),
      ratio
    )
    return visible('grid', ratio === 1 ? 1 : ratio === 0 ? total : 'middle')
  }

  async function switchViews(anchor) {
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+l')
      await visible('list', anchor)
      await page.keyboard.press('Shift+g')
      await visible('grid', anchor)
    }
  }

  await page.goto(db.url)
  await page.locator('.sort-btn').click()
  await page.getByRole('menuitem', { name: 'Large cards', exact: true }).click()
  const grid = page.locator('.density-large .mat-grid')
  for (const width of [620, 480]) {
    await page.setViewportSize({ width, height: 800 })
    await visible('grid', total)
    assert.equal(await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length), 1)
    const middle = await jump(0.5)
    await switchViews(middle)
    await jump(1)
    await jump(0)
    await page.locator('[data-itemid="' + total + '"] .material-body').focus()
    await page.keyboard.press('End')
    await visible('grid', 1, true)
    await page.keyboard.press('Home')
    await visible('grid', total, true)
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await visible('grid', total)
  const anchor = await jump(0.5)
  await switchViews(anchor)
  assert.deepEqual(errors, [])
  console.log('LARGE SCROLL PASS · 100,000 cards, middle, end, Home/End and grid-to-list anchor')
} finally {
  await browser?.close()
  await db.stop()
}
