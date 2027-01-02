import assert from 'node:assert/strict'
import { dragTo, launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const key = (stroke) => page.keyboard.press(stroke)
  const card = (id) => page.locator('article[data-itemid="' + id + '"]')
  const button = (id) => card(id).locator('.material-body')
  const gallery = page.locator('.mat-gallery')
  const shapes = [
    [120, 360],
    [160, 280],
    [200, 200],
    [360, 200],
    [720, 80],
    [150, 260],
  ]
  const png = await page.evaluate(
    (sizes) =>
      sizes.map(([w, h]) => {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const context = canvas.getContext('2d')
        context.fillStyle = '#267557'
        context.fillRect(0, 0, w, h)
        context.fillStyle = '#bef3cb'
        context.fillRect(4, 4, w - 8, h - 8)
        return canvas.toDataURL()
      }),
    shapes
  )
  const photos = []
  for (const [index, data] of png.entries()) {
    const file = await fetch(db.base + '/api/file?name=sample-' + index + '.png&folder=0&plan=0&cover=0', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(data.split(',')[1], 'base64'),
    })
    assert.ok(file.ok)
    photos.push((await file.json()).ids[0])
  }
  await db.rpc('edit', { id: photos[5], title: 'Вертикальный этюд', body: 'Рассмотреть свет' })
  const {
    ids: [note, link],
  } = await db.rpc('add', {
    items: [
      { body: 'Разобрать композицию' },
      { title: 'Материалы курса', url: 'https://example.org/course' },
    ],
  })
  await page.goto(db.url)
  await button(link).waitFor()
  await key('Shift+i')
  await gallery.waitFor()
  const ready = async () =>
    page.waitForFunction((count) => {
      const pictures = [...document.querySelectorAll('.mat-gallery .preview img')]
      if (pictures.length !== count || document.documentElement.scrollWidth > innerWidth) return false
      return pictures.every((img) => {
        if (!img.naturalWidth || getComputedStyle(img).objectFit !== 'contain') return false
        const r = img.naturalWidth / img.naturalHeight
        const b = img.getBoundingClientRect()
        if (b.height <= 0 || b.width <= 0) return false
        const photo = !img.closest('article').querySelector('.caption')
        if (!photo || r > 3.8 || r < 0.4) return true
        return Math.abs(b.width - r * b.height) < 3
      })
    }, photos.length)
  await ready()
  for (const [k, id] of photos.slice(0, 5).entries()) {
    assert.equal(await card(id).locator('.caption').count(), 0)
    await card(id)
      .getByRole('button', { name: 'sample-' + k + '.png', exact: true })
      .waitFor()
  }
  for (const id of [photos[5], note, link]) await card(id).locator('.caption').waitFor()
  await button(link).focus()
  await key('ArrowDown')
  await page.waitForFunction(
    (id) =>
      document.activeElement?.closest('article')?.getBoundingClientRect().top >
      document.querySelector('[data-itemid="' + id + '"]').getBoundingClientRect().top,
    link
  )
  await key('Home')
  await key('Shift+ArrowRight')
  assert.equal(await gallery.locator('article.selected').count(), 2)
  await key('Escape')
  const size = await button(note).boundingBox()
  await dragTo(button(link), button(note), { targetPosition: { x: size.width - 12, y: size.height / 2 } })
  await page.waitForFunction(
    (id) => document.querySelector('.mat-gallery article')?.dataset.itemid === String(id),
    note
  )
  // The new order is shown optimistically. Finish that write before moving again.
  await page.getByText('Порядок сохранён', { exact: true }).waitFor()
  await button(note).focus()
  await key('Alt+ArrowRight')
  await page.waitForFunction(
    (id) => document.querySelector('.mat-gallery article')?.dataset.itemid === String(id),
    link
  )
  await key('ControlOrMeta+k')
  await page.locator('.quick-search input').fill('Вертикальный этюд')
  await page.waitForFunction(() => document.querySelectorAll('.mat-gallery article').length === 1)
  await card(photos[5]).waitFor()
  await key('Escape')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  // After clearing a filter Chromium can mount the last image just beyond
  // the preload margin on a phone. Scroll to it like a reader before
  // asserting the intrinsic size of every picture in the gallery.
  await card(photos[0]).scrollIntoViewIfNeeded()
  await ready()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.reload()
  await gallery.waitFor()
  await page.setViewportSize({ width: 1280, height: 840 })
  await ready()
  await key('Shift+g')
  await page.locator('.mat-grid .caption').first().waitFor()
  assert.equal(await page.locator('.mat-grid .caption').count(), 8)

  async function checkAnchor(windowed) {
    await key('Shift+l')
    const list = page.locator('.mat-list')
    await list.waitFor()
    assert.equal(await list.evaluate((el) => el.hasAttribute('data-windowed')), windowed)
    const id = await list
      .locator('article')
      .nth(40)
      .evaluate((row) => {
        const header = document.querySelector('.app-header').getBoundingClientRect()
        window.scrollBy(0, row.getBoundingClientRect().top - header.bottom - 4)
        return row.dataset.itemid
      })
    async function anchored(mode) {
      await page.waitForFunction(
        ({ mode, id }) => {
          const row = document.querySelector('.mat-' + mode + ' [data-itemid="' + id + '"]')
          const header = document.querySelector('.app-header').getBoundingClientRect()
          return row && Math.abs(row.getBoundingClientRect().top - header.bottom - 4) <= 2
        },
        { mode, id }
      )
      // Geometry changes immediately. Let the browser dispatch its scroll
      // event before issuing the next shortcut or resize.
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
    await anchored('list')
    await key('Shift+g')
    await anchored('grid')
    for (const width of [1024, 390, 1280]) {
      await page.setViewportSize({ width, height: 840 })
      await anchored('grid')
    }
    await key('Shift+i')
    await anchored('gallery')
    await key('Shift+l')
    await anchored('list')
    await page.setViewportSize({ width: 390, height: 780 })
    await anchored('list')
    await page.setViewportSize({ width: 1280, height: 840 })
    await anchored('list')
    await key('Shift+g')
    await anchored('grid')
  }
  // At 120 items rows still have natural heights. A wrapped title in the
  // first row must not dictate the positions of all the single-line rows.
  const lessons = Array.from({ length: 350 }, (_, i) => ({
    title: i === 111 ? 'Длинное название занятия '.repeat(5) : 'Занятие ' + (i + 1),
    body: 'Занятие ' + (i + 1),
  }))
  await db.rpc('add', { items: lessons.slice(0, 112) })
  await page.reload()
  await page.locator('.mat-grid article').nth(119).waitFor()
  await checkAnchor(false)
  await db.rpc('add', { items: lessons.slice(112) })
  await page.reload()
  await page.locator('.mat-grid[data-windowed]').waitFor()
  await checkAnchor(true)
  await key('Shift+i')
  await page.locator('.mat-gallery[data-windowed]').waitFor()
  await gallery.locator('.material-body').first().focus()
  await key('End')
  await button(1).waitFor()
  await ready()
  await wait(100)
  assert.ok(
    await button(1).evaluate(
      (b) => b === document.activeElement && b.getBoundingClientRect().top < innerHeight
    )
  )
  await key('Enter')
  const strip = page.locator('.card-dialog[data-state=open] .card-strip')
  await strip.locator('.card-strip-next:disabled').waitFor()
  await key('ArrowLeft')
  await strip.locator('.card-strip-thumb[aria-current][data-card-id="' + photos[1] + '"]').waitFor()
  await key('Escape')
  await page.waitForFunction(
    (id) => document.activeElement?.closest('article')?.dataset.itemid === String(id),
    photos[1]
  )
  await key('Home')
  await page.waitForFunction(() => document.activeElement?.closest('article')?.dataset.itemid === '358')
  assert.ok((await gallery.locator('article').count()) < 160)
  assert.deepEqual(errors, [])
  console.log('GALLERY PASS · native ratios, captions, keyboard, drag, search, mobile and virtual scroll')
} finally {
  await browser?.close()
  await db.stop()
}
