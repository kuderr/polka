import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const title = 'Полный конспект'
  const url = 'https://example.org/lesson?t=45'
  const tags = ['Код 3D', 'Референсы']
  const body = [
    '## Теория',
    '- [x] Сборка',
    '- [ ] Проверка',
    '```cpp',
    'class Lamp { bool lit = false; };',
    '```',
    'Длинная заметка с Unicode 🧭 и **форматированием**.\n'.repeat(1800),
    '- [Источник](https://example.org/reference)',
    '- [Источник](https://example.org/reference)',
    'Последняя строка · 学 · Е\u0308жик 🎨',
  ].join('\n')
  const privateBody = 'Личные записи\nPassword = synthetic'
  const {
    ids: [longNote, shortNote, privateNote, blocked, raceNote],
  } = await db.rpc('add', {
    items: [
      { title, url, body, tag_names: tags },
      { title: 'Короткая заметка', body: 'Проверка версии', tag_names: tags },
      { title: 'Только для меня', url: 'https://example.org/?token=test', body: privateBody },
      { title: 'Проверка ключа', body: 'Синтетическая проверка\n' + db.key },
      { title: 'Отложенный экспорт', body: 'Исходный текст', tag_names: tags },
    ],
  })
  const initial = await db.rpc('state')
  const generation = initial.generation ?? initial.identity
  const row = (id) => initial.items.find((item) => item.id === id)
  const expected = (include = false) =>
    `# ${title}\n\n<${url}>\n\n` + (include ? tags.map((tag) => '#' + tag).join(' · ') + '\n\n' : '') + body

  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 840 },
  })
  page.setDefaultTimeout(7500)
  const errors = []
  let downloads = 0
  page.on('pageerror', (error) => errors.push(error.stack || error.message))
  page.on('download', () => downloads++)
  await page.route(
    (address) => address.protocol !== 'blob:' && address.origin !== db.base,
    (route) => route.abort('blockedbyclient')
  )
  let truncateNext = false
  await page.route(db.base + '/api/rpc', (route) => {
    const data = route.request().postDataJSON()
    if (truncateNext && data.op === 'cardBody' && data.id === longNote) {
      truncateNext = false
      return route.fulfill({
        json: { id: longNote, updated: row(longNote).updated, body: body.slice(0, 40) },
      })
    }
    return route.continue()
  })
  await page.addInitScript(() => {
    localStorage.setItem('polka.language', 'ru')
    window.writes = []
    window.copyAttempts = 0
    window.copyFinished = 0
    window.clipboardMode = 'allow'
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copyAttempts++
          try {
            if (window.clipboardMode === 'deny') throw Error('Simulated clipboard denial')
            if (window.clipboardMode === 'hold')
              await new Promise((resolve, reject) => {
                window.deliverCopy = resolve
                window.rejectCopy = () => reject(Error('Simulated late clipboard denial'))
              })
            window.writes.push(text)
          } finally {
            window.copyFinished++
          }
        },
        readText: async () => {
          throw Error('The test must not read the clipboard')
        },
      },
    })
  })
  const hidden = { state: 'hidden' }
  const dialog = page.getByRole('dialog', { name: 'Сохранить как Markdown', exact: true })
  const manual = page.getByRole('dialog', { name: 'Скопируй выделенный текст', exact: true })
  const button = (name, parent = dialog) => parent.getByRole('button', { name, exact: true })
  const command = (name) => page.getByRole('menuitem', { name, exact: true })
  const card = (id) => page.locator(`[data-itemid="${id}"] .material-body`)
  let calls = 0
  let denied = 0
  async function written(text) {
    await page.waitForFunction((count) => window.writes.length >= count, ++calls)
    const writes = await page.evaluate(() => window.writes)
    assert.equal(writes.length, calls)
    assert.equal(writes.at(-1), text)
    assert.equal(downloads, 0, 'Copy must not request a file download')
  }
  async function ask(id, ready = true) {
    if (page.viewportSize().width === 360) {
      // Use the phone's visible actions button. A right-click after reflow
      // can open a context menu just before the resize scroll dismisses it.
      await page
        .locator(`[data-itemid="${id}"] .item-actions`)
        .getByRole('button', { name: /^Действия ·/ })
        .click()
    } else {
      await card(id).scrollIntoViewIfNeeded()
      await settle()
      await card(id).click({ button: 'right' })
    }
    await command('Копирование и экспорт').click()
    await command('Сохранить как Markdown…').click()
    await dialog.waitFor()
    if (ready) await button('Скопировать').waitFor()
  }
  const focusOnCard = (id) =>
    page.waitForFunction(
      (id) => document.activeElement?.closest('[data-itemid]')?.dataset.itemid === String(id),
      id
    )
  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))

  await page.goto(db.url)
  await card(longNote).waitFor()
  // Preserve the existing compact action: it must never disclose the full body.
  await card(longNote).click({ button: 'right' })
  await command('Копирование и экспорт').click()
  await command('Скопировать как Markdown').click()
  await written(`- [${title}](${url})`)

  // A decoded but delayed full-body response cannot copy anything after Cancel or Escape.
  for (const method of ['button', 'Escape']) {
    await page.evaluate((id) => {
      delete window.deliverBody
      const read = Response.prototype.json
      Response.prototype.json = async function () {
        const data = await read.call(this)
        if (data?.id === id && typeof data.body === 'string') {
          Response.prototype.json = read
          await new Promise((resolve) => (window.deliverBody = resolve))
        }
        return data
      }
    }, longNote)
    await ask(longNote, false)
    await page.waitForFunction(() => !!window.deliverBody)
    await dialog.getByRole('status').waitFor()
    assert.equal(await button('Скопировать').count(), 0)
    if (method === 'Escape') await page.keyboard.press('Escape')
    else await button('Отмена').click()
    await dialog.waitFor(hidden)
    await page.evaluate(() => window.deliverBody())
    await settle()
    assert.equal(await page.evaluate(() => window.copyAttempts), calls)
    await focusOnCard(longNote)
  }

  // A catalog excerpt is not a complete document, even after a successful RPC.
  truncateNext = true
  await ask(longNote, false)
  await dialog.getByRole('alert').waitFor()
  assert.equal(await button('Скопировать').count(), 0)
  await button('Отмена').click()
  await dialog.waitFor(hidden)
  assert.equal(await page.evaluate(() => window.copyAttempts), calls)
  await focusOnCard(longNote)

  await ask(longNote)
  await dialog.getByText(/В файл войдёт весь текст заметки, включая личные записи/).waitFor()
  const include = dialog.getByRole('checkbox', { name: 'Включить теги', exact: true })
  assert.equal(await include.isChecked(), false)
  await button('Скопировать').click()
  await written(expected())
  await dialog.waitFor(hidden)
  await focusOnCard(longNote)

  // A rendered match must not leak markup or normalized text into the document.
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.locator('.quick-search input')
  await search.fill('ежик')
  await search.press('Enter')
  const detail = page.locator('.card-dialog')
  await detail.locator('mark[data-active]').waitFor()
  assert.equal(await detail.locator('mark[data-active]').textContent(), 'Е\u0308жик')
  await button('Ещё', detail).click()
  await command('Копирование и экспорт').click()
  await command('Сохранить как Markdown…').click()
  await button('Скопировать').click()
  await written(expected())
  await dialog.waitFor(hidden)
  await button('Закрыть', detail).click()
  await search.and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
  await search.waitFor(hidden)

  // Mobile/dark uses the same complete document, with explicitly selected tags.
  await page.setViewportSize({ width: 360, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await ask(longNote)
  await include.check()
  for (const target of [dialog, button('Скопировать'), button('Скачать')]) {
    assert.ok(
      await target.evaluate((node) => {
        const box = node.getBoundingClientRect()
        return box.left >= -1 && box.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 2
      }),
      'Export controls must fit a narrow window'
    )
  }
  await button('Скопировать').click()
  await written(expected(true))
  await dialog.waitFor(hidden)
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.emulateMedia({ colorScheme: 'light' })

  // A pending clipboard promise disables Save, Copy, Cancel and the tag option.
  await ask(longNote)
  assert.equal(await include.isChecked(), false)
  await page.evaluate(() => (window.clipboardMode = 'hold'))
  await button('Скопировать').evaluate((copy) => {
    const owner = copy.closest('[role=dialog]')
    const save = [...owner.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Скачать')
    copy.click()
    copy.click()
    save.click()
  })
  await page.waitForFunction(() => !!window.deliverCopy)
  for (const name of ['Скопировать', 'Скачать', 'Отмена']) assert.ok(await button(name).isDisabled())
  assert.ok(await include.isDisabled())
  await page.keyboard.press('Escape')
  assert.ok(await dialog.isVisible())
  assert.equal(await page.evaluate(() => window.copyAttempts), calls + 1)
  assert.equal(downloads, 0)
  await page.evaluate(() => {
    window.clipboardMode = 'allow'
    window.deliverCopy()
  })
  await written(expected())
  await dialog.waitFor(hidden)

  await ask(privateNote)
  await dialog.getByText(/Ссылка на источник может быть приватной/).waitFor()
  await dialog
    .getByRole('alert')
    .filter({ hasText: /пароли или личные ссылки/ })
    .waitFor()
  await button('Скопировать').click()
  await written('# Только для меня\n\n' + privateBody)
  await dialog.waitFor(hidden)

  await ask(blocked)
  await dialog.getByText(/Удали ключ подключения/).waitFor()
  assert.ok(await button('Скопировать').isDisabled())
  assert.ok(await button('Скачать').isDisabled())
  await button('Отмена').click()
  await dialog.waitFor(hidden)
  assert.equal(await page.evaluate(() => window.copyAttempts), calls)
  assert.equal((await db.rpc('state')).rev, initial.rev, 'Sharing must not change the library')

  // The write itself cannot be recalled. Its late result must not affect a newer dialog.
  await page.getByText('Скопировано в Markdown', { exact: true }).first().waitFor(hidden)
  for (const invalidation of ['replace', 'revision']) {
    for (const outcome of ['resolve', 'reject']) {
      const source = invalidation === 'replace' ? longNote : raceNote
      const old = (await db.rpc('state')).items.find((item) => item.id === source)
      const oldText =
        source === longNote
          ? expected(true)
          : `# ${old.title}\n\n` + tags.map((tag) => '#' + tag).join(' · ') + '\n\n' + old.body
      await ask(source)
      await include.check()
      const finished = await page.evaluate(() => {
        delete window.deliverCopy
        delete window.rejectCopy
        window.clipboardMode = 'hold'
        return window.copyFinished
      })
      await button('Скопировать').click()
      await page.waitForFunction(() => !!window.deliverCopy && !!window.rejectCopy)
      assert.ok(await button('Скопировать').isDisabled())
      if (invalidation === 'revision') {
        await db.rpc('edit', {
          id: source,
          title: old.title,
          body: old.body + '\nНовая редакция',
          version: old.updated,
        })
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await dialog.waitFor(hidden)
        await ask(longNote)
      } else {
        await page.evaluate(
          (detail) => window.dispatchEvent(new CustomEvent('polka-export-card', { detail })),
          { id: shortNote, updated: row(shortNote).updated, generation }
        )
        await dialog.getByText('Короткая заметка.md', { exact: true }).waitFor()
      }
      assert.ok(await button('Скопировать').isEnabled(), 'A new target must not inherit pending state')
      assert.ok(await button('Отмена').isEnabled())
      assert.equal(await include.isChecked(), false, 'A new target must start with tags excluded')
      await page.evaluate((outcome) => {
        window.clipboardMode = 'allow'
        if (outcome === 'reject') window.rejectCopy()
        else window.deliverCopy()
      }, outcome)
      await page.waitForFunction((count) => window.copyFinished === count + 1, finished)
      await settle()
      if (outcome === 'resolve') await written(oldText)
      else denied++
      assert.ok(await dialog.isVisible(), 'A stale completion must not close the new export')
      assert.ok(await button('Скопировать').isEnabled())
      assert.equal(await include.isChecked(), false)
      assert.equal(await manual.count(), 0, 'A stale rejection must not expose its old document')
      assert.equal(await dialog.getByRole('alert').count(), 0)
      assert.equal(await page.getByText('Скопировано в Markdown', { exact: true }).count(), 0)
      await button('Отмена').click()
      await dialog.waitFor(hidden)
    }
  }

  // Denial selects exactly the full document without reporting a successful copy.
  await page.getByText('Скопировано в Markdown', { exact: true }).first().waitFor(hidden)
  await ask(longNote)
  await include.check()
  await page.evaluate(() => (window.clipboardMode = 'deny'))
  denied++
  await button('Скопировать').click()
  const field = manual.getByRole('textbox', { name: 'Скопируй выделенный текст', exact: true })
  await field.waitFor()
  assert.equal(await field.inputValue(), expected(true))
  assert.ok(
    await field.evaluate(
      (node) =>
        node === document.activeElement &&
        node.selectionStart === 0 &&
        node.selectionEnd === node.value.length
    )
  )
  assert.equal(await page.getByText('Скопировано в Markdown', { exact: true }).count(), 0)
  assert.equal(await page.evaluate(() => window.writes.length), calls)
  await page.keyboard.press('Escape')
  await manual.waitFor(hidden)
  await button('Скопировать').waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Скопировать')
  assert.ok(await button('Скопировать').isEnabled(), 'A denied write must release the busy state')
  await page.evaluate(() => (window.clipboardMode = 'allow'))
  await button('Скопировать').click()
  await written(expected(true))
  await dialog.waitFor(hidden)
  await focusOnCard(longNote)
  await ask(shortNote)
  await button('Скопировать').click()
  await written('# Короткая заметка\n\nПроверка версии')
  await dialog.waitFor(hidden)

  // A newer card revision invalidates an already open confirmation.
  await ask(shortNote)
  await db.rpc('edit', {
    id: shortNote,
    title: 'Новая версия',
    body: 'Изменено на другом устройстве',
    version: row(shortNote).updated,
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await dialog.waitFor(hidden)
  await page.getByText('Карточка изменилась. Открой её заново.', { exact: true }).first().waitFor()
  const attempts = await page.evaluate(() => window.copyAttempts)
  assert.equal(attempts, calls + denied, 'Only rejected attempts may lack a clipboard write')
  for (const target of [
    { id: shortNote, updated: row(shortNote).updated, generation },
    { id: longNote, updated: row(longNote).updated, generation: 'not-the-current-library' },
  ]) {
    await page.evaluate(
      (detail) => window.dispatchEvent(new CustomEvent('polka-export-card', { detail })),
      target
    )
    await settle()
    assert.equal(await dialog.count(), 0, 'Stale revisions and generations must not open an export')
    assert.equal(await page.evaluate(() => window.copyAttempts), attempts)
  }
  // Exercise the real native save adapter with IPC held before completion, not an OS picker.
  await page.addInitScript(
    ({ base, key }) => {
      window.isTauri = true
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
      window.nativeRequests = []
      window.saveFinished = 0
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (name, payload, options) => {
          if (name === 'bootstrap') return { base, key, root: '/synthetic-local-profile' }
          if (name === 'sync_folder') return { state: 'off' }
          if (name === 'download') {
            window.nativeRequests.push({
              bytes: Array.from(new Uint8Array(payload)),
              name: options.headers['x-name'],
            })
            try {
              return await new Promise((resolve, reject) => {
                window.deliverSave = resolve
                window.rejectSave = () => reject(Error('Simulated late native save failure'))
              })
            } finally {
              window.saveFinished++
            }
          }
          if (name === 'reference_shortcut') return 'available'
          if (name === 'set_language' || name.startsWith('plugin:')) return 1
          throw Error('Unexpected native call')
        },
      }
    },
    { base: db.base, key: db.key }
  )
  await page.goto(db.base)
  await card(longNote).waitFor()
  const latest = await db.rpc('state')
  async function openNative(id) {
    const item = latest.items.find((item) => item.id === id)
    await page.evaluate((detail) => window.dispatchEvent(new CustomEvent('polka-export-card', { detail })), {
      id,
      updated: item.updated,
      generation: latest.generation ?? latest.identity,
    })
    await dialog.getByText(item.title + '.md', { exact: true }).waitFor()
    await button('Сохранить').waitFor()
  }
  for (const outcome of ['success', 'cancel', 'reject']) {
    await openNative(longNote)
    await include.check()
    const finished = await page.evaluate(() => {
      delete window.deliverSave
      delete window.rejectSave
      return window.saveFinished
    })
    await button('Сохранить').click()
    await page.waitForFunction(() => !!window.deliverSave && !!window.rejectSave)
    assert.ok(await button('Сохранить').isDisabled())
    await openNative(shortNote)
    assert.ok(await button('Сохранить').isEnabled())
    assert.ok(await button('Отмена').isEnabled())
    assert.equal(await include.isChecked(), false)
    await page.evaluate((outcome) => {
      if (outcome === 'reject') window.rejectSave()
      else window.deliverSave(outcome === 'success')
    }, outcome)
    await page.waitForFunction((count) => window.saveFinished === count + 1, finished)
    await settle()
    assert.ok(await dialog.isVisible(), 'An obsolete native result must not close the new export')
    assert.ok(await button('Сохранить').isEnabled())
    assert.equal(await include.isChecked(), false)
    assert.equal(await dialog.getByRole('alert').count(), 0)
    assert.equal(await manual.count(), 0)
    assert.equal(await page.getByText('Файл сохранён', { exact: true }).count(), 0)
    const request = await page.evaluate(() => window.nativeRequests.at(-1))
    assert.equal(Buffer.from(request.bytes).toString('utf8'), expected(true))
    assert.equal(Buffer.from(request.name, 'base64').toString('utf8'), title + '.md')
    await button('Отмена').click()
    await dialog.waitFor(hidden)
  }
  assert.equal(await page.evaluate(() => window.nativeRequests.length), 3)
  assert.equal(downloads, 0)
  assert.deepEqual(errors, [])
  console.log(
    'CARD COPY PASS · full note, tags, privacy, cancel, key block, busy guard, manual fallback, late clipboard and mocked native save results'
  )
} finally {
  await browser?.close()
  await db.stop()
}
