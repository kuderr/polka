// Real isolated server and browser storage. Only desktop bootstrap and folder status are stubbed.
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const root = await fresh()
let db = await start(root)
let browser
try {
  await db.rpc('previews', { done: false })
  const original = { title: 'Урок', url: 'https://example.org/study', body: 'Свет' }
  const changes = {
    title: 'Урок 2',
    url: 'https://example.org/study?t=23',
    body: '## Свет\n\n- [ ] Снять кадр',
  }
  const {
    ids: [id],
  } = await db.rpc('add', { items: [original, { title: 'Другой', body: 'Туман' }] })
  const read = async () => (await db.rpc('state')).items.find((item) => item.id === id)
  const before = await read()
  browser = await launchBrowser()
  const page = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  page.setDefaultTimeout(9500)
  let errors = 0,
    writes = 0
  page.on('pageerror', () => errors++)
  page.on('request', (req) => {
    if (req.url().endsWith('/api/rpc') && req.postDataJSON().op === 'edit') writes++
  })
  await page.route(
    (url) => url.origin !== db.base,
    (r) => r.abort('blockedbyclient')
  )
  await page.addInitScript(
    ({ base, key }) => {
      if (location.origin !== base) return
      const mode = sessionStorage.getItem('test.mode')
      if (mode === 'remote') localStorage.setItem('polka.remote', JSON.stringify({ base, key }))
      else localStorage.removeItem('polka.remote')
      if (mode === 'web') return
      window.isTauri = true
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (name) => {
          if (name === 'bootstrap') return { base, key, root: mode === 'other' ? '/other' : '/local' }
          if (name === 'sync_folder') return { state: mode === 'sync' ? 'ready' : 'off' }
          if (name === 'reference_shortcut') return 'available'
          if (name === 'set_language' || name.startsWith('plugin:')) return 1
          throw Error('Unexpected native call')
        },
      }
    },
    { base: db.base, key: db.key }
  )
  const dialog = page.getByRole('dialog')
  const button = (name, section = dialog) => section.getByRole('button', { name, exact: true })
  const field = (name) => dialog.getByRole('textbox', { name, exact: true })
  const offer = button('Восстановить')
  const count = () =>
    page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('polka.card-edit.')).length)
  const open = async (name = original.title) => {
    await button(name, page).click()
    await dialog.waitFor()
  }
  const edit = async () => {
    await dialog.locator('.card-actions button:not(:disabled)').filter({ hasText: 'Изменить' }).waitFor()
    await page.keyboard.press('Shift+e')
    await field('Заметка').waitFor()
  }
  const cancel = async () => {
    await button('Отмена').click()
    await button('Изменить').waitFor()
  }
  const mode = async (name) => {
    await page.evaluate((name) => sessionStorage.setItem('test.mode', name), name)
    if (name === 'web') {
      await page.goto('about:blank')
      await page.goto(await db.link())
    } else await page.reload()
  }
  await page.goto(db.base)
  await open()
  await button('Добавить задачу').click()
  await field('Новая задача').press('Shift+e')
  assert.equal(await field('Заметка').count(), 0)
  assert.equal(await count(), 0)
  await button('Отмена').click()
  await edit()
  await field('Название').fill(changes.title)
  assert.ok(
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => name.startsWith('polka.card-edit.'))
      const copy = JSON.parse(localStorage.getItem(key))
      return 'title' in copy && !('url' in copy || 'body' in copy)
    })
  )
  await field('Ссылка').fill(changes.url)
  await field('Заметка').fill(changes.body)
  assert.equal(await count(), 1)

  // Simulate a full restart at the same origin. The database identity survives, the process ID does not.
  await page.goto('about:blank')
  await db.stop()
  db = await start(root, db.port)
  await page.goto(db.base)
  await open('Другой')
  await edit()
  assert.equal(await field('Заметка').inputValue(), 'Туман')
  await cancel()
  await page.keyboard.press('Escape')
  await open()
  await offer.waitFor()
  assert.equal(await dialog.locator('.detail-text').innerText(), original.body)
  await page.keyboard.press('Escape')
  await open()
  await offer.click()
  for (const [label, expected] of [
    ['Название', changes.title],
    ['Ссылка', changes.url],
    ['Заметка', changes.body],
  ])
    assert.ok((await field(label).inputValue()) === expected)
  assert.equal(writes, 0)
  assert.equal((await read()).updated, before.updated)
  await button('Сохранить').click()
  await button('Изменить').waitFor()
  assert.equal(writes, 1)
  assert.equal(await count(), 0)
  const saved = await read()
  assert.ok(saved.body === changes.body && saved.title === changes.title && saved.url === changes.url)

  await edit()
  await field('Заметка').fill('Отменить')
  await cancel()
  assert.equal(await count(), 0)
  await edit()
  await field('Заметка').fill('Закрыть')
  await page.keyboard.press('Escape')
  await button('Да, закрыть').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await count(), 0)

  await open(saved.title)
  await edit()
  await field('Заметка').fill('Локальные правки')
  await mode('other')
  await open(saved.title)
  await edit()
  assert.ok((await field('Заметка').inputValue()) === saved.body)
  await mode('local')
  await open(saved.title)
  await offer.waitFor()
  await button('Удалить').click()
  assert.equal(await count(), 0)
  // An old copy, corrupt data or a blocked write must not get in the way of the editor.
  for (const corrupt of [false, true]) {
    await edit()
    await field('Название').fill('Незавершённое название')
    await page.evaluate((corrupt) => {
      const key = Object.keys(localStorage).find((name) => name.startsWith('polka.card-edit.'))
      const record = JSON.parse(localStorage.getItem(key))
      localStorage.setItem(
        key,
        corrupt ? '{' : JSON.stringify({ ...record, time: Date.now() - 8 * 86400000 })
      )
    }, corrupt)
    await page.reload()
    await open(saved.title)
  }
  await edit()
  assert.equal(await count(), 0)
  await page.evaluate(() => {
    const put = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('polka.card-edit.')) throw new DOMException('Full', 'QuotaExceededError')
      return put.call(this, key, value)
    }
    window.restoreStorage = () => {
      Storage.prototype.setItem = put
    }
  })
  await field('Заметка').fill('Мало места')
  await dialog.getByRole('status').waitFor()
  assert.equal(await count(), 0)
  await page.evaluate(() => window.restoreStorage())
  await field('Заметка').fill('Обычная заметка')
  await dialog.getByRole('status').waitFor({ state: 'hidden' })
  assert.equal(await count(), 1)
  await field('Заметка').fill('https://example.org/?token=demo')
  await dialog.getByRole('status').waitFor()
  assert.equal(await count(), 0)
  await field('Заметка').fill('Старая версия')
  assert.equal(await count(), 1)
  await db.rpc('edit', { id, title: saved.title, version: saved.updated, body: 'Другая версия' })
  await page.reload()
  await open(saved.title)
  await edit()
  assert.equal(await field('Заметка').inputValue(), 'Другая версия')
  assert.equal(await count(), 0)
  for (const name of ['sync', 'remote', 'web']) {
    await mode(name)
    await open(saved.title)
    await edit()
    await field('Заметка').fill('Не сохранять')
    assert.equal(await count(), 0, name)
  }
  assert.equal(writes, 1)
  assert.equal(errors, 0)
  console.log(
    'CARD RECOVERY PASS · restart, explicit recovery, cancel, expiry by version and storage isolation'
  )
} finally {
  await browser?.close()
  await db.stop()
}
