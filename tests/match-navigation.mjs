import assert from 'node:assert/strict'
import { fresh, start } from './fixture.mjs'

// Called by long-notes.mjs after the compact catalog and body-query tests.
export async function verifyPassages(browser, db) {
  const hidden = { state: 'hidden' }
  const state = await db.rpc('state')
  const generation = state.generation ?? state.identity
  const { id: folder } = await db.rpc('folder', { name: 'Павильон', generation })
  const { id: tag } = await db.rpc('createTag', { name: 'Свет', generation })
  const prefix = Array.from(
    { length: 90 },
    (_, i) => '## Урок ' + i + '\n\nПодобрать ракурс и свет.\n\n'
  ).join('')
  const body = [
    prefix,
    '🧭 [Сумерки](https://example.org/street) в городе.',
    'Проверить **СУМЕРКИ** в отражении.',
    '```text\n' + ' — '.repeat(60) + 'сумерки\n```',
    '<img src="bad" onerror="throw Error()">',
    ...Array.from({ length: 27 }, (_, i) => '- [ ] Выдержка ' + i),
    '- [x] Сравнить сумерки в городе',
    ...Array.from({ length: 21 }, (_, i) => '- [Урок ' + i + '](https://example.org/' + i + ')'),
    '- [Сумерки у реки](https://example.org/river)',
  ].join('\n\n')
  const query = '#Свет сумерки'
  const { ids } = await db.rpc('add', {
    generation,
    folder,
    items: Array.from({ length: 210 }, (_, i) => ({
      title: 'Панорама ' + (i + 1),
      body,
      tag_ids: [tag],
    })),
  })
  const {
    ids: [link],
  } = await db.rpc('add', {
    generation,
    items: [
      { title: 'Ночная съёмка', url: 'https://example.org/photography/bluehour?token=private-for-test' },
    ],
  })
  const upload = await fetch(db.base + '/api/file?name=' + encodeURIComponent('Спектр света.txt'), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: 'Сетка кадров',
  })
  assert.equal(upload.status, 200)
  const {
    ids: [file],
  } = await upload.json()
  await db.rpc('edit', { id: file, generation, title: 'Пробный снимок' })
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 835 },
    reducedMotion: 'reduce',
    hasTouch: true,
  })
  const errors = []
  const reads = []
  const searches = []
  let fail = false
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(10500)
  await page.route(
    (url) => url.origin !== db.base,
    (route) => route.abort('blockedbyclient')
  )
  await page.route(db.base + '/api/rpc', async (route) => {
    const data = route.request().postDataJSON()
    if (data.op === 'bodySearch') searches.push(data.terms)
    if (data.op === 'cardBody') {
      reads.push(data.id)
      assert.equal(data.generation, generation)
      if (fail) {
        fail = false
        return route.fulfill({ status: 503, json: { error: 'Ошибка загрузки' } })
      }
    }
    return route.continue()
  })

  const search = page.locator('.quick-search input')
  const dialog = page.locator('.card-dialog')
  const bar = dialog.locator('.card-passages')
  const hit = dialog.locator('mark[data-active]')
  const press = (key) => page.keyboard.press(key)
  const focus = (el) => el.and(page.locator(':focus')).waitFor()
  const card = (id) => page.locator(`[data-itemid="${id}"] .material-body`)
  const ready = () => page.locator('.quick-search[aria-busy=false]').waitFor()
  const settle = () =>
    page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const current = async (target, index, text, count = 5) => {
    await hit.waitFor()
    assert.equal(await hit.textContent(), text)
    if (count) assert.equal(await bar.locator('.passage-count').textContent(), `${index} из ${count}`)
    assert.equal(await hit.evaluate((el, selector) => !!el.closest(selector), target), true)
    assert.ok(
      await hit.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const shell = el.closest('.detail-shell')
        const top = shell.querySelector('.detail-meta').getBoundingClientRect().bottom
        const bottom = shell.querySelector('.detail-foot').getBoundingClientRect().top
        if (rect.top < top || rect.bottom > bottom || rect.left < 0 || rect.right > innerWidth) return false
        return (
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('mark') === el
        )
      }),
      'The active match must be visible, including in horizontally scrolling code'
    )
  }
  async function holdBody(id) {
    await page.evaluate((id) => {
      const read = Response.prototype.json
      Response.prototype.json = async function () {
        const data = await read.call(this)
        if (data?.id === id && typeof data.body === 'string') {
          Response.prototype.json = read
          await new Promise((resolve) => (window.deliverBody = resolve))
        }
        return data
      }
    }, id)
    await card(id).press('Enter')
    await page.waitForFunction(() => !!window.deliverBody)
    await page.getByText('Загружаю заметку…', { exact: true }).waitFor()
  }
  async function deliverBody() {
    await page.evaluate(() => {
      window.deliverBody()
      delete window.deliverBody
    })
    await settle()
  }

  await page.goto(await db.link())
  await card(link).waitFor()
  await press('ControlOrMeta+k')
  await search.fill(query)
  await ready()
  await card(ids.at(-1)).waitFor()
  assert.deepEqual(searches, [['сумерки']])
  assert.deepEqual(reads, [])
  assert.ok((await page.locator('.material').count()) < ids.length)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight * 0.53))
  await settle()
  const id = await page.evaluate(() =>
    Number(
      [...document.querySelectorAll('.material')].find((item) => {
        const { top, bottom } = item.getBoundingClientRect()
        return top > 95 && bottom < innerHeight - 80
      }).dataset.itemid
    )
  )
  await card(id).press('Space')
  await focus(card(id))
  await settle()
  const anchor = () =>
    card(id).evaluate((el) => [
      scrollY,
      el.getBoundingClientRect().top,
      el.closest('article').classList.contains('selected'),
    ])
  const original = await anchor()
  assert.ok(original[0] > 1000 && original[2])

  // A selection made on the shelf is a separate layer from the query.
  await press('Escape')
  await page.locator('.shelf-selection').waitFor(hidden)
  assert.equal(await search.inputValue(), query)
  await card(id).press('Space')
  await settle()
  assert.deepEqual(await anchor(), original)

  await holdBody(id)
  // The dialog returns focus before its deferred cleanup finishes. Press
  // Escape again in that gap, as soon as the shelf receives the next key.
  await card(id).evaluate((el) => {
    el.addEventListener(
      'focus',
      () => {
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
        )
      },
      { once: true }
    )
  })
  await press('Escape')
  await focus(card(id))
  await settle()
  assert.deepEqual(await anchor(), [original[0], original[1], false], 'Keep the newer shelf selection')
  assert.equal(await search.inputValue(), query)
  await card(id).press('Space')
  await settle()
  assert.deepEqual(await anchor(), original)
  fail = true
  await card(id).press('Enter')
  await page.getByRole('alert').waitFor()
  await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  await current('.inline-link', 1, 'Сумерки')
  await focus(bar)
  await bar.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await current('.inline-link', 1, 'Сумерки')
  await press('Enter')
  await current('strong', 2, 'СУМЕРКИ')
  await deliverBody()
  await current('strong', 2, 'СУМЕРКИ')
  assert.deepEqual(reads, [id, id, id])
  await press('Enter')
  await current('pre code', 3, 'сумерки')
  await press('Shift+Enter')
  await current('strong', 2, 'СУМЕРКИ')
  const next = bar.getByRole('button', { name: 'Следующее совпадение' })
  const previous = bar.getByRole('button', { name: 'Предыдущее совпадение' })
  await next.click()
  await next.click()
  await current('.task-text', 4, 'сумерки')
  assert.equal(await dialog.locator('.task-line').count(), 26)
  await next.click()
  await current('.resource-info', 5, 'Сумерки')
  assert.equal(await dialog.locator('.note-resource').count(), 21)
  assert.equal(await dialog.locator('.detail-text img').count(), 0)
  await next.click()
  await current('.inline-link', 1, 'Сумерки')
  await previous.click()
  await current('.resource-info', 5, 'Сумерки')
  await dialog.getByRole('button', { name: 'Изменить', exact: true }).click()
  const editor = dialog.getByRole('textbox', { name: 'Заметка', exact: true })
  assert.equal(await editor.inputValue(), body)
  assert.equal(await dialog.locator('mark').count(), 0)
  await editor.press('Enter')
  await editor.fill(body)
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  await current('.resource-info', 5, 'Сумерки')
  await press('Escape')
  await focus(card(id))
  assert.deepEqual(await anchor(), original)
  assert.equal(await search.inputValue(), query)

  // A refresh while the dialog owns focus temporarily removes every partial
  // result and unmounts the virtual window. Keep the same ID and pixel anchor.
  await card(id).press('Enter')
  await current('.inline-link', 1, 'Сумерки')
  const refreshed = page.waitForResponse(
    (response) =>
      response.url() === db.base + '/api/rpc' && response.request().postDataJSON().op === 'bodySearch'
  )
  await db.rpc('add', { generation, items: [{ body: 'Новая карточка в другом окне' }] })
  await refreshed
  await ready()
  await press('Escape')
  await focus(card(id))
  await settle()
  assert.deepEqual(await anchor(), original)
  await press('Escape')
  await page.locator('.shelf-selection').waitFor(hidden)
  assert.equal(await search.inputValue(), query)
  await press('Escape')
  await search.waitFor(hidden)

  await press('ControlOrMeta+k')
  await search.fill(query)
  await ready()
  const first = ids.at(-1)
  // Selecting and deselecting a result should not fetch its full text.
  const beforeClick = reads.length
  await card(first).click({ modifiers: ['Shift'] })
  await page.locator(`[data-itemid="${first}"].selected`).waitFor()
  await card(first).click()
  await page.locator(`[data-itemid="${first}"].selected`).waitFor(hidden)
  await settle()
  assert.equal(reads.length, beforeClick)
  // Holding the pointer lets the shelf prepare drag data before click.
  // Opening the same search result must reuse that complete, verified note.
  await card(first).click({ delay: 120 })
  await current('.inline-link', 1, 'Сумерки')
  assert.deepEqual(reads.slice(beforeClick), [first])
  await press('Escape')
  await focus(card(first))

  // A scrollbar drag or an assistive scroll can move the text before the
  // Markdown worker replies, without any wheel or key event in the dialog.
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      if (typeof message !== 'string' || !message.includes('## Урок'))
        return send.call(this, message, ...args)
      Worker.prototype.postMessage = send
      window.resumeMarkup = () => send.call(this, message, ...args)
    }
  })
  await card(first).press('Enter')
  await page.waitForFunction(() => window.resumeMarkup)
  await dialog.evaluate((el) => {
    const panes = [...el.querySelectorAll('[data-slot=scroll-area-viewport]')]
    const scroll = panes.find((pane) => pane.scrollHeight > pane.clientHeight + 600)
    scroll.scrollTop = 500
    window.readingPane = scroll
    window.resumeMarkup()
    delete window.resumeMarkup
  })
  await hit.waitFor()
  await settle()
  assert.equal(await page.evaluate(() => window.readingPane.scrollTop), 500)
  await page.evaluate(() => delete window.readingPane)
  await next.click()
  await current('strong', 2, 'СУМЕРКИ')
  await press('Escape')
  await focus(card(first))

  // Changing the active card and query must detach a delayed body's continuation.
  await holdBody(first)
  await press('Escape')
  await focus(card(first))
  await search.fill('bluehour')
  await search.press('Enter')
  await current('.card-passages[data-field=url]', 1, 'bluehour', 1)
  await deliverBody()
  await current('.card-passages[data-field=url]', 1, 'bluehour', 1)
  assert.equal(await dialog.locator('.detail-title').textContent(), 'Ночная съёмка')
  assert.ok(!(await bar.textContent()).includes('token'))
  await press('Escape')
  await focus(search)

  // A new revision of the same item replaces the loading view. Its old body
  // and highlights cannot take over, even when the response was decoded.
  await search.fill(query)
  await ready()
  await holdBody(first)
  const row = (await db.rpc('state', { incremental: true, bodyPreview: 2 })).items.find(
    (item) => item.id === first
  )
  await db.rpc('edit', {
    generation,
    id: first,
    version: row.updated,
    title: 'Обновлённый этюд',
    body: 'Сумерки в порту',
  })
  await dialog.getByText('Сумерки в порту', { exact: true }).waitFor()
  await deliverBody()
  assert.equal(await dialog.locator('.detail-text').textContent(), 'Сумерки в порту')
  assert.equal(await bar.count(), 0)
  await press('Escape')
  await focus(card(first))

  await page.setViewportSize({ width: 360, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' })
  await ready()
  await card(ids.at(-2)).tap()
  await hit.waitFor()
  await dialog.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)))
  await current('.inline-link', 1, 'Сумерки')
  await previous.tap()
  await current('.resource-info', 5, 'Сумерки')
  await previous.tap()
  await current('.task-text', 4, 'сумерки')
  await previous.tap()
  await current('pre code', 3, 'сумерки')
  assert.ok(await bar.evaluate((node) => node.scrollWidth <= node.clientWidth))
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).tap()
  await focus(card(ids.at(-2)))
  await search.fill('спектр')
  await search.press('Enter')
  await current('.card-passages[data-field=filename]', 1, 'Спектр', 1)
  await press('Escape')
  await focus(search)
  await search.fill('павильон')
  await search.press('Enter')
  await current('.card-passages[data-field=folder]', 0, 'Павильон', 0)
  assert.equal(await bar.locator('.passage-count').count(), 0)
  await press('Escape')
  await focus(search)

  await search.fill('#Свет')
  await ready()
  await card(first).press('Enter')
  await dialog.waitFor()
  assert.equal(await bar.count(), 0)
  await press('Escape')
  await dialog.waitFor(hidden)

  // A restore can reuse the same numeric card ID. Cancel the previous load,
  // replace a disposable library, and resolve it only after the new card opens.
  const other = await start(await fresh())
  try {
    await other.rpc('previews', { done: false })
    const before = await other.rpc('state', { incremental: true })
    const {
      ids: [old],
    } = await other.rpc('add', { items: [{ title: 'Вид с моста', body }] })
    await page.unrouteAll({ behavior: 'wait' })
    await page.route(
      (url) => url.origin !== other.base,
      (route) => route.abort('blockedbyclient')
    )
    await page.goto(other.url)
    await card(old).waitFor()
    await press('ControlOrMeta+k')
    await search.fill('сумерки')
    await ready()
    await holdBody(old)
    await press('Escape')
    await focus(card(old))
    await press('Escape')
    await search.waitFor(hidden)
    await other.rpc('trash', { ids: [old], trashed: true })
    await other.rpc('purge', { ids: [old] })
    await card(old).waitFor(hidden)
    const backup = await fetch(db.base + '/api/backup', { headers: { Authorization: 'Bearer ' + db.key } })
    assert.equal(backup.status, 200)
    const restored = await fetch(other.base + '/api/restore', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + other.key },
      body: await backup.arrayBuffer(),
    })
    assert.equal(restored.status, 200)
    const after = await other.rpc('state', { incremental: true })
    assert.notEqual(after.generation ?? after.identity, before.generation ?? before.identity)
    await card(link).waitFor()
    await press('ControlOrMeta+k')
    await search.fill('справка')
    await ready()
    await card(old).press('Enter')
    await current('.detail-text', 1, 'Справка', 1)
    await deliverBody()
    await current('.detail-text', 1, 'Справка', 1)
    assert.equal(await dialog.locator('.detail-title').textContent(), 'Введение')
  } finally {
    await page.close()
    await other.stop()
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASSAGES PASS · 210 matches, virtual return, delayed revision, retry, keyboard, touch and Markdown'
  )
}
