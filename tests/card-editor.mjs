import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const title = 'Практика'
  const original = 'Сравнить планы'
  const lesson = 'https://example.org/lesson#t=23s'
  const image = 'https://example.org/night.jpg'
  const local = 'https://example.org/forest'
  const {
    ids: [id, covered],
  } = await db.rpc('add', {
    items: [
      { title, body: original },
      { title: 'Лес', url: local },
    ],
  })
  const saved = async () => (await db.rpc('state')).items.find((item) => item.id === id)
  const cover = await fetch(db.base + '/api/file?cover=' + covered + '&name=forest.jpg&plan=0&folder=0', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: await readFile(path.join(dir, 'public/examples/forest.jpg')),
  })
  assert.equal(cover.status, 200)

  browser = await launchBrowser()
  const context = await browser.newContext({ locale: 'ru-RU', reducedMotion: 'reduce' })
  context.setDefaultTimeout(8500)
  const errors = []
  const lookups = []
  const downloads = []
  context.on('page', (page) => page.on('pageerror', (err) => errors.push(err.message)))
  await context.route(
    (url) => url.origin !== db.base,
    (route) => {
      const host = new URL(route.request().url()).hostname
      if (host === 'example.org' || host === '127.0.0.1') errors.push('Direct request to a note URL')
      return route.abort('blockedbyclient')
    }
  )
  // Let the real server read its local cache. Never forward a fetch to a saved site.
  await context.route(db.base + '/api/link-preview', (route) => {
    const { url, fetch } = route.request().postDataJSON()
    lookups.push(url)
    if (fetch === false) return route.continue()
    downloads.push(url)
    return route.abort('internetdisconnected')
  })

  const page = await context.newPage()
  const dialog = page.getByRole('dialog')
  const button = (name, root = dialog) => root.getByRole('button', { name, exact: true })
  const field = dialog.getByRole('textbox', { name: 'Заметка' })
  const markdown = dialog.locator('.note-markdown')
  const side = dialog.locator('.extra-form input')
  const task = (name) => dialog.getByRole('checkbox', { name, exact: true })
  const resource = (url) => dialog.locator('.resource-main[title="' + url + '"]')
  const select = async (text) => {
    const start = (await field.inputValue()).indexOf(text)
    assert.ok(start >= 0, 'Missing text to select: ' + text)
    await field.evaluate(
      (el, [from, to]) => {
        el.focus()
        el.setSelectionRange(from, to)
      },
      [start, start + text.length]
    )
  }
  async function edit(name) {
    await button(name, page).click()
    await button('Изменить').click()
    await field.waitFor()
  }
  await page.goto(db.url)
  await edit(title)

  // A toolbar edit participates in native text undo. Shortcuts stay inside the textarea.
  await select('планы')
  await button('Полужирный').click()
  assert.equal(await field.inputValue(), 'Сравнить **планы**')
  await field.press('ControlOrMeta+z')
  assert.equal(await field.inputValue(), original)
  await select('планы')
  await field.press('ControlOrMeta+i')
  await select('Сравнить')
  await field.press('ControlOrMeta+b')
  assert.equal(await field.inputValue(), '**Сравнить** *планы*')
  await button('Просмотр').click()
  assert.equal(await markdown.locator('strong').innerText(), 'Сравнить')
  assert.equal(await markdown.locator('em').innerText(), 'планы')
  await button('Изменить текст').click()
  await select('планы')
  await field.press('ControlOrMeta+k')
  await page.keyboard.insertText(lesson)
  assert.equal(await field.inputValue(), '**Сравнить** *[планы](' + lesson + ')*')

  await field.fill('Проверить свет')
  await button('Список задач').click()
  await task('Проверить свет').click()
  await field.press('End')
  await field.press('Enter')
  assert.equal(await field.inputValue(), '- [x] Проверить свет\n- [ ] ')
  await page.keyboard.insertText('Снять кадр')
  await field.press('Enter')
  await field.press('Enter')
  await page.keyboard.insertText('Итог')
  assert.equal(await field.inputValue(), '- [x] Проверить свет\n- [ ] Снять кадр\nИтог')
  assert.equal(await task('Снять кадр').isChecked(), false)
  await button('Отмена').click()
  await button('Изменить').click()
  assert.equal(await field.inputValue(), original)

  const prose = 'См. [урок](' + lesson + '), затем сравнить с ' + lesson + '.'
  const skip = 'TODO: Оставить как есть'
  const html = '<img src="https://example.org/raw.jpg" onerror="window.noteRan=true">'
  const unsafe = '[опасно](javascript:void(0))'
  const rest = [skip, '', html, '', unsafe, '', '```', 'TODO: Пример', '```'].join('\n')
  const draft = ['## Свет', prose, 'TODO: Снять кадр', rest].join('\n')
  const cleaned = ['## Свет', prose, '- [урок](' + lesson + ')', '- [ ] Снять кадр', rest].join('\n')
  await field.fill(draft)
  await button('Причесать').click()
  const review = dialog.locator('.note-review')
  assert.equal(await review.getByRole('checkbox').count(), 3)
  await review.locator('label').filter({ hasText: skip }).getByRole('checkbox').click()
  await button('Применить · 2').click()
  assert.equal(await field.inputValue(), cleaned)
  await resource(lesson).waitFor()
  assert.equal(await dialog.locator('.note-resource').count(), 1)
  await task('Снять кадр').waitFor()
  assert.equal((await saved()).body, original)

  async function checkMarkdown() {
    await markdown.waitFor()
    assert.equal(await markdown.getByRole('heading').innerText(), 'Свет')
    assert.equal(await button('урок', markdown).getAttribute('title'), lesson)
    const text = await markdown.textContent()
    for (const literal of [html, unsafe, skip, 'TODO: Пример']) assert.ok(text.includes(literal), literal)
    assert.equal(await markdown.locator('img, script, a, iframe, [onerror]').count(), 0)
    assert.equal(await page.evaluate(() => !!window.noteRan), false)
  }
  await button('Просмотр').click()
  await checkMarkdown()
  await button('Изменить текст').click()

  // Reject the whole batch, even when the first link is valid.
  await button('Добавить ссылку').click()
  for (const url of [
    'javascript:void(0)',
    'http://127.0.0.1/x',
    'https://example.org/?token=demo',
    'https://user:pass@example.org/x',
  ]) {
    await side.fill(local + ' ' + url)
    await side.press('Enter')
    await dialog.getByText('Используй публичную ссылку без пароля и ключей').waitFor()
    assert.equal(await side.getAttribute('aria-invalid'), 'true')
    assert.equal(await field.inputValue(), cleaned)
  }
  await side.fill(local + ' ' + image)
  await side.press('Enter')
  const body = cleaned + '\n- ' + local + '\n- ![](' + image + ')'
  assert.equal(await field.inputValue(), body)
  await resource(local).scrollIntoViewIfNeeded()
  await resource(local)
    .locator('img[src]')
    .evaluate((img) => img.decode())
  await resource(image).waitFor()
  await field.press('ControlOrMeta+Enter')
  await button('Изменить').waitFor()
  await checkMarkdown()
  assert.equal((await saved()).body, body)
  assert.deepEqual(new Set(lookups), new Set([lesson, image]))
  assert.deepEqual(downloads, [])

  // Escape can keep an unsaved side draft or discard it without changing the note.
  await button('Добавить задачу').click()
  await side.fill('Черновик')
  await side.press('Escape')
  await button('Нет').click()
  assert.equal(await side.inputValue(), 'Черновик')
  await side.press('Escape')
  await button('Да, закрыть').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await saved()).body, body)

  // With previews enabled only a saved new link or an explicit retry can request a download.
  await db.rpc('previews', { done: true })
  await page.reload()
  await edit(title)
  assert.equal(await field.inputValue(), body)
  const extra = 'https://example.org/new'
  await field.fill(body + '\n- ' + extra)
  await resource(extra).waitFor()
  assert.deepEqual(downloads, [])
  const fetchPreview = (req) => req.url().endsWith('/api/link-preview') && req.postDataJSON().fetch
  await Promise.all([page.waitForEvent('requestfailed', fetchPreview), button('Сохранить').click()])
  await button('Изменить').waitFor()
  assert.deepEqual(downloads, [extra])
  assert.equal((await saved()).body, body + '\n- ' + extra)
  await button('Ещё · new').click()
  await page.getByRole('menuitem', { name: 'Обновить превью' }).click()
  await page.getByText('Не удалось получить превью').waitFor()
  assert.deepEqual(downloads, [extra, extra])

  // Receive a competing edit while the local editor is still open, then try a stale save.
  await button('Изменить').click()
  await field.fill('Моя версия')
  const other = await context.newPage()
  await other.goto(db.base)
  await button(title, other).click()
  const second = other.getByRole('dialog')
  await button('Изменить', second).click()
  const renamed = 'Новая версия'
  await second.getByRole('textbox', { name: 'Название' }).fill(renamed)
  await second.getByRole('textbox', { name: 'Заметка' }).fill('Сохранено в другом окне')
  await button('Сохранить', second).click()
  await button('Изменить', second).waitFor()
  await page.bringToFront()
  await page.locator('.material').filter({ hasText: renamed }).waitFor()
  assert.equal(await field.inputValue(), 'Моя версия')
  await button('Сохранить').click()
  await page.getByText(/Материал изменился в другом окне/).waitFor()
  assert.equal(await field.inputValue(), 'Моя версия')
  const persisted = await saved()
  assert.equal(persisted.title, renamed)
  assert.equal(persisted.body, 'Сохранено в другом окне')
  await button('Отмена').click()
  assert.equal(await dialog.locator('.detail-text').innerText(), persisted.body)
  assert.deepEqual(errors, [])
  console.log(
    'CARD EDITOR PASS · formatting, undo, tasks, selective cleanup, safe Markdown, previews, cancel and concurrent edits'
  )
} finally {
  await browser?.close()
  await db.stop()
}
