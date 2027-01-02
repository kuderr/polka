import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, result, start } from './fixture.mjs'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'

const db = await start(await fresh())
const browser = await launchBrowser()
const errors = []
const title = 'Первый класс C++'
const url = 'https://example.org/lesson?t=45'
const sources = [
  'Типы данных',
  'Область видимости',
  'Функции',
  'Структуры',
  'Поля класса',
  'Справочник C++',
  'Примеры классов',
  'Задачи',
  'Компилятор',
  'Отладка',
  'Разбор решений',
]
const link = (n) => `- [${sources[n - 1]}](https://example.org/lesson/${n})`
const body = [
  '## Теория',
  'Класс задаёт **данные** и поведение объектов. У каждой лампы своё состояние.',
  '## Практика',
  '1. Создай класс `Lamp`.',
  '2. Добавь поле `lit` и метод `turnOn()`.',
  '3. Создай две лампы и включи первую.',
  '',
  '```cpp',
  'class Lamp {',
  'public:',
  '    bool lit = false;',
  '    void turnOn() { lit = true; }',
  '};',
  '```',
  '',
  '## Проверка',
  '- [x] Сборка',
  '- [ ] Тесты',
  '',
  '## Связанные занятия',
  ...[1, 2, 3, 4, 5].map(link),
  '',
  '## Материалы',
  ...[6, 7, 8, 9, 10, 11].map(link),
  '',
  'Убедись, что вторая лампа осталась выключенной.',
].join('\n')
const header = `# ${title}\n\n<${url}>\n\n`
// Reach the server's UTF-8 limit, including a non-Latin tail, a task and
// two identical references. Neither the shelf nor the reader may truncate it.
const tail = ['', 'Последняя строка', '- [x] Готово', link(5), link(5)].join('\n')
const line = 'One paragraph of a reference document. '.repeat(4) + '\n'
// The visual preview ends in the middle of this emoji unless it backs up.
const prefix = line.repeat(7).slice(0, 1023) + '🎨'
const large =
  prefix +
  line.repeat(Math.ceil(2 ** 20 / line.length)).slice(0, 2 ** 20 - Buffer.byteLength(prefix + tail)) +
  tail
const full = 'Сохранить как Markdown…'
const compact = 'Скопировать как Markdown'
const copies = 'Копирование и экспорт'
const button = (parent, name) => parent.getByRole('button', { name: tr(name), exact: true })
const command = (page, name) => page.getByRole('menuitem', { name: tr(name), exact: true })
const saveDialog = (page) => page.getByRole('dialog', { name: tr('Сохранить как Markdown'), exact: true })
const card = (page, id) => page.locator(`[data-itemid="${id}"] .material-body`)
const right = { button: 'right' }
const hidden = { state: 'hidden' }
const screenshot = (page, name) =>
  page.screenshot({ path: path.join(result, 'card-export-' + name + '.png') })

async function launch(desktop = false) {
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 840 },
  })
  page.on('pageerror', (e) => errors.push(e.stack || e.message))
  page.setDefaultTimeout(9000)
  await page.route(
    (url) => url.protocol !== 'blob:' && url.origin !== db.base,
    async (route) => {
      errors.push('Unexpected request outside the test library')
      await route.abort()
    }
  )
  await page.addInitScript(() => {
    window.clipboardCalls = 0
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => ++window.clipboardCalls,
        readText: async () => ++window.clipboardCalls,
      },
    })
  })
  if (desktop) {
    // Exercise the real native save adapter, stopping at the system dialog.
    await page.addInitScript(
      ({ base, key }) => {
        window.isTauri = true
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
        window.downloads = []
        window.__TAURI_INTERNALS__ = {
          transformCallback: () => 1,
          unregisterCallback: () => {},
          invoke: async (name, payload, options) => {
            if (name === 'bootstrap') return { base, key, root: '/synthetic-local-profile' }
            if (name === 'sync_folder') return { state: 'off' }
            if (name === 'download') {
              window.downloads.push({
                bytes: Array.from(new Uint8Array(payload)),
                name: options.headers['x-name'],
              })
              if (window.outcome === 'reject') throw Error('Simulated dialog failure')
              return window.outcome === 'success'
            }
            if (name.startsWith('plugin:clipboard')) window.clipboardCalls++
            if (name === 'reference_shortcut') return 'available'
            if (name === 'set_language' || name.startsWith('plugin:')) return 1
            throw Error('Unexpected native call')
          },
        }
      },
      { base: db.base, key: db.key }
    )
  }
  await page.goto(desktop ? db.base : db.url)
  return page
}

