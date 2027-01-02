import assert from 'node:assert/strict'
import { assertPageControls, pdfPages, uploadFile } from './reader.mjs'

export async function inspectPdfScrolling(db, browser) {
  const count = 500
  const name = 'Атлас.pdf'
  const { id: folder } = await db.rpc('folder', { name: 'Документы' })
  await uploadFile(db, 'Лист.pdf', pdfPages(1), folder)
  const damaged = await uploadFile(db, 'Ошибка.pdf', Buffer.from('%PDF-1.6\ninvalid\n%%EOF'), folder)
  const id = await uploadFile(
    db,
    name,
    pdfPages(count, (n) => (n % 3 === 0 ? '300 500' : '400 300')),
    folder
  )
  const before = await db.rpc('state')
  const key = 'polka.reading.' + (before.generation ?? before.identity)
  const wide = { width: 1280, height: 820 }
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: wide,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(9000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const press = (key) => page.keyboard.press(key)
  const reader = page.locator('.pdf-page')
  const rail = page.getByRole('listbox', { name: 'Миниатюры страниц' })
  const toggle = button('Миниатюры страниц')
  const current = page.locator('.pdf-page[aria-busy=false] canvas[data-current][aria-busy=false]')
  const field = page.getByRole('textbox', { name: 'Номер страницы' })
  const thumb = (n) => rail.getByRole('option', { name: 'Страница ' + n, exact: true })
  const green = (n) =>
    thumb(n)
      .locator('canvas')
      .evaluate((canvas) => {
        const [red, green] = canvas
          .getContext('2d')
          .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
        return green > red
      })
  const at = async (n) => {
    await button(n + ' / ' + count).waitFor()
    await page
      .locator(
        '.pdf-page[aria-busy=false] canvas[data-current][aria-busy=false][aria-label="Страница ' + n + '"]'
      )
      .waitFor()
    if (await rail.isVisible()) await thumb(n).locator('canvas[aria-busy=false]').waitFor()
    assert.ok((await page.locator('.pdf-reader canvas').count()) < 24)
  }
  const jump = async (n) => {
    await page.locator('button.pdf-number').click()
    await field.fill(String(n))
    await field.press('Enter')
    await at(n)
  }
  const offset = async () =>
    current.evaluate((canvas) => {
      const paper = canvas.parentElement.getBoundingClientRect()
      const area = canvas.closest('.pdf-page').getBoundingClientRect()
      return (area.top - paper.top + 6) / (paper.height + 12)
    })
  const checkOffset = async () => {
    const actual = await offset()
    assert.ok(Math.abs(actual - 0.26) < 0.015, 'reading offset changed to ' + actual)
  }
  try {
    await page.goto(await db.link())
    await button(name).click()
    await button('Открыть PDF').click()
    await at(1)
    await assertPageControls(page)
    assert.equal(await thumb(1).getAttribute('aria-current'), 'page')
    assert.equal(await green(1), true)
    // Scrolling only the rail leaves the document on its original page.
    await rail.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await thumb(count).waitFor()
    await at(1)
    await thumb(count).click()
    await at(count)
    assert.equal(await thumb(count).getAttribute('aria-selected'), 'true')
    assert.equal(await green(count), false)
    await press('ArrowUp')
    await at(count - 1)
    await press('Home')
    await at(1)
    await reader.press('PageDown')
    await page.waitForFunction(() => document.querySelector('.pdf-page').scrollTop > 0)
    await reader.press('PageUp')
    await page.waitForFunction(() => document.querySelector('.pdf-page').scrollTop < 1)
    await button('1 / ' + count).click()
    await field.fill('999')
    await field.press('Enter')
    assert.equal(await field.getAttribute('aria-invalid'), 'true')
    await field.press('Escape')
    await at(1)
    await page.locator('button.pdf-number:focus').waitFor()
    await jump(211)
    // A scroll across the page boundary should advance the current page too.
    await current.evaluate((canvas) => {
      const area = canvas.closest('.pdf-page')
      area.scrollTop += canvas.parentElement.clientHeight + 12 + 80
    })
    await at(212)
    await current.evaluate((canvas) => {
      const area = canvas.closest('.pdf-page')
      area.scrollTop += canvas.parentElement.clientHeight + 12 - 80
    })
    await at(213)
    // Scroll and zoom in the same frame. Even if the reader closes before a
    // scroll event or a scrollbar resize, remember both changes.
    const saved = await button('Увеличить').evaluate((el, key) => {
      const canvas = document.querySelector('.pdf-page canvas[data-current]')
      canvas.closest('.pdf-page').scrollTop += Math.round((canvas.parentElement.clientHeight + 12) * 0.26)
      el.click()
      return JSON.parse(localStorage.getItem(key))[0].position
    }, key)
    assert.equal(saved.zoom, 1.25)
    assert.ok(Math.abs(saved.offset - 0.26) < 0.015, 'bookmark offset changed to ' + saved.offset)
    await at(213)
    await checkOffset()
    await toggle.click()
    await rail.waitFor({ state: 'hidden' })
    await at(213)
    await checkOffset()
    await press('Escape')
    await button('Открыть PDF').waitFor()
    await page.reload()
    await page.locator('.drawer .resume-open').click()
    await at(213)
    await checkOffset()
    const position = await page.evaluate(
      ([key, id]) => JSON.parse(localStorage.getItem(key)).find((item) => item.id === id).position,
      [key, id]
    )
    assert.equal(position.zoom, 1.25)
    assert.ok(Math.abs(position.offset - 0.26) < 0.015)
    await reader.press('End')
    await at(count)
    await page.setViewportSize({ width: 360, height: 740 })
    await rail.waitFor({ state: 'hidden' })
    await at(count)
    await assertPageControls(page)
    await toggle.tap()
    await thumb(count - 1).tap()
    await rail.waitFor({ state: 'hidden' })
    await at(count - 1)
    await page.setViewportSize(wide)
    await rail.waitFor()
    await at(count - 1)
    await reader.press('Home')
    await at(1)
    await reader.press('End')
    await button(count + ' / ' + count).waitFor()
    await press('Escape')
    await button('Открыть PDF').waitFor()
    await button('Открыть PDF').click()
    await at(count)
    await press('Escape')
    await button('Открыть PDF').waitFor()
    await press('Escape')
    await button('Лист.pdf').click()
    await button('Открыть PDF').click()
    await current.waitFor()
    assert.equal(await rail.count(), 0)
    assert.equal(await toggle.count(), 0)
    await press('Escape')
    await button('Открыть PDF').waitFor()
    await press('Escape')
    await button('Ошибка.pdf').click()
    await button('Открыть PDF').click()
    await page.getByRole('dialog').getByRole('alert').waitFor()
    assert.equal(await reader.count(), 0)
    assert.ok(await button('Сохранить файл').isEnabled())
    assert.equal(
      await page.evaluate(
        ([key, id]) => JSON.parse(localStorage.getItem(key)).some((item) => item.id === id),
        [key, damaged]
      ),
      false
    )
    assert.deepEqual(errors, [])
    assert.equal((await db.rpc('state')).rev, before.rev)
    console.log(
      'PDF PASS · 500 mixed pages, bounded canvases, rail, page input, scrolling, zoom, touch, restart, single page and malformed PDF'
    )
  } finally {
    await page.close()
  }
}
