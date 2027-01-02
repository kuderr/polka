import assert from 'node:assert/strict'
import { launchBrowser, pressTab } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const widths = [320, 390, 760, 1140, 1440]
const viewport = '[data-slot=scroll-area-viewport]'

async function frame(dialog, expectedButtons) {
  const { header, close, footer, buttons, obscured, gap } = await dialog.evaluate((root) => {
    const box = (el) => el.getBoundingClientRect().toJSON()
    const header = root.querySelector('.detail-meta')
    const close = root.querySelector('[data-slot=dialog-close]')
    const labels = [...header.children].filter((el) => el !== close)
    const buttons = [...root.querySelectorAll('.detail-foot button')]
    const obscured = [close, ...buttons].filter((el) => {
      const { x, y, width, height } = box(el)
      return !el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    })
    return {
      header: box(header),
      close: box(close),
      gap: box(close).left - Math.max(...labels.map((el) => box(el).right)),
      footer: box(root.querySelector('.detail-foot')),
      buttons: buttons.map(box),
      obscured: obscured.map((el) => el.ariaLabel || el.innerText),
    }
  })
  const inside = (a, b) =>
    a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1
  assert.deepEqual(obscured, [], 'Close and footer buttons should receive clicks')
  assert.ok(inside(close, header), 'Close button outside the header')
  assert.ok(gap > 0, 'Metadata crowds the close button')
  assert.equal(buttons.length, expectedButtons)
  assert.ok(
    buttons.every((button) => inside(button, footer)),
    'Footer buttons clipped'
  )
  return { header, close, footer, buttons }
}

async function checkLayout(page, width) {
  const dialog = page.locator('.card-dialog')
  const close = dialog.locator('[data-slot=dialog-close]')
  await page.setViewportSize({ width, height: width < 760 ? 780 : 900 })
  await page.locator('.material-body').click()
  await dialog.locator('.detail-text').waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await dialog.locator('.detail-meta').count(), 1, 'Expected one fixed metadata row')
  assert.equal(await close.count(), 1)
  const initial = await frame(dialog, 4)
  if (width <= 755) {
    const bounds = await dialog.boundingBox()
    assert.ok(bounds && Math.abs(bounds.x) < 1 && Math.abs(bounds.width - width) < 1, JSON.stringify(bounds))
  }
  const plus = await dialog.locator('.extra-header .lucide-plus').evaluateAll((icons) =>
    icons.map((icon) => {
      const { x, width } = icon.getBoundingClientRect()
      return x + width / 2
    })
  )
  assert.equal(plus.length, 2)
  assert.ok(Math.abs(plus[0] - plus[1]) <= 1, 'Misaligned task and link buttons at ' + plus)

  // Radix keeps the inactive viewports in the DOM with display:contents.
  const panes = dialog.locator(viewport)
  const visible = await panes.evaluateAll((nodes) =>
    nodes
      .filter((el) => el.clientHeight)
      .map((el) => ({
        box: el.getBoundingClientRect().toJSON(),
        overflow: el.scrollWidth - el.clientWidth,
        extent: el.scrollHeight - el.clientHeight,
        main: !!el.querySelector('.detail-main'),
        side: !!el.querySelector('.note-extras'),
      }))
  )
  assert.deepEqual(
    visible.map(({ main, side }) => [main, side]),
    width < 760
      ? [[true, true]]
      : [
          [true, false],
          [false, true],
        ]
  )
  await close.focus()
  for (const [index, { box, extent, overflow }] of visible.entries()) {
    assert.ok(box.top >= initial.header.bottom - 1 && box.bottom <= initial.footer.top + 1)
    assert.ok(overflow <= 1, 'Horizontal overflow in card pane')
    assert.ok(extent > 100, 'The fixture should overflow each active pane')
    await pressTab(page)
    const focused = await panes.evaluateAll((nodes) =>
      nodes.filter((el) => el.clientHeight).indexOf(document.activeElement)
    )
    assert.equal(focused, index, 'Tab should focus each scrollable pane in order')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, extent + 100)
    await page.waitForFunction(() => {
      const el = document.activeElement
      return el.scrollTop + el.clientHeight >= el.scrollHeight - 1
    })
    assert.ok(
      await panes.evaluateAll((nodes) => nodes.every((el) => el.matches(':focus') || !el.scrollTop)),
      'Wheel also scrolled the other pane'
    )
    assert.deepEqual(await frame(dialog, 4), initial)
    await page.keyboard.press('Home')
    await page.waitForFunction(() => document.activeElement.scrollTop === 0)
    assert.deepEqual(await frame(dialog, 4), initial)
  }
  await pressTab(page)
  await dialog.locator('.card-folder:focus').waitFor()
  await pressTab(page)
  await page.waitForFunction(() => {
    const el = document.activeElement
    const { x, y, width, height } = el.getBoundingClientRect()
    return (
      el.matches('.extra-header .extra-add') &&
      el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    )
  })
  assert.deepEqual(await frame(dialog, 4), initial)
  await dialog.getByRole('button', { name: 'Изменить', exact: true }).click()
  await dialog.locator('.note-editor').waitFor()
  await frame(dialog, 2)
  await close.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement?.matches('.material-body'))
}

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const body = [
    'Заметка о свете и композиции. '.repeat(225),
    '- [ ] Выбрать ракурс',
    '- [x] Сравнить кадры',
    ...Array.from({ length: 18 }, (_, i) => 'https://example.org/lesson-' + i),
  ].join('\n')
  await db.rpc('add', {
    items: [{ title: 'Длинное название '.repeat(10), url: 'https://example.org/', body }],
  })
  browser = await launchBrowser({ classicScrollbars: true })
  const page = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route(
    (url) => url.origin !== db.base,
    (route) => route.abort('blockedbyclient')
  )
  await page.goto(db.url)
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme })
    await page.waitForFunction(
      (dark) => document.documentElement.classList.contains('dark') === dark,
      colorScheme === 'dark'
    )
    for (const width of widths) {
      try {
        await checkLayout(page, width)
      } catch (error) {
        throw new Error('Card at ' + width + 'px, ' + colorScheme, { cause: error })
      }
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'CARD LAYOUT PASS · fixed header and footer, aligned actions, wheel and keyboard, light and dark at ' +
      widths
  )
} finally {
  await browser?.close()
  await db.stop()
}