async function ask(page, target, fromBoard = false) {
  await target.click(right)
  if (!fromBoard) await command(page, copies).click()
  await command(page, full).click()
  await saveDialog(page).waitFor()
}

async function file(page, name, text) {
  const dialog = saveDialog(page)
  const [download] = await Promise.all([page.waitForEvent('download'), button(dialog, 'Скачать').click()])
  // WebKit on macOS decomposes Cyrillic letters in suggested filenames.
  // Compare canonical equivalents there, then verify every byte in the file.
  assert.equal(download.suggestedFilename().normalize('NFC'), name)
  const contents = await readFile(await download.path())
  assert.ok(contents.equals(Buffer.from(text, 'utf8')), 'Unexpected file contents: ' + name)
  await dialog.waitFor(hidden)
  await page.getByText('Запрос на скачивание отправлен в браузер', { exact: true }).first().waitFor()
  assert.equal(await page.getByText('Файл сохранён', { exact: true }).count(), 0)
}

async function fits(target) {
  const result = await target.evaluate(async (element) => {
    // Radix repositions a changed menu after the resize observer runs.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const { left, top, right, bottom } = element.getBoundingClientRect()
    return (
      left >= -1 &&
      top >= -1 &&
      right <= innerWidth + 1 &&
      bottom <= innerHeight + 1 &&
      element.scrollWidth <= element.clientWidth + 2
    )
  })
  assert.ok(result, 'Dialog or menu overflows')
}

async function labels(page, id) {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const locale of Object.keys(languages)) {
    await chooseLanguage(locale, false)
    await page.evaluate((code) => {
      localStorage.setItem('polka.language', code)
      window.dispatchEvent(new StorageEvent('storage', { key: 'polka.language' }))
    }, locale)
    await page.locator(`html[lang="${locale}"]`).waitFor()
    await card(page, id).scrollIntoViewIfNeeded()
    await card(page, id).focus()
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await page.keyboard.press('Shift+F10')
    for (const group of [copies, 'Ещё действия']) {
      if (locale !== 'ru') assert.notEqual(tr(group), group)
      await command(page, group).waitFor()
    }
    await fits(page.getByRole('menu'))
    await command(page, copies).press('ArrowRight')
    for (const name of [full, compact, 'Скопировать ссылку на источник', 'Скопировать ID для агента']) {
      if (locale !== 'ru') assert.notEqual(tr(name), name)
      await command(page, name).waitFor()
    }
    assert.equal(await command(page, compact).getAttribute('title'), tr('Название и адрес'))
    await fits(page.getByRole('menu'))
    await command(page, full).click()
    const dialog = saveDialog(page)
    await dialog.waitFor()
    await fits(dialog)
    await button(dialog, 'Скачать').waitFor()
    if (locale === 'ru') {
      await page.locator('[data-sonner-toast]').first().waitFor(hidden)
      await screenshot(page, 'phone')
    }
    await button(dialog, 'Отмена').click()
    await dialog.waitFor(hidden)
    await page.waitForFunction(
      (id) => document.activeElement?.closest('[data-itemid]')?.dataset.itemid === String(id),
      id
    )
  }
  await chooseLanguage('ru', false)
}

