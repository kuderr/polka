import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, result, start } from './fixture.mjs'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'

const sender = await start(await fresh())
const receiver = await start(await fresh())
const browser = await launchBrowser()
const errors = []
const hidden = { state: 'hidden' }
const right = { button: 'right' }
const source = 'https://example.org/study?t=90'
const privateNote = 'Мои личные записи'
const retainedNote = 'Комментарии получателя'
const lastLine = 'Последняя строка из заметки'
const text = 'Изучаем перспективу. '.repeat(260) + '\n' + lastLine
const payload = Buffer.from('Synthetic attachment for a shared project.')
const share = 'Поделиться…'
const notes = 'Включить мои заметки к источникам'
const progress = 'Включить прогресс на доске'
const button = (parent, name) => parent.getByRole('button', { name: tr(name), exact: true })
const item = (page, name) => page.getByRole('menuitem', { name: tr(name), exact: true })
const checkbox = (parent, name) => parent.getByRole('checkbox', { name: tr(name), exact: true })
const card = (page, id) => page.locator('[data-itemid="' + id + '"] .material-body')
const dialog = (page) => page.locator('.pack-dialog[role=dialog][data-state=open]')
const screenshot = async (page, name) => {
  if (process.argv.includes('--preview'))
    await page.screenshot({ path: path.join(result, 'share-' + name + '.png'), animations: 'disabled' })
}

async function launch(db, board, desktop = false) {
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 840 },
  })
  page.on('pageerror', (e) => errors.push(e.stack || e.message))
  page.setDefaultTimeout(7500)
  await page.route(
    (url) => url.protocol !== 'blob:' && url.origin !== db.base,
    async (route) => {
      errors.push('Request outside the isolated test server')
      await route.abort()
    }
  )
  await page.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        readText: async () => {
          throw Error('Unexpected clipboard read')
        },
        writeText: async (text) => {
          window.writes.push(text)
        },
      },
    })
  })
  if (board) await page.addInitScript(({ key, id }) => localStorage.setItem(key, id), board)
  if (desktop)
    await page.addInitScript(
      ({ base, key }) => {
        window.isTauri = true
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
        window.commands = []
        window.__TAURI_INTERNALS__ = {
          transformCallback: () => 1,
          unregisterCallback: () => {},
          invoke: async (name, data) => {
            if (name === 'bootstrap') return { base, key, root: '/synthetic-test-library' }
            if (name === 'sync_folder') return { state: 'off' }
            if (name === 'reference_shortcut') return 'available'
            if (name === 'set_language' || name.startsWith('plugin:')) return 1
            if (!name.startsWith('share_')) throw Error('Unexpected native call')
            window.commands.push({ name, data })
            if (name === 'share_export_folder') {
              if (window.folderError)
                throw { error: 'В папке Polka Export есть другие файлы или изменения. Выбери другую папку.' }
              return window.confirmFolder ? '/test/Polka Export' : null
            }
            if (name === 'share_inspect_folder') return { token: 'test-token', preview: window.folderPreview }
            if (name === 'share_import_folder') return window.folderResult
          },
        }
      },
      { base: db.base, key: db.key }
    )
  await page.goto(desktop ? db.base : await db.link())
  return page
}

async function fixture(db, name) {
  await db.rpc('previews', { done: false })
  const result = await fetch(db.base + '/api/file?name=' + name, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: payload,
  })
  assert.ok(result.ok)
  return (await result.json()).ids[0]
}

async function fits(page) {
  const ok = await dialog(page).evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return (
      rect.left >= -1 &&
      rect.top >= -1 &&
      rect.right <= innerWidth + 1 &&
      rect.bottom <= innerHeight + 1 &&
      [
        el,
        ...el.querySelectorAll('.pack-body,.pack-preview,.pack-controls,.pack-import-content,.pack-actions'),
      ].every((node) => node.scrollWidth <= node.clientWidth + 2)
    )
  })
  assert.ok(ok, 'Package dialog overflows')
}

