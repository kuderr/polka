import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, result, start } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 840 },
  colorScheme: 'light',
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
await page.addInitScript(() => {
  // Keep the clipboard and all external navigation inside this test.
  window.actions = []
  window.denials = 0
  window.open = (url) => {
    window.actions.push(['open', url])
    return null
  }
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        if (window.denyCopy) {
          window.denials++
          throw Error('Clipboard unavailable')
        }
        window.actions.push(['copy', text])
      },
    },
  })
})
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const menu = page.getByRole('menu')
const action = (name) => menu.getByRole('menuitem', { name, exact: true })
const dialog = page.getByRole('dialog')
const body = dialog.locator('.detail-text')
const cover = dialog.locator('.zoomable')
const viewer = dialog.locator('.image-viewer')
const source = 'https://example.test/card'
const reference = 'https://example.test/inline#anchor'
const plain = 'https://example.test/plain'
const photo = path.join(dir, 'public/examples/hall.jpg')
const right = async (target) => {
  await target.click({ button: 'right', ...(target === body && { position: { x: 5, y: 8 } }) })
  await menu.waitFor()
}
const choose = async (name) => {
  await action(name).click()
  await menu.waitFor({ state: 'hidden' })
}
const received = []
async function expectAction(name, text) {
  received.push([name, text])
  await page.waitForFunction((n) => window.actions.length >= n, received.length)
  assert.deepEqual(await page.evaluate(() => window.actions), received)
}
async function savePhoto(target) {
  await right(target)
  const [file] = await Promise.all([page.waitForEvent('download'), choose('Сохранить изображение')])
  assert.equal(file.suggestedFilename(), 'Lens.jpg')
  assert.deepEqual(await fs.readFile(await file.path()), await fs.readFile(photo))
}