async function exerciseLongEdit(page) {
  const body = 'Длинная заметка с примерами. '.repeat(250) + '\n- [ ] Проверка'
  const {
    ids: [id],
  } = await db.rpc('add', { items: [{ title: 'Черновик', body }] })
  const saved = async () => (await db.rpc('state')).items.find((item) => item.id === id)
  const detail = page.locator('.card-dialog')
  const field = detail.getByRole('textbox', { name: 'Заметка', exact: true })
  const title = detail.getByRole('textbox', { name: 'Название', exact: true })
  const task = detail.getByRole('checkbox', { name: 'Проверка', exact: true })
  await page.reload()
  await card(page, id).press('Enter')
  await button(detail, 'Изменить').click()
  assert.ok((await field.inputValue()) === body)
  await title.fill('Восстановлено')
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('polka.card-edit.')))
  await page.reload()
  await card(page, id).press('Enter')
  await button(detail, 'Восстановить').click()
  assert.equal(await title.inputValue(), 'Восстановлено')
  assert.ok((await field.inputValue()) === body)
  await button(detail, 'Сохранить').click()
  await detail.locator('.detail-title').filter({ hasText: 'Восстановлено' }).waitFor()
  const restored = await saved()
  assert.equal(restored.title, 'Восстановлено')
  assert.ok(restored.body === body)

  await button(detail, 'Удалить задачу · Проверка').click()
  await task.waitFor(hidden)
  await button(detail, 'Отменить').click()
  await task.waitFor()
  const before = await saved()
  assert.ok(before.body === body)

  await button(detail, 'Изменить').click()
  const draft = body + '\nЛокальные правки'
  await field.fill(draft)
  const next = body + '\nИзменения на другом устройстве'
  await db.rpc('edit', { id, title: 'Другая версия', body: next, version: before.updated })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.locator('.material').filter({ hasText: 'Другая версия' }).waitFor()
  await button(detail, 'Сохранить').click()
  await page.getByText(/Материал изменился в другом окне/).waitFor()
  assert.ok((await field.inputValue()) === draft)
  assert.ok((await saved()).body === next)
  await button(detail, 'Отмена').click()
  await detail
    .getByText(/Изменения на другом устройстве/)
    .first()
    .waitFor()
}