async function fromCard(page, id) {
  await card(page, id).click(right)
  await item(page, 'Копирование и экспорт').click()
  await item(page, share).click()
  await dialog(page).locator('.pack-header').waitFor()
}

async function download(page, suffix) {
  const modal = dialog(page)
  const [file] = await Promise.all([page.waitForEvent('download'), button(modal, 'Скачать').click()])
  assert.ok(file.suggestedFilename().endsWith(suffix))
  const buffer = await readFile(await file.path())
  assert.ok(buffer.length)
  await modal.waitFor(hidden)
  return { name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer }
}

async function inspect(db, file) {
  const response = await fetch(db.base + '/api/share/inspect', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: file.buffer,
  })
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.equal(data.bytes, file.buffer.length)
  return data
}

async function open(page, file) {
  await button(page, 'Главное меню').click()
  await item(page, 'Открыть .polka…').click()
  if (file) await dialog(page).locator('input[type=file]').setInputFiles(file)
}

async function labels(page, title) {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const locale of Object.keys(languages)) {
    await chooseLanguage(locale, false)
    await page.evaluate((code) => {
      localStorage.setItem('polka.language', code)
      window.dispatchEvent(new StorageEvent('storage', { key: 'polka.language' }))
    }, locale)
    await page.locator('html[lang="' + locale + '"]').waitFor()
    const trigger = page.getByRole('button', { name: tr('Действия ·') + ' ' + title, exact: true })
    await trigger.click()
    await item(page, 'Копирование и экспорт').click()
    assert.equal(await item(page, share).getAttribute('aria-haspopup'), null)
    await item(page, share).click()
    await dialog(page).locator('.pack-header').waitFor()
    await fits(page)
    if (locale === 'de') await screenshot(page, 'phone-dark')
    await page.keyboard.press('Escape')
    await dialog(page).waitFor(hidden)
  }
  await chooseLanguage('ru', false)
}