try {
  await db.rpc('previews', { done: false })
  const note =
    `Selected phrase [Reference](${reference})\n${plain}. [Private](https://example.test/?pass=demo)` +
    '\nLens field notes'.repeat(60)
  await db.rpc('add', { items: [{ title: 'Lens', url: source, body: note }] })
  await page.goto(db.url)
  await button('Lens').click()

  const link = button('Reference', dialog)
  await link.press('Shift+F10')
  await action('Открыть').waitFor()
  await page.waitForFunction(() => !!document.activeElement?.closest('[role=menu]'))
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await page.waitForFunction((url) => document.activeElement?.title === url, reference)

  // Both secondary commands must return to the same mounted card. In
  // particular, closing Where it's used must not restart reading at the top.
  const actions = button('Ещё', dialog)
  const scroll = dialog.locator('.detail-pane:has(.detail-main) > [data-slot=scroll-area-viewport]')
  await scroll.evaluate((el) => {
    el.scrollTop = 500
  })
  for (const [group, command, target] of [
    ['Копирование и экспорт', 'Поделиться…', '.pack-header'],
    ['Ещё действия', 'Где используется', '.reference-places'],
  ]) {
    await actions.press('Enter')
    await action(group).press('ArrowRight')
    await action(command).press('Enter')
    await page.locator(target).waitFor()
    // The card underneath must ignore its Edit shortcut.
    await page.keyboard.press('Shift+e')
    await page.keyboard.press('Escape')
    await page.locator(target).waitFor({ state: 'hidden' })
    await actions.and(page.locator(':focus')).waitFor()
    assert.equal(await scroll.evaluate((el) => el.scrollTop), 500, command)
  }
  await scroll.evaluate((el) => {
    el.scrollTop = 0
  })

  // An earlier scroll can be delivered after the context menu has opened.
  // Only a new movement of the viewport should dismiss it.
  await right(body)
  await scroll.dispatchEvent('scroll')
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.ok(await menu.isVisible(), 'A delayed scroll at the opening offset must keep the menu open')
  await scroll.evaluate((el) => {
    el.scrollTop += 48
  })
  await menu.waitFor({ state: 'hidden' })
  await scroll.evaluate((el) => {
    el.scrollTop = 0
  })

  await right(body)
  await action('Копирование и экспорт').click()
  await choose('Скопировать ссылку на источник')
  await expectAction('copy', source)
  await right(body)
  await choose('Открыть источник')
  await expectAction('open', source)

  // Both entry points use the same Today action as the button on the card.
  await right(body)
  await choose('На сегодня')
  await button('Убрать из «На сегодня»', dialog).waitFor()
  await button('Ещё', dialog).click()
  await choose('Убрать из «На сегодня»')
  await button('На сегодня', dialog).waitFor()

  await right(link)
  assert.equal(await menu.getByRole('menuitem').count(), 2)
  await choose('Скопировать ссылку')
  await expectAction('copy', reference)
  await right(link)
  await choose('Открыть')
  await expectAction('open', reference)
  await right(button(plain, dialog))
  await choose('Скопировать ссылку')
  await expectAction('copy', plain)

  // Select just the first phrase. Right-clicking the note must copy that text, not its URL.
  await body.evaluate((element) => {
    const range = document.createRange()
    range.setStart(element.firstChild, 0)
    range.setEnd(element.firstChild, 'Selected phrase'.length)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await right(body)
  await choose('Скопировать')
  await expectAction('copy', 'Selected phrase')
  await page.evaluate(() => getSelection().removeAllRanges())

  await page.evaluate(() => (window.denyCopy = true))
  await right(link)
  await choose('Скопировать ссылку')
  const manual = page.getByRole('textbox', { name: 'Скопируй выделенный текст' })
  assert.equal(await manual.inputValue(), reference)
  await page.keyboard.press('Escape')
  await manual.waitFor({ state: 'hidden' })
  await right(button('Private', dialog))
  await choose('Скопировать ссылку')
  await page.waitForFunction(() => window.denials === 2)
  assert.equal(await manual.count(), 0, 'Private links must stay out of the fallback dialog')
  await page.evaluate(() => (window.denyCopy = false))

  await right(body)
  await choose('Изменить')
  const draft = dialog.locator('textarea')
  assert.equal(await draft.inputValue(), note)
  await draft.fill('Draft')
  const nativeMenu = await draft.evaluate((field) =>
    field.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
  )
  assert.ok(nativeMenu, 'Text fields must retain native editing commands')
  assert.equal(await menu.count(), 0)
  assert.equal(await draft.inputValue(), 'Draft')
  await button('Отмена', dialog).click()
  await button('Ещё', dialog).click()
  await action('Копирование и экспорт').press('Enter')
  await choose('Скопировать как Markdown')
  await expectAction('copy', `- [Lens](${source})`)

  await right(body)
  await action('Ещё действия').click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), choose('Загрузить обложку')])
  await chooser.setFiles(photo)
  await page.waitForFunction(() => document.querySelector('.zoomable img')?.naturalWidth > 0)
  await savePhoto(cover)
  await right(cover)
  assert.equal(await action('В корзину').count(), 0)
  await action('Обновить превью').waitFor()
  await choose('Увеличить изображение')
  await page.waitForFunction(() => document.querySelector('.image-viewer img')?.naturalWidth > 0)
  await right(viewer)
  await choose('Увеличить до 100%')
  await viewer.locator('.actual').waitFor()
  await right(viewer)
  await choose('Вписать в окно')
  await viewer.locator('.actual').waitFor({ state: 'hidden' })
  await savePhoto(viewer)
  await right(viewer)
  await choose('К карточке')
  await body.waitFor()

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 640 })
  await right(body)
  const box = await menu.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 360 && box.y >= 0 && box.y + box.height <= 640)
  await choose('В корзину')
  await dialog.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1280, height: 840 })
  await button('Главное меню').click()
  await choose('Корзина')
  await button('Lens').click()
  await right(cover)
  assert.equal(await action('Загрузить обложку').count(), 0)
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await right(body)
  assert.equal(await menu.getByRole('menuitem').count(), 1)
  await choose('Восстановить')
  await dialog.waitFor({ state: 'hidden' })
  const [item] = (await db.rpc('state')).items
  assert.ok(!item.trashed)
  assert.equal(item.body, note)

  // An unsaved board cannot issue an agent reference. Arrow navigation skips
  // the disabled command and still reaches the final export action.
  const release = Promise.withResolvers()
  const rpc = db.base + '/api/rpc'
  const isSave = (request) => request.url() === rpc && request.postDataJSON().op === 'saveBoard'
  const pause = async (route) => {
    if (isSave(route.request())) await release.promise
    await route.continue()
  }
  await page.route(rpc, pause)
  let saving
  try {
    await button('Главное меню').click()
    await choose('Входящие')
    await right(button('Lens'))
    ;[saving] = await Promise.all([page.waitForRequest(isSave), choose('На доску')])
    await page.locator('.node-card .live-open').click()
    await button('Ещё', dialog).press('Enter')
    // The pointer can leave an unrelated row as the menu settles under it.
    const first = action('Скопировать ссылку на источник').and(page.locator(':focus'))
    for (const prior of ['Переместить', 'Ещё действия']) {
      await action(prior).hover()
      if (prior === 'Ещё действия') await action('В другой список').waitFor()
      await action('Копирование и экспорт').press('ArrowRight')
      await first.waitFor()
      await page.mouse.move(0, 0)
      await first.waitFor()
      if (prior === 'Переместить') await page.keyboard.press('Escape')
    }
    const agent = action('Скопировать ID для агента')
    assert.equal(await agent.getAttribute('aria-disabled'), 'true')
    assert.equal(await agent.getAttribute('title'), 'Сначала сохрани доску')
    await action('Скопировать как Markdown').press('ArrowDown')
    await action('Сохранить как Markdown…').and(page.locator(':focus')).waitFor()
    await page.keyboard.press('ArrowDown')
    await action('Поделиться…').and(page.locator(':focus')).waitFor()
    await page.keyboard.press('Escape')
    await action('Копирование и экспорт').and(page.locator(':focus')).waitFor()
    await page.keyboard.press('Escape')
    await button('Ещё', dialog).and(page.locator(':focus')).waitFor()
  } finally {
    release.resolve()
    // The response is deliberately paused for the entire keyboard check.
    if (saving) assert.ok((await saving.response())?.ok())
    await page.unroute(rpc, pause)
  }
  assert.deepEqual(errors, [])
  console.log('DETAIL CONTEXT PASS · links, selection, editing, upload, original image, zoom and restore')
} catch (error) {
  await page.screenshot({ path: path.join(result, 'detail-context-error.png') })
  throw error
} finally {
  await browser.close()
  await db.stop()
}