let page
try {
  await db.rpc('previews', { done: false })
  const long = '学' + '🎨'.repeat(175)
  const {
    ids: [longNote, lesson, note, empty, privateItem],
  } = await db.rpc('add', {
    items: [
      { title: 'Конспект', body: large },
      { title, url, body, tag_names: ['Код 3D'] },
      { title: 'Без ссылки', body: 'Обычная заметка' },
      { title: long },
      {
        title: 'Только для меня',
        url: 'https://example.org/?token=test',
        body: 'Личные записи\nPassword = synthetic',
      },
    ],
  })
  const scene = {
    nodes: [{ id: 'gate', kind: 'card', item: lesson, x: 100, y: 100, w: 220, h: 200 }],
    edges: [],
  }
  await db.rpc('saveBoard', { name: 'Практика', scene })
  const before = await db.rpc('state')
  assert.equal(before.items.find((item) => item.id === lesson).body, body)
  assert.equal(Buffer.byteLength(large), 2 ** 20)
  page = await launch()
  let count = 0
  const reads = []
  page.on('download', () => count++)
  page.on('request', (request) => {
    if (request.url() !== db.base + '/api/rpc') return
    const data = request.postDataJSON()
    if (data.op === 'cardBody') reads.push(data.id)
  })
  const detail = page.locator('.card-dialog')
  await card(page, lesson).click()
  await button(detail, 'Ещё').click()
  await command(page, copies).click()
  await command(page, full).waitFor()
  await screenshot(page, 'menu')
  await command(page, full).click()
  await saveDialog(page).waitFor()
  await page.keyboard.press('Shift+e')
  assert.equal(await detail.locator('textarea').count(), 0)
  await page.keyboard.press('Escape')
  await saveDialog(page).waitFor(hidden)
  await detail.waitFor()
  await page.waitForFunction(() =>
    document.activeElement?.matches('.card-dialog .detail-foot [aria-haspopup=menu]')
  )
  assert.equal(count, 0)

  // Neither editing mode nor an uncommitted side-panel task may expose stale text.
  await button(detail, 'Добавить задачу').click()
  await detail.locator('.extra-form input').fill('Новая задача')
  await detail.locator('.detail-title').click(right)
  assert.equal(await command(page, copies).count(), 0)
  assert.equal(await command(page, full).count(), 0)
  await button(detail, 'Отмена').click()
  await button(detail, 'Изменить').click()
  await detail.getByRole('textbox', { name: 'Заметка', exact: true }).fill('Не экспортировать')
  await button(detail, 'Снять тег «Код 3D»').click()
  await detail.locator('.detail-meta').click(right)
  assert.equal(await command(page, copies).count(), 0)
  assert.equal(await command(page, full).count(), 0)
  await button(detail, 'Отмена').click()
  await button(detail, 'Код 3D').waitFor()
  await button(detail, 'Ещё').click()
  await command(page, copies).click()
  await command(page, full).click()
  const check = saveDialog(page).getByRole('checkbox', { name: 'Включить теги' })
  assert.equal(await check.isChecked(), false)
  await file(page, title + '.md', header + body)
  await button(detail, 'Закрыть').click()
  await detail.waitFor(hidden)

  await ask(page, card(page, lesson))
  await check.click()
  await screenshot(page, 'tags')
  await file(page, title + '.md', header + '#Код 3D\n\n' + body)
  await ask(page, card(page, note))
  assert.equal(await saveDialog(page).getByRole('checkbox').count(), 0)
  await file(page, 'Без ссылки.md', '# Без ссылки\n\nОбычная заметка')
  await ask(page, card(page, empty))
  await file(page, '学' + '🎨'.repeat(49) + '.md', '# ' + long + '\n')
  await ask(page, card(page, privateItem))
  await saveDialog(page).getByRole('alert').waitFor()
  await saveDialog(page)
    .getByText(/не войдёт в файл/)
    .waitFor()
  await file(page, 'Только для меня.md', '# Только для меня\n\nЛичные записи\nPassword = synthetic')

  await button(page, 'Доска').click()
  await ask(page, page.locator('.node-card'), true)
  await file(page, title + '.md', header + body)
  await button(page, 'Полка').click()
  assert.deepEqual(reads, [], 'Short notes must open and export without extra body requests')
  const preview = await page.locator(`[data-itemid="${longNote}"] .note-text`).textContent()
  assert.equal(preview, prefix.slice(0, -2))
  const compactState = await db.rpc('state', { incremental: true, bodyPreview: 2 })
  const row = compactState.items.find((item) => item.id === longNote)
  assert.deepEqual(row.body, { preview: prefix, bytes: Buffer.byteLength(large) })
  // A truncated response and an outdated revision must never make a file
  // or become the basis of an edit. Retry then loads the real server data.
  let fault = 'delay'
  const deferred = Promise.withResolvers()
  const rpc = db.base + '/api/rpc'
  const failRead = async (route) => {
    const request = route.request().postDataJSON()
    if (request.op !== 'cardBody' || request.id !== longNote || !fault) return route.continue()
    if (fault === 'delay') {
      fault = ''
      await deferred.promise
      return route.fulfill({ json: { id: longNote, updated: row.updated, body: large } })
    }
    const short = fault === 'short'
    fault = ''
    await route.fulfill({
      json: {
        id: longNote,
        updated: row.updated + (short ? 0 : 1),
        body: short ? large.slice(0, -1) : large,
      },
    })
  }
  await page.route(rpc, failRead)
  try {
    const loading = page.waitForRequest(
      (request) => request.url() === rpc && request.postDataJSON().op === 'cardBody'
    )
    await ask(page, card(page, longNote))
    await loading
    await saveDialog(page).getByRole('status').waitFor()
    assert.equal(await button(saveDialog(page), 'Скачать').count(), 0)
    await button(saveDialog(page), 'Отмена').click()
    await saveDialog(page).waitFor(hidden)
  } finally {
    deferred.resolve()
  }
  fault = 'short'
  await ask(page, card(page, longNote))
  await saveDialog(page).getByRole('alert').waitFor()
  assert.equal(await button(saveDialog(page), 'Скачать').count(), 0)
  assert.equal(count, 6)
  await button(saveDialog(page), 'Повторить').click()
  await file(page, 'Конспект.md', '# Конспект\n\n' + large)
  fault = 'stale'
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.locator('.quick-search input')
  await search.fill('последняя')
  await search.press('Enter')
  await page.getByRole('dialog').getByRole('alert').waitFor()
  assert.equal(await detail.count(), 0)
  await page.unroute(rpc, failRead)
  await button(page.getByRole('dialog'), 'Повторить').click()
  await detail.locator('.detail-text').waitFor()
  assert.ok(
    await detail.locator('.detail-text').evaluate((node) => node.textContent.endsWith('Последняя строка'))
  )
  const match = detail.locator('mark[data-active]')
  await match.waitFor()
  assert.equal(await match.textContent(), 'Последняя')
  assert.equal(await detail.locator('.note-resource').count(), 2)
  assert.ok(await detail.getByRole('checkbox', { name: 'Готово' }).isChecked())
  await button(detail, 'Ещё').click()
  await command(page, copies).click()
  await command(page, full).click()
  await file(page, 'Конспект.md', '# Конспект\n\n' + large)
  await page.waitForFunction(() =>
    document.activeElement?.matches('.card-dialog .detail-foot [aria-haspopup=menu]')
  )
  await button(detail, 'Закрыть').click()
  await detail.waitFor(hidden)
  await search.and(page.locator(':focus')).waitFor()
  assert.equal(await search.inputValue(), 'последняя')
  await page.keyboard.press('Escape')
  await search.waitFor(hidden)
  await labels(page, lesson)
  assert.equal(count, 8)
  assert.equal(await page.evaluate(() => window.clipboardCalls), 0)
  await page.close()

  page = await launch(true)
  await ask(page, card(page, lesson))
  await button(saveDialog(page), 'Сохранить').click()
  await saveDialog(page).waitFor(hidden)
  assert.equal(await page.getByText('Файл сохранён', { exact: true }).count(), 0)
  await page.evaluate(() => (window.outcome = 'reject'))
  await ask(page, card(page, lesson))
  await button(saveDialog(page), 'Сохранить').click()
  await page.getByText('Не удалось сохранить Markdown', { exact: true }).waitFor()
  assert.equal(await page.getByText('Файл сохранён', { exact: true }).count(), 0)
  await page.evaluate(() => (window.outcome = 'success'))
  await button(saveDialog(page), 'Сохранить').click()
  await page.getByText('Файл сохранён', { exact: true }).waitFor()
  const writes = await page.evaluate(() => window.downloads)
  assert.equal(writes.length, 3)
  for (const write of writes) {
    assert.equal(Buffer.from(write.name, 'base64').toString('utf8'), title + '.md')
    assert.deepEqual(Buffer.from(write.bytes), Buffer.from(header + body, 'utf8'))
  }
  assert.equal(await page.evaluate(() => window.clipboardCalls), 0)
  assert.equal((await db.rpc('state')).rev, before.rev)

  // Another client replaces the note while this window is asking for confirmation.
  await ask(page, card(page, note))
  const previous = before.items.find((item) => item.id === note)
  await db.rpc('edit', {
    id: note,
    title: previous.title,
    body: 'Обновление на другом устройстве',
    version: previous.updated,
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await saveDialog(page).waitFor(hidden)
  await page.getByText('Карточка изменилась. Открой её заново.', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => window.downloads.length), 3)
  await exerciseLongEdit(page)
  await button(page.locator('.card-dialog'), 'Закрыть').click()
  const {
    ids: [blocked],
  } = await db.rpc('add', { items: [{ title: 'Проверка ключа', body: 'Private '.repeat(400) + db.key }] })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await ask(page, card(page, blocked))
  await saveDialog(page)
    .getByText(/Удали ключ подключения/)
    .waitFor()
  assert.equal(await button(saveDialog(page), 'Сохранить').isDisabled(), true)
  await button(saveDialog(page), 'Отмена').click()
  assert.equal(await page.evaluate(() => window.downloads.length), 0)
  assert.equal(await page.evaluate(() => window.clipboardCalls), 0)
  assert.deepEqual(errors, [])
  console.log(
    'CARD EXPORT PASS · UTF-8 bytes, 1 MiB, retries, recovery, conflicts, tags, privacy, 8 locales, mocked desktop dialog'
  )
} catch (error) {
  if (page && !page.isClosed()) await screenshot(page, 'error')
  throw error
} finally {
  await browser.close()
  await db.stop()
}