try {
  const attachment = await fixture(sender, 'diagram.txt')
  const existingFile = await fixture(receiver, 'existing.txt')
  const [existing] = (
    await receiver.rpc('add', { items: [{ title: 'Источник у меня', url: source, body: retainedNote }] })
  ).ids
  const {
    ids: [link, note, outside],
  } = await sender.rpc('add', {
    items: [
      { title: 'Перспектива', url: source, body: privateNote },
      { title: 'Практика', body: text },
      { title: 'Другая ветка', body: 'Исключённый материал' },
    ],
  })
  const lib = await sender.rpc('state')
  const generation = lib.generation ?? lib.identity
  const tag = async (name) => (await sender.rpc('createTag', { generation, name, color: '#136b55' })).id
  const primary = await tag('Основы')
  const secondary = await tag('Другое')
  const create = (name, scene) =>
    sender.rpc('saveBoard', { generation, board_format: 4, scope: 0, name, scene })
  const node = (id, item, x, y = 0) => ({ id, item, x, y, w: 230, h: 190, kind: 'card' })
  const edge = (id, from, to, text) => ({ id, from, to, text, start: 'r', end: 'l' })
  const linked = await create('Приложение', { nodes: [node('z', attachment, 0)], edges: [] })
  const board = await create('Рисунок', {
    nodes: [
      { ...node('a', link, 0), done: true, tagIds: [primary] },
      { ...node('b', note, 330), tagIds: [primary] },
      { ...node('c', outside, 660), tagIds: [secondary] },
      {
        id: 'd',
        kind: 'note',
        x: 0,
        y: 280,
        w: 220,
        h: 155,
        text: 'Задание',
        link: { board: linked.id, node: 'z' },
        tagIds: [primary],
      },
    ],
    edges: [
      edge('ab', 'a', 'b', 'Тренировка'),
      edge('bc', 'b', 'c', 'За пределами'),
      { ...edge('ad', 'a', 'd', 'Другой маршрут'), tagIds: [secondary] },
    ],
    pins: [{ tag: primary }, { tag: secondary }],
  })
  const before = await receiver.rpc('state')
  const saved = await sender.rpc('state')
  const page = await launch(sender)
  const modal = dialog(page)
  const content = modal.locator('.pack-contents')
  // A standalone text card always carries its full body. It has no separate
  // source annotation and no source URL to list.
  await fromCard(page, note)
  await content.getByText(lastLine, { exact: false }).waitFor()
  assert.equal(await checkbox(modal, notes).count(), 0)
  assert.equal(await button(modal, 'Список ссылок').count(), 0)
  assert.equal(await button(modal, 'Markdown в ZIP').count(), 1)
  await page.keyboard.press('Escape')
  await modal.waitFor(hidden)
  await fromCard(page, attachment)
  assert.equal(await checkbox(modal, notes).count(), 0)
  assert.equal((await content.innerText()).match(/diagram\.txt/g)?.length, 1)
  await page.keyboard.press('Escape')
  await modal.waitFor(hidden)
  await fromCard(page, link)
  assert.equal(await modal.getByRole('checkbox', { name: notes }).isChecked(), false)
  assert.doesNotMatch(await content.innerText(), /Мои личные записи/)
  assert.doesNotMatch(await modal.innerText(), /надписи на доске/)
  assert.equal(await button(modal, 'Папка с файлами').count(), 0)
  await checkbox(modal, notes).click()
  await content.getByText(privateNote, { exact: true }).waitFor()
  await fits(page)
  await screenshot(page, 'single')
  const one = await download(page, '.polka')
  const received = await inspect(receiver, one)
  assert.equal(received.cards[0].body, privateNote)
  assert.equal(received.matches[0].existing, existing)
  assert.equal(received.matches[0].copyBody, source + '\n\n' + privateNote)

  // Keyboard activation keeps the shelf selection and returns focus on close.
  await card(page, link).press('x')
  await card(page, note).press('x')
  await card(page, attachment).press('x')
  const action = button(page.locator('.shelf-selection'), share)
  await action.focus()
  await page.keyboard.press('Enter')
  await content.getByText(lastLine, { exact: false }).waitFor()
  assert.doesNotMatch(await content.innerText(), /Мои личные записи|Исключённый материал/)
  await screenshot(page, 'selection')
  await page.keyboard.press('Escape')
  await modal.waitFor(hidden)
  await page.locator('.shelf-selection button:focus').waitFor()
  await action.click()
  await button(modal, 'Список ссылок').click()
  const compact = await modal.locator('pre').innerText()
  assert.ok(compact.includes(source))
  assert.ok(!compact.includes(privateNote) && !compact.includes(lastLine))
  await button(modal, 'Скопировать').click()
  await modal.waitFor(hidden)
  assert.deepEqual(await page.evaluate(() => window.writes), [compact])
  await action.click()
  await button(modal, 'Markdown с файлами').click()
  await modal.locator('pre').getByText(lastLine, { exact: false }).waitFor()
  await screenshot(page, 'markdown')
  const md = await download(page, '.zip')
  assert.ok(md.buffer.includes(Buffer.from('Polka.md')))
  assert.ok(md.buffer.includes(payload))
  await action.click()
  const group = await download(page, '.polka')
  const groupData = await inspect(receiver, group)
  assert.deepEqual(
    groupData.cards.map((row) => row.id),
    [note, link, attachment]
  )
  assert.equal(groupData.cards[0].body, text)
  assert.equal(groupData.cards[1].body, '')
  assert.equal(groupData.matches.length, 2)
  assert.equal(groupData.files.length, 1)
  await page.keyboard.press('Escape')
  await page.locator('.shelf-selection').waitFor(hidden)

  // Any committed change invalidates the previously approved content.
  await fromCard(page, link)
  const old = saved.items.find((item) => item.id === link)
  await sender.rpc('edit', {
    generation,
    id: link,
    version: old.updated,
    title: 'Перспектива 2',
    body: privateNote,
  })
  await button(modal, 'Скачать').click()
  await modal.getByRole('alert').filter({ hasText: 'Содержимое изменилось' }).waitFor()
  await button(modal, 'Обновить').click()
  await content.getByText('Перспектива 2', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await modal.waitFor(hidden)
  await labels(page, 'Перспектива 2')
  await page.close()
  // Project only the focused, interactive graph. A direction can exclude
  // a particular wire even if both endpoints belong to that direction.
  const canvas = await launch(sender, { key: 'polka.board.' + lib.identity + '.0', id: board.id })
  const scene = dialog(canvas)
  const block = (id) => canvas.locator('.react-flow__node[data-id="' + id + '"]')
  const boardMenu = async () => {
    await button(canvas, 'Действия с доской').click()
    await item(canvas, share).click()
    await scene.locator('.pack-header').waitFor()
  }
  await block('a').waitFor()
  await canvas.locator('.direction-trigger').click()
  await button(canvas.locator('.direction-switcher'), 'Основы').click()
  await canvas.locator('.react-flow__node[data-id=c].outside-focus').waitFor()
  await boardMenu()
  assert.equal(await button(scene, 'Видимая часть').getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(
    await scene.innerText(),
    /За пределами|Другой маршрут|Исключённый материал|Мои личные записи/
  )
  assert.equal(await checkbox(scene, progress).isChecked(), false)
  assert.equal(await checkbox(scene, 'Приложение').isChecked(), false)
  await fits(canvas)
  await screenshot(canvas, 'visible')
  const visible = await inspect(receiver, await download(canvas, '.polka'))
  assert.deepEqual(
    visible.boards[0].scene.nodes.map((n) => n.id),
    ['a', 'b', 'd']
  )
  assert.deepEqual(
    visible.boards[0].scene.edges.map((w) => w.id),
    ['ab']
  )
  assert.equal(visible.boards[0].scene.nodes[0].done, undefined)
  assert.equal(visible.boards[0].scene.nodes.at(-1).link, undefined)
  assert.equal(visible.cards.find((c) => c.id === link).body, '')
  assert.equal(visible.includeProgress, false)
  assert.equal(visible.includeNotes, false)

  await block('a').click()
  await canvas.keyboard.press('f')
  await canvas.locator('.focus-root[data-id=a]').waitFor()
  await boardMenu()
  assert.equal(await button(scene, 'Видимая часть').getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(await scene.innerText(), /Задание|Приложение|Исключённый материал/)
  await button(scene, 'Выделение').click()
  const selection = await inspect(receiver, await download(canvas, '.polka'))
  assert.deepEqual(
    selection.boards[0].scene.nodes.map((n) => n.id),
    ['a']
  )
  await canvas.locator('.focus-root[data-id=a]').waitFor()
  await canvas.keyboard.press('Shift+f')
  await button(canvas, 'Приглушить остальные').waitFor()
  await boardMenu()
  const focused = await inspect(receiver, await download(canvas, '.polka'))
  assert.deepEqual(
    focused.boards[0].scene.nodes.map((n) => n.id),
    ['a', 'b']
  )
  await canvas.keyboard.press('Escape')
  await canvas.locator('.focus-root').waitFor(hidden)
  await block('b').click(right)
  await item(canvas, share).click()
  assert.equal(await button(scene, 'Выделение').getAttribute('aria-pressed'), 'true')
  await button(scene, 'Изображение PNG').click()
  await scene.locator('.pack-picture').waitFor()
  const png = await download(canvas, '.png')
  assert.equal(png.buffer.subarray(1, 4).toString(), 'PNG')
  await boardMenu()
  await button(scene, 'Вся доска').click()
  await scene.getByText('Исключённый материал', { exact: true }).waitFor()
  await checkbox(scene, 'Приложение').click()
  await scene.getByText('diagram.txt', { exact: true }).first().waitFor()
  await checkbox(scene, notes).click()
  await scene.getByText(privateNote, { exact: true }).waitFor()
  await checkbox(scene, progress).click()
  await scene.locator('.pack-header').waitFor()
  await screenshot(canvas, 'board')
  const full = await download(canvas, '.polka')
  const fullData = await inspect(receiver, full)
  assert.equal(fullData.boards.length, 2)
  assert.equal(fullData.boards[0].scene.nodes[0].done, true)
  assert.equal(fullData.boards[0].scene.nodes.at(-1).link.node, 'z')
  assert.equal(fullData.cards.find((row) => row.id === link).body, privateNote)
  assert.equal((await sender.rpc('board', { id: board.id })).version, board.version)
  await canvas.close()

  const other = await launch(receiver)
  const receive = dialog(other)
  await card(other, existing).waitFor()
  await open(other, { ...full, buffer: Buffer.from('bad archive') })
  await receive.getByRole('alert').waitFor()
  assert.equal((await receiver.rpc('state')).rev, before.rev)
  await receive.locator('input[type=file]').setInputFiles(full)
  await receive.locator('.pack-header').waitFor()
  assert.equal(await receive.locator('.pack-match').count(), 2)
  assert.equal(await receive.getByRole('checkbox', { checked: true }).count(), 0)
  assert.match(
    await receive.locator('.pack-header').innerText(),
    /4 карточки · 2 доски · 1 файл · 2 совпадения/
  )
  await fits(other)
  await screenshot(other, 'matches')
  await button(receive, 'Отмена').click()
  await receive.waitFor(hidden)
  assert.equal((await receiver.rpc('state')).rev, before.rev)

  await open(other, full)
  await receive.getByRole('checkbox', { name: /Источник у меня/ }).click()
  await receive.locator('.pack-line').getByText('Источник у меня', { exact: true }).waitFor()
  await button(receive, 'Добавить как проект').click()
  await button(receive, 'Отменить импорт').waitFor()
  await button(receive, 'Открыть проект').waitFor()
  await button(receive, 'Открыть доску Приложение').waitFor()
  await button(receive, 'Открыть доску Рисунок').waitFor()
  assert.match(await receive.locator('.pack-header').innerText(), /3 карточки · 2 доски/)
  await screenshot(other, 'imported')
  const added = await receiver.rpc('state')
  const project = added.folders.find((f) => f.name === 'Рисунок')
  const importedBoards = added.boards.filter((b) => b.scope === project.id)
  assert.equal(importedBoards.length, 2)
  const root = await receiver.rpc('board', { id: importedBoards.find((b) => b.name === 'Рисунок').id })
  const next = await receiver.rpc('board', { id: importedBoards.find((b) => b.name === 'Приложение').id })
  assert.equal(root.scene.nodes.find((n) => n.done).item, existing)
  assert.equal(root.scene.nodes.find((n) => n.link).link.board, next.id)
  assert.equal(root.scene.nodes.find((n) => n.link).link.node, next.scene.nodes[0].id)
  assert.notEqual(next.scene.nodes[0].id, 'z')
  assert.notEqual(next.scene.nodes[0].item, existingFile)
  assert.equal(added.items.find((row) => row.id === existing).body, retainedNote)
  assert.ok(added.items.some((item) => item.folder === project.id && item.body === text))
  await button(receive, 'Отменить импорт').click()
  await receive.waitFor(hidden)
  const restored = await receiver.rpc('state')
  for (const key of ['items', 'boards', 'folders']) assert.deepEqual(restored[key], before[key])

  // Use the ordinary Add file picker as an alternative to the main menu.
  await other.setViewportSize({ width: 360, height: 640 })
  await other.emulateMedia({ colorScheme: 'dark' })
  await button(other, 'Добавить').click()
  await other.locator('.capture input[type=file]').setInputFiles(one)
  await receive.locator('.pack-match').waitFor()
  await fits(other)
  await screenshot(other, 'add-phone')
  await receive.getByRole('checkbox').click()
  assert.equal(await button(receive, 'Добавить как проект').isDisabled(), true)
  await receive.getByRole('checkbox').click()
  await button(receive, 'Добавить как проект').click()
  await button(receive, 'Открыть проект').click()
  await receive.waitFor(hidden)
  const independent = await receiver.rpc('state')
  assert.equal(independent.items.length, before.items.length + 1)
  assert.equal(independent.items[0].kind, 'note')
  assert.equal(independent.items[0].body, source + '\n\n' + privateNote)
  assert.equal(independent.items.find((row) => row.id === existing).body, retainedNote)
  await card(other, independent.items[0].id).waitFor()
  await other.close()

  // Multiple boards are independent destinations, including on narrow screens.
  // An unrelated library write expires undo, but opening the chosen board still works.
  const again = await launch(receiver)
  await again.setViewportSize({ width: 360, height: 640 })
  await again.emulateMedia({ colorScheme: 'dark' })
  const repeatDialog = dialog(again)
  await open(again, full)
  await button(repeatDialog, 'Добавить как проект').click()
  const secondaryBoard = button(repeatDialog, 'Открыть доску Приложение')
  await secondaryBoard.waitFor()
  await fits(again)
  await screenshot(again, 'imported-phone')
  const library = await receiver.rpc('state')
  const appendix = library.boards.find((b) => b.name === 'Приложение')
  const detail = await receiver.rpc('board', { id: appendix.id })
  await receiver.rpc('add', { items: [{ title: 'Остальные материалы', body: 'Отдельная запись' }] })
  await button(repeatDialog, 'Отменить импорт').click()
  await repeatDialog.getByRole('alert').filter({ hasText: 'Библиотека изменилась' }).waitFor()
  await secondaryBoard.press('Enter')
  await repeatDialog.waitFor(hidden)
  await again.locator('.react-flow__node[data-id="' + detail.scene.nodes[0].id + '"]').waitFor()
  // Opening the project itself shows its cards even when it contains boards.
  await open(again, full)
  await button(repeatDialog, 'Добавить как проект').click()
  await button(repeatDialog, 'Открыть проект').click()
  await repeatDialog.waitFor(hidden)
  const repeated = await receiver.rpc('state')
  const second = repeated.boards.find((b) => b.name === 'Приложение' && b.scope !== appendix.scope)
  await card(again, repeated.items.find((row) => row.folder === second.scope).id).waitFor()
  await again.close()

  // Exercise the real desktop adapter up to the native picker. A cancelled
  // picker and a guarded overwrite must leave the same preview available.
  const desktop = await launch(sender, null, true)
  const native = dialog(desktop)
  await fromCard(desktop, link)
  await button(native, 'Папка с файлами').click()
  await native.getByText('Папку можно хранить в Git', { exact: false }).waitFor()
  await screenshot(desktop, 'folder')
  await button(native, 'Выбрать папку').click()
  await desktop.waitForFunction(() => window.commands.length === 1)
  await desktop.evaluate(() => {
    window.folderError = true
  })
  await button(native, 'Выбрать папку').click()
  await native.getByRole('alert').waitFor()
  await desktop.evaluate(() => {
    window.folderError = false
    window.confirmFolder = true
  })
  await button(native, 'Выбрать папку').click()
  await native.waitFor(hidden)
  const [command] = await desktop.evaluate(() => window.commands)
  assert.equal(command.name, 'share_export_folder')
  assert.equal(command.data.locale, 'ru')
  assert.deepEqual(command.data.request.ids, [link])
  assert.match(command.data.request.digest, /^[0-9a-f]{64}$/)
  assert.equal(command.data.request.generation, generation)
  await desktop.evaluate((data) => {
    window.folderPreview = data
    window.folderResult = { name: 'Рисунок', folder: 100, ids: [], boards: [], undo: 'test' }
  }, fullData)
  await open(desktop)
  await button(native, 'Открыть папку').click()
  await native.getByRole('checkbox', { name: /Источник у меня/ }).click()
  await button(native, 'Добавить как проект').click()
  await button(native, 'Отменить импорт').waitFor()
  const last = await desktop.evaluate(() => window.commands.at(-1))
  assert.equal(last.name, 'share_import_folder')
  assert.deepEqual(last.data, { token: 'test-token', digest: fullData.digest, reuse: [link] })
  await desktop.close()
  assert.deepEqual(errors, [])
  console.log(
    'SHARE PACK PASS · preview and privacy, selection, stale data, ZIP and PNG, directions, Focus, linked boards, matches, import and undo, 8 languages, native folder adapter'
  )
} finally {
  await browser.close()
  await sender.stop()
  await receiver.stop()
}
