import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, dir, start, wait } from './fixture.mjs'
import { createHash } from 'node:crypto'
import { twoPages } from './reader.mjs'

const source = path.join(await fresh(), 'Свет и глубина')
const file = async (relative, bytes) => {
  const dst = path.join(source, relative)
  await fs.mkdir(path.dirname(dst), { recursive: true })
  await fs.writeFile(dst, bytes)
}
const photo = (name) => fs.readFile(path.join(dir, 'public/examples', name + '.jpg'))
await file('Лекции/1. Свет и глубина.pdf', twoPages())
await file('Лекции/2. Конспект.md', 'Утренний туман делит лес на несколько планов.')
await file('Примеры/Лес на рассвете.jpg', await photo('morning'))
await file('Примеры/Контровой свет.jpg', await photo('forest'))
await file('Примеры/Галерея.jpg', await photo('hall'))
await file('Практика/Замеры света.csv', 'Точка,Люкс\nA,654\nB,823')
await file('Практика/Настройки сцены.json', '{"sun":35}')
await file('Черновики/Копия.jpg', await photo('forest'))
await file('Черновики/Пустой.txt', '')
await file('Черновики/credentials.json', '{}')

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1250, height: 840 },
  reducedMotion: 'reduce',
  colorScheme: 'dark',
})
const errors = []
const posted = []
page.on('pageerror', (err) => errors.push(err.message))
page.on('request', (request) => {
  if (request.url().endsWith('/api/folder-file')) posted.push(request.url())
})
page.setDefaultTimeout(7500)
const dialog = page.getByRole('dialog')
const button = (name, root = dialog) => root.getByRole('button', { name, exact: true })
const check = (name) => dialog.getByRole('checkbox', { name, exact: true })
const state = () => db.rpc('state')
const shot = async (prefix) => {
  if (!process.env.POLKA_FOLDER_PROOF) return
  await page.evaluate(() => document.fonts.ready)
  await wait(180)
  await page.screenshot({ path: path.join(dir, 'build', 'proof', 'folder-' + prefix + '.png') })
}
async function choose() {
  await button('Добавить', page).click()
  const pending = page.waitForEvent('filechooser')
  await button('Папка').click()
  const chooser = await pending
  assert.ok(await chooser.element().evaluate((el) => el.webkitdirectory && !el.multiple))
  await chooser.setFiles(source)
  await page.locator('.folder-import').waitFor()
}
try {
  await db.rpc('previews', { done: false })
  const { generation } = await state()
  const metadata = {
    generation,
    parents: [],
    folders: [{ id: 0, name: 'Course' }],
    name: 'content.txt',
    digest: createHash('sha256').update('content').digest('hex'),
  }
  async function send(metadata, key = db.key, data = 'content') {
    const body = new FormData()
    body.append('metadata', JSON.stringify(metadata))
    body.append('file', new Blob([data]), 'content.txt')
    // The server can reject an invalid or unauthorized header before reading
    // the file. Send a fixed-size body to avoid streaming after a rejection.
    const wire = new Response(body)
    return fetch(db.base + '/api/folder-file', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': wire.headers.get('content-type'),
        Connection: 'close',
      },
      body: await wire.arrayBuffer(),
    })
  }
  assert.equal((await send(metadata, db.clip)).status, 401)
  assert.ok(!(await send({ ...metadata, name: '..' })).ok)
  assert.ok(!(await send({ ...metadata, source: 'untrusted' })).ok)
  assert.ok(!(await send({ ...metadata, generation: 'other' })).ok)
  assert.ok(!(await send({ ...metadata, name: 'a'.repeat(131072) })).ok)
  assert.ok(!(await send(metadata, db.key, 'changed')).ok)
  assert.deepEqual((await state()).folders, [])
  await db.rpc('add', { items: [{ body: 'Учебные материалы' }] })
  await page.goto(db.url)
  await choose()
  assert.equal(await dialog.getByRole('checkbox').count(), 13)
  assert.ok(await check('Черновики').isChecked())
  assert.equal(await check('Копия.jpg').getAttribute('aria-description'), 'Повтор в папке')
  assert.ok(await check('Свет и глубина').isChecked())
  await button('1 / 2').click()
  const number = dialog.getByRole('textbox', { name: 'Номер страницы' })
  await number.fill('2')
  await number.press('Escape')
  await button('1 / 2').waitFor()
  await button('Следующая страница').click()
  await button('2 / 2').waitFor()
  const view = await dialog.locator('.pdf-view').boundingBox()
  const toolbar = await dialog.locator('.pdf-toolbar').boundingBox()
  const toggle = await button('Миниатюры страниц').boundingBox()
  assert.ok(view.height > 300 && toolbar.y >= view.y + view.height - 1)
  assert.ok(toggle.y + toggle.height <= view.y)
  assert.equal(posted.length, 0)
  await shot('pdf')
  await button('Контровой свет.jpg').click()
  await dialog.locator('.import-photo img').waitFor()
  await shot('photo')
  await button('Карта').click()
  assert.equal(await dialog.locator('.import-leaf').count(), 7)
  await shot('map')
  // Only the first selected path goes onto the map, even with both checked.
  const leaves = dialog.locator('.import-leaf')
  await check('Контровой свет.jpg').click()
  assert.equal(await leaves.count(), 7)
  assert.equal(await leaves.filter({ hasText: 'Копия.jpg' }).count(), 1)
  assert.equal(await check('Копия.jpg').getAttribute('aria-description'), null)
  await button('Пропущено файлов · 2').waitFor()
  await check('Контровой свет.jpg').click()
  assert.equal(await leaves.filter({ hasText: 'Копия.jpg' }).count(), 0)
  await check('Практика').click()
  assert.equal(await dialog.locator('.import-leaf').count(), 5)
  assert.equal(await check('Свет и глубина').getAttribute('aria-checked'), 'mixed')
  await dialog.locator('.import-leaf').filter({ hasText: 'Конспект' }).click()
  await dialog.getByText('Утренний туман делит лес на несколько планов.').waitFor()
  await button('Пропущено файлов · 3').click()
  for (const reason of ['Повтор в папке', 'Пустой файл', 'Файл может содержать ключи доступа'])
    await dialog.getByText(reason, { exact: true }).waitFor()
  await shot('skipped')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual((await state()).folders, [])
  assert.equal(posted.length, 0)
  await choose()
  await check('Практика').click()
  await button('Добавить в Polka').click()
  await button('Показать').waitFor()
  await shot('result')
  const saved = await state()
  const root = saved.folders.find((f) => f.name === 'Свет и глубина')
  assert.ok(root)
  assert.deepEqual(
    saved.folders
      .filter((f) => f.parent === root.id)
      .map((f) => f.name)
      .sort(),
    ['Лекции', 'Примеры']
  )
  assert.equal(saved.folders.length, 3)
  assert.equal(saved.items.filter((item) => item.attachment).length, 5)
  assert.equal(posted.length, 5)
  assert.ok(!saved.boards?.length)
  await button('Показать').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.locator('.page-title').getByText('Свет и глубина', { exact: true }).waitFor()
  await page.locator('.drawer').getByText('Примеры', { exact: true }).waitFor()
  await shot('opened')

  // Reimport from Show. Stop after the first commit and explicitly review
  // just the remaining choice. No extra root, empty branch, or copied board.
  await choose()
  await dialog.getByText('Копии попадут в существующую папку.').waitFor()
  assert.equal(await dialog.getByRole('checkbox').count(), 4)
  const gate = Promise.withResolvers()
  await page.route(
    '**/api/folder-file',
    async (route) => {
      await gate.promise
      await route.continue()
    },
    { times: 1 }
  )
  const request = page.waitForRequest('**/api/folder-file')
  await button('Добавить в Polka').click()
  await request
  await button('Остановить').click()
  gate.resolve()
  await button('Проверить ещё раз').click()
  assert.equal(await dialog.getByRole('checkbox').count(), 3)
  await button('Добавить в Polka').click()
  await button('Показать').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await state()).folders.length, 4)
  assert.equal((await state()).items.filter((it) => it.attachment).length, 7)
  await choose()
  assert.equal(await button('Добавить в Polka').count(), 0)
  assert.equal(await dialog.locator('.import-skips li').count(), 10)
  assert.equal(posted.length, 7)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  // Editing the target elsewhere must never retarget an approved upload.
  await file('Отчёт/Сводка.md', 'Изменения за неделю')
  await choose()
  await db.rpc('folder', { name: 'Другое название', id: root.id })
  await button('Добавить в Polka').click()
  await dialog.getByRole('alert').waitFor()
  assert.equal((await state()).folders.length, 4)
  assert.equal((await state()).items.filter((it) => it.attachment).length, 7)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await db.rpc('folder', { name: 'Свет и глубина', id: root.id })

  // A response can be lost after the server committed. The repeated review
  // must see the saved digest before the next write.
  await page.reload()
  await choose()
  await page.evaluate(() => {
    const original = window.fetch
    window.fetch = async (...args) => {
      const response = await original(...args)
      if (response.ok && response.url.endsWith('/api/folder-file')) {
        window.fetch = original
        await response.arrayBuffer()
        throw new TypeError('Simulated lost response')
      }
      return response
    }
  })
  await button('Добавить в Polka').click()
  await button('Проверить ещё раз').click()
  await dialog.getByText('Уже в библиотеке', { exact: true }).waitFor()
  assert.equal(await button('Добавить в Polka').count(), 0)
  assert.equal((await state()).items.filter((it) => it.attachment).length, 8)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  // Deselecting the first branch keeps its duplicate in the second branch.
  await file('A/notes.txt', 'Одинаковый текст')
  await file('B/notes.txt', 'Одинаковый текст')
  await choose()
  const previous = posted.length
  await check('A').click()
  assert.ok(await check('B').isChecked())
  await button('Карта').click()
  assert.equal(await leaves.count(), 1)
  assert.ok(await leaves.getByText('notes.txt').isVisible())
  assert.equal(posted.length, previous)
  await button('Добавить в Polka').click()
  await button('Показать').click()
  await dialog.waitFor({ state: 'hidden' })
  const after = await state()
  const folder = after.folders.find((f) => f.parent === root.id && f.name === 'B')
  assert.ok(folder)
  assert.ok(!after.folders.some((f) => f.name === 'A'))
  assert.deepEqual(
    after.items.filter((it) => it.filename === 'notes.txt').map((it) => it.folder),
    [folder.id]
  )
  assert.equal(posted.length, previous + 1)

  // A cancelled folder pick must restore ordinary multi-file selection.
  await page.setViewportSize({ width: 320, height: 568 })
  await button('Добавить', page).click()
  for (const name of ['Папка', 'Файлы']) {
    const next = page.waitForEvent('filechooser')
    await button(name).click()
    const picker = await next
    assert.deepEqual(await picker.element().evaluate((el) => [el.webkitdirectory, el.multiple]), [
      name === 'Папка',
      name === 'Файлы',
    ])
    await picker.element().dispatchEvent('cancel')
  }

  // A picker without relative paths must not silently flatten a tree.
  const pending = page.waitForEvent('filechooser')
  await button('Папка').click()
  const chooser = await pending
  await chooser.element().evaluate((el) => el.removeAttribute('webkitdirectory'))
  await chooser.setFiles([
    { name: 'Мастерская.md', mimeType: 'text/markdown', buffer: Buffer.from('Мастерская') },
  ])
  const field = dialog.getByRole('textbox', { name: 'Название папки' })
  await field.fill('../bad')
  assert.ok(await button('Добавить в Polka').isDisabled())
  await field.fill('Альбом')
  assert.ok(await button('Добавить в Polka').isEnabled())
  await shot('narrow')
  await button('Карта').click()
  await dialog.locator('.import-map').waitFor()
  await button('Список').click()
  await button('Добавить в Polka').click()
  await button('Показать').click()
  await dialog.waitFor({ state: 'hidden' })
  const final = await state()
  const album = final.folders.find((f) => f.name === 'Альбом')
  assert.ok(album)
  assert.equal(final.items.find((it) => it.filename === 'Мастерская.md').folder, album.id)
  assert.equal(await fs.readFile(path.join(source, 'Отчёт/Сводка.md'), 'utf8'), 'Изменения за неделю')
  console.log(
    'Folder import passed with native selection, subsets, cancellation, stop, retry, stale target, lost response and flat picker'
  )
  assert.deepEqual(errors, [])
} catch (err) {
  console.error('Dialog', (await dialog.innerText({ timeout: 300 }).catch(() => '')).slice(0, 600), errors)
  await shot('issue')
  throw err
} finally {
  await browser.close()
  await db.stop()
}
