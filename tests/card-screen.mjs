import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'
import { twoPages } from './reader.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const note = 'Сравнить свет'
  const jpeg = await readFile(path.join(dir, 'public/examples/forest.jpg'))
  const {
    ids: [photo],
  } = await db.rpc('add', {
    items: [
      { title: 'На рассвете', body: note, screenshot: 'data:image/jpeg;base64,' + jpeg.toString('base64') },
    ],
  })
  const {
    ids: [second],
  } = await db.rpc('add', { items: [{ title: 'Эскизы', body: 'Подобрать цвет' }] })
  // A reserved scrollbar gutter must not offset an edge-to-edge dialog.
  browser = await launchBrowser({ classicScrollbars: true })
  const page = await browser.newPage({
    locale: 'ru-RU',
    reducedMotion: 'reduce',
    viewport: { width: 1200, height: 800 },
  })
  page.setDefaultTimeout(11000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route(
    (url) => url.origin !== db.base,
    (route) => route.abort()
  )
  const key = (stroke) => page.keyboard.press(stroke)
  const card = page.locator('.card-dialog[data-state=open]')
  const media = page.locator('.card-media[data-state=open]')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const screen = card.locator('.card-screen-toggle')
  const info = card.locator('.card-info-toggle')
  const side = card.locator('.detail-side')
  const field = card.getByRole('textbox', { name: 'Заметка' })
  const shelf = (id) => page.locator('.material[data-itemid="' + id + '"] .material-body')
  const full = async (target = card) => {
    await target.and(page.locator('.card-full')).waitFor()
    await page.waitForFunction(() => {
      const area = document.querySelector('.card-full[data-state=open]')?.getBoundingClientRect()
      return (
        area &&
        [area.x, area.y, area.width - innerWidth, area.height - innerHeight].every(
          (delta) => Math.abs(delta) < 1
        )
      )
    })
  }
  const normal = async (target = card) => {
    await target.and(page.locator(':not(.card-full)')).waitFor()
    await page.waitForFunction(() => !document.fullscreenElement)
  }
  const focusBody = async () =>
    field.evaluate((el) => {
      el.focus()
      el.setSelectionRange(0, 8)
    })
  const selection = () =>
    field.evaluate((el) => [document.activeElement === el, el.selectionStart, el.selectionEnd])
  await page.goto(db.url)
  await shelf(photo).click()
  await side.waitFor()
  assert.equal(await screen.getAttribute('aria-keyshortcuts'), 'Z')
  for (const options of [{ isComposing: true }, { repeat: true }, { ctrlKey: true }, { metaKey: true }]) {
    await card.dispatchEvent('keydown', { code: 'KeyZ', key: 'z', ...options })
  }
  await normal()
  await card.dispatchEvent('keydown', { code: 'KeyI', key: 'ш' })
  await side.waitFor({ state: 'hidden' })
  await key('z')
  await full()
  assert.equal(await info.getAttribute('aria-expanded'), 'false')
  await key('i')
  await side.waitFor()
  await key('ArrowLeft')
  await card.locator('.card-strip-thumb[data-card-id="' + second + '"][aria-current=true]').waitFor()
  await full()
  await key('ArrowRight')
  await card.locator('.card-cover').click()
  await media.locator('.image-viewer img').waitFor()
  await full(media)
  await button('К карточке').click()
  await full()
  await key('Escape')
  await normal()
  await side.waitFor()

  // The card toolbar must not steal the caret or remount an active editor.
  await button('Изменить').click()
  await focusBody()
  await screen.click()
  await full()
  assert.deepEqual(await selection(), [true, 0, 8])
  await info.click()
  await side.waitFor({ state: 'hidden' })
  assert.deepEqual(await selection(), [true, 0, 8])
  await key('ControlOrMeta+i')
  assert.equal(await field.inputValue(), '*Сравнить* свет')
  await key('ControlOrMeta+z')
  assert.equal(await field.inputValue(), note)
  await field.fill('')
  await key('z')
  await key('i')
  await full()
  assert.equal(await field.inputValue(), 'zi')
  assert.equal(await info.getAttribute('aria-expanded'), 'false')
  await key('Escape')
  await normal()
  assert.equal(await field.inputValue(), 'zi')
  await field.press('ControlOrMeta+Enter')
  await card.locator('.detail-text').getByText('zi', { exact: true }).waitFor()
  await key('Escape')
  await card.waitFor({ state: 'hidden' })
  assert.equal((await db.rpc('state')).items.find((item) => item.id === photo).body, 'zi')

  // Readers share the enclosing screen session. Leaving the session, the reader
  // and the card are three separate actions.
  await button('Добавить').click()
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles([
      { name: 'Свет.pdf', mimeType: 'application/pdf', buffer: twoPages() },
      { name: 'Планы.txt', mimeType: 'text/plain', buffer: Buffer.from(note) },
    ])
  await page.getByRole('dialog').getByRole('button', { name: 'Добавить · 2' }).click()
  for (const [title, open, content] of [
    ['Свет.pdf', 'Открыть PDF', '.pdf-page canvas'],
    ['Планы.txt', 'Читать', 'pre'],
  ]) {
    await button(title).click()
    await normal()
    await button(open).press('Enter')
    await media.locator(content).first().waitFor()
    assert.equal(await media.locator('.card-screen-toggle:focus').count(), 0)
    await key('Escape')
    await normal()
    await button(open).click()
    await media.locator(content).first().waitFor()
    await media.locator('.card-screen-toggle').click()
    await full(media)
    await key('Escape')
    await normal(media)
    await key('Escape')
    await normal()
    await key('Escape')
    await card.waitFor({ state: 'hidden' })
  }

  // With the platform API denied, retain an edge-to-edge workspace and all
  // keyboard behavior, including the user's remapped action.
  await page.addInitScript(() => {
    localStorage.setItem('polka.shortcuts', JSON.stringify({ zenCard: 'Shift+KeyZ' }))
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      value: () => Promise.reject(new Error('Disabled')),
    })
  })
  await page.reload()
  await shelf(photo).click()
  await key('z')
  await normal()
  await key('Shift+z')
  await full()
  assert.equal(await page.evaluate(() => !!document.fullscreenElement), false)
  assert.equal(await info.getAttribute('aria-expanded'), 'false')
  await page.setViewportSize({ width: 320, height: 568 })
  await full()
  for (const control of [screen, info, card.locator('[data-slot=dialog-close]')]) {
    const box = await control.boundingBox()
    assert.ok(box && box.x >= 0 && box.x + box.width <= 320)
  }
  await key('Shift+z')
  await normal()
  await card.dispatchEvent('keydown', { key: 'Я', code: 'KeyZ', shiftKey: true })
  await full()
  await card.locator('[data-slot=dialog-close]').click()
  await card.waitFor({ state: 'hidden' })
  await shelf(photo).click()
  await normal()
  assert.deepEqual(errors, [])
  console.log('Fullscreen card, independent details, editor, keyboard, readers and fallback passed')
} finally {
  await browser?.close()
  await db.stop()
}
