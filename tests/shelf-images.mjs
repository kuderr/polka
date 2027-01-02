import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  const {
    ids: [id],
  } = await db.rpc('add', { items: [{ title: 'Лес', body: 'Свет и цвет' }] })
  const upload = await fetch(db.base + '/api/file?name=forest.jpg&cover=' + id, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: await readFile(join(dir, 'public/examples/forest.jpg')),
  })
  assert.ok(upload.ok)
  browser = await launchBrowser()
  for (const deviceScaleFactor of [1, 2]) {
    const page = await browser.newPage({
      viewport: { width: 1250, height: 840 },
      locale: 'ru-RU',
      reducedMotion: 'no-preference',
      deviceScaleFactor,
    })
    page.setDefaultTimeout(10000)
    const requests = []
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (req) => {
      if (req.url().includes('/api/media/')) requests.push(new URL(req.url()).search)
    })
    const picture = async (container, width) => {
      const selector = container + ' img.remote'
      await page.waitForFunction(
        ([selector, width]) => {
          const img = document.querySelector(selector)
          return img?.complete && img.naturalWidth === width
        },
        [selector, width]
      )
      await page
        .locator(selector)
        .first()
        .evaluate((img) => img.decode())
    }
    await page.goto(await db.link())
    await picture('.mat-grid', deviceScaleFactor === 1 ? 350 : 700)
    assert.deepEqual(requests, [deviceScaleFactor === 1 ? '?tile=1' : ''])
    await page.locator('.material-body').click()
    await picture('.card-dialog', 700)
    assert.equal(requests.at(-1), '')
    await page.keyboard.press('Escape')
    await page.locator('.card-dialog').waitFor({ state: 'hidden' })
    if (deviceScaleFactor === 1) {
      // Grow this mounted tile across the cutoff without remounting it.
      const tile = page.locator('.mat-grid .preview')
      await tile.evaluate((node) => (node.style.width = '380px'))
      await picture('.mat-grid', 700)
      await tile.evaluate((node) => node.style.removeProperty('width'))
      await picture('.mat-grid', 700)
      assert.deepEqual(requests, ['?tile=1', '', ''])
    }
    await page.keyboard.press('Shift+i')
    await picture('.mat-gallery', 700)
    assert.equal(requests.at(-1), '')
    for (const [view, shortcut] of [
      ['gallery', ''],
      ['list', 'Shift+l'],
      ['grid', 'Shift+g'],
    ]) {
      if (shortcut) await page.keyboard.press(shortcut)
      const card = page.locator('.mat-' + view + ' .material-body')
      await card.press('Enter')
      await picture('.card-dialog .zoomable', 700)
      const details = page.locator('.card-dialog .card-info-toggle')
      const previous = await details.getAttribute('aria-expanded')
      assert.equal(previous, view === 'list' ? 'false' : 'true')
      await page.keyboard.press('i')
      await page.locator('.card-info-toggle[aria-expanded="' + (previous !== 'true') + '"]').waitFor()
      await page.locator('.card-dialog .zoomable').click()
      await page.waitForFunction(() => document.querySelector('.image-viewer img')?.naturalWidth === 700)
      await page.keyboard.press('Escape')
      await page.locator('.card-dialog').waitFor()
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.activeElement?.matches('.material-body'))
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('SHELF IMAGES PASS · physical pixel density, resize, full detail and gallery with motion')
} finally {
  await browser?.close()
  await db.stop()
}
