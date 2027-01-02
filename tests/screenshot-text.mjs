import assert from 'node:assert/strict'
import { Resvg } from '@resvg/resvg-js'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

// Deterministic word boxes exercise the actual viewer and loopback library on
// every platform. tests/screenshot-vision.mjs separately runs the native path.
const words = [
  { text: 'Multiply', x: 0.15, y: 0.2, width: 0.1, height: 0.04 },
  { text: 'Жёлтый', x: 0.39, y: 0.4, width: 0.1, height: 0.04 },
  { text: 'Multiply', x: 0.7, y: 0.7, width: 0.1, height: 0.04 },
]
function sample(words) {
  const labels = words.map(
    (w) => `<g transform="translate(${w.x * 1600},${w.y * 900})">
      <rect width="160" height="36" fill="#eef1f7"/>
      <text y="31.5" font-family="Arial" font-size="36">${w.text}</text>
    </g>`
  )
  return new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="100%" height="100%" fill="white"/>' +
      labels.join('') +
      '</svg>'
  )
    .render()
    .asPng()
}

const db = await start(await fresh())
const browser = await launchBrowser()
const errors = []
async function desktop(page, replies) {
  await page.addInitScript(
    ({ base, key, replies }) => {
      const mode = new URLSearchParams(location.search).get('mode')
      localStorage.setItem('polka.language', 'ru')
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
      if (mode === 'web') return
      const connection = { base, key, root: '/local/test', imageText: mode !== 'unsupported' }
      if (mode === 'remote') localStorage.setItem('polka.remote', JSON.stringify(connection))
      else localStorage.removeItem('polka.remote')
      window.scans = []
      window.isTauri = true
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (name, args) => {
          if (name === 'bootstrap') return connection
          if (name === 'set_language' || name.startsWith('plugin:')) return 1
          if (name === 'sync_folder') return { state: 'off' }
          if (name === 'recognize_image') {
            window.scans.push(args)
            if (window.hold) await new Promise((resolve) => (window.release = resolve))
            if (window.fail) throw Error('private diagnostic')
            return replies[args.original] ?? []
          }
          throw Error('Unexpected native call ' + name)
        },
      }
    },
    { base: db.base, key: db.key, replies }
  )
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (message) => {
    if (/Multiply|Жёлтый|private diagnostic/i.test(message.text())) errors.push('private console message')
  })
  await page.route(
    (url) => url.origin !== db.base,
    (route) => {
      errors.push('external request')
      return route.abort()
    }
  )
}
async function upload(bytes, cover = 0) {
  const r = await fetch(db.base + '/api/file?name=graph.png&cover=' + cover, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: bytes,
  })
  assert.ok(r.ok)
  return r.json()
}

try {
  await db.rpc('previews', { done: false })
  const {
    ids: [id],
  } = await upload(sample(words))
  const {
    ids: [note],
  } = await db.rpc('add', { items: [{ title: 'Запись', body: 'Начало. '.repeat(350) + 'Рубеж' }] })
  await upload(sample([words[1]]), note)
  const initial = await db.rpc('state')
  const generation = initial.generation ?? initial.identity
  const hash = initial.items.find((i) => i.id === id).attachment
  const cover = initial.items.find((i) => i.id === note).originalCover
  const selection = { generation, name: 'Графы', ids: [id, note] }
  async function share(operation, data) {
    const r = await fetch(db.base + '/api/share/' + operation, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    assert.ok(r.ok)
    return operation === 'preview' ? r.json() : Buffer.from(await r.arrayBuffer())
  }
  const { digest } = await share('preview', selection)
  const archive = () => share('export', { ...selection, digest })
  const originalZip = await archive()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 820 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  await desktop(page, { [hash]: words, [cover]: [words[1]] })
  const card = (id) => page.locator('.material[data-itemid="' + id + '"] .material-body')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const openViewer = async () => {
    await card(id).click()
    await button('Увеличить изображение').click()
    await page.locator('.image-viewer img').evaluate((image) => image.decode())
  }
  const viewer = page.locator('.image-viewer')
  const search = page.locator('.image-find input')
  const query = page.locator('.quick-search input')
  const find = button('Найти текст на снимке')
  const settings = page.getByRole('switch', { name: 'Искать текст на снимках' })
  const openSettings = async () => {
    await page.locator('.page-label').click()
    await page.keyboard.press('ControlOrMeta+,')
    await page.getByRole('dialog').getByRole('button', { name: 'Библиотека', exact: true }).click()
    await settings.waitFor()
  }
  const escape = () => page.keyboard.press('Escape')
  const close = async () => {
    await escape()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  const aligned = async (target) => {
    await page.waitForFunction(({ x, y, width, height }) => {
      const viewer = document.querySelector('.image-viewer')
      const img = viewer?.querySelector('img')
      const rect = viewer?.querySelector('rect[data-active=true]')?.getBoundingClientRect()
      if (!img || !rect) return false
      const box = viewer.getBoundingClientRect(),
        area = img.getBoundingClientRect()
      const scale = Math.min(area.width / img.naturalWidth, area.height / img.naturalHeight)
      const midX = rect.left + rect.width / 2,
        midY = rect.top + rect.height / 2
      return (
        midX >= box.left &&
        midX <= box.right &&
        midY >= box.top &&
        midY <= box.bottom &&
        Math.abs(midX - (area.left + area.width / 2 + (x + width / 2 - 0.5) * img.naturalWidth * scale)) <
          1.5 &&
        Math.abs(midY - (area.top + area.height / 2 + (y + height / 2 - 0.5) * img.naturalHeight * scale)) <
          1.5
      )
    }, target)
  }
  for (const mode of ['web', 'unsupported', 'remote']) {
    await page.goto(mode === 'web' ? db.url.replace('/#', '/?mode=web#') : db.base + '/?mode=' + mode)
    await openViewer()
    assert.equal(await find.count(), 0)
  }

  await page.goto(db.base)
  await openViewer()
  assert.deepEqual(await page.evaluate(() => window.scans), [])
  await find.focus()
  await page.keyboard.press('Enter')
  await search.fill('Multiply')
  await aligned(words[0])
  assert.deepEqual(await page.evaluate(() => window.scans), [{ generation, id, original: hash }])
  await search.evaluate((node) =>
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
  )
  await aligned(words[0])
  await search.press('Enter')
  await aligned(words[2])
  await button('Увеличить совпадение').click()
  await page.locator('.image-viewer .actual').waitFor()
  await aligned(words[2])
  await page.setViewportSize({ width: 360, height: 720 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await aligned(words[2])
  await search.press('Shift+Enter')
  await aligned(words[0])
  await button('Следующее совпадение').click()
  await aligned(words[2])
  await button('Вписать').click()
  await aligned(words[2])
  assert.ok(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await search.fill('желтый')
  await aligned(words[1])
  await search.fill('пусто')
  await page.locator('.image-find').getByText('Совпадений нет').waitFor()
  await escape()
  await page.waitForFunction(
    () => document.activeElement?.getAttribute('aria-label') === 'Найти текст на снимке'
  )
  assert.equal(await viewer.locator('rect').count(), 0)
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.evaluate(() => (window.fail = true))
  await find.click()
  await button('Повторить').click({ trial: true })
  assert.ok(!(await page.locator('body').innerText()).includes('private diagnostic'))
  await page.evaluate(() => (window.fail = false))
  await button('Повторить').click()
  await search.fill('Multiply')
  await aligned(words[0])
  await button('К карточке').click()
  await page.locator('.card-dialog').waitFor()
  await close()
  assert.deepEqual(await db.rpc('state'), initial)

  const agent = await connectToMcp(db, { readonly: true })
  await inspectTools(agent.send, 1)
  async function authored() {
    return [
      await agent.call('library_overview'),
      await agent.call('search_materials', { query: 'Multiply' }),
      await agent.call('read_material', { id }),
      await agent.call('batch_read_materials', { ids: [id, note] }),
    ]
  }
  const before = await authored()
  assert.deepEqual(before[1].items, [])
  await page.keyboard.press('ControlOrMeta+k')
  await query.fill('Multiply')
  await page.getByText('Ничего не найдено').waitFor()
  await openSettings()
  assert.equal(await settings.getAttribute('aria-checked'), 'false')
  await settings.click()
  await page.getByText('Обработано 2 из 2').waitFor()
  await close()
  await page.locator('.on-image').waitFor()
  for (const name of ['Галерея', 'Список', 'Полка']) {
    await button(name).click()
    await page.locator('.on-image').waitFor()
    assert.equal(await page.locator('.on-image').count(), 1)
  }
  assert.deepEqual(await authored(), before)
  assert.deepEqual(await db.rpc('state'), initial)
  assert.ok(originalZip.equals(await archive()), 'the exported ZIP must be byte-for-byte unchanged')
  const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
  assert.doesNotMatch(stored, /Multiply|Жёлтый|private diagnostic/i)
  await query.fill('рубеж жёлтый')
  await card(note).waitFor()
  assert.equal(await card(id).count(), 0)
  await query.fill('Multiply')
  await query.press('Enter')
  await aligned(words[0])
  assert.equal(await search.inputValue(), 'Multiply')
  await button('К карточке').click()
  await close()
  assert.equal(await query.inputValue(), 'Multiply')
  await db.rpc('trash', { ids: [id], trashed: true })
  await card(id).waitFor({ state: 'hidden' })
  await db.rpc('trash', { ids: [id], trashed: false })
  await card(id).waitFor()
  await upload(sample([words[1]]), id)
  await card(id).waitFor({ state: 'hidden' })
  await query.fill('жёлтый')
  await card(id).waitFor()
  await openSettings()
  await settings.click()
  const heldAt = await page.evaluate(() => {
    window.hold = true
    return window.scans.length
  })
  await settings.click()
  await page.waitForFunction(() => typeof window.release === 'function')
  // An import can replace the catalog array repeatedly while this
  // screenshot is still being read. No duplicate should queue behind it.
  await close()
  await query.fill('')
  for (let n = 0; n < 3; n++) {
    const title = 'Соседняя карточка ' + n
    await db.rpc('edit', { id, title, body: '' })
    await page.getByText(title, { exact: true }).waitFor()
    await page.waitForTimeout(140)
  }
  assert.equal(await page.evaluate(() => window.scans.length), heldAt + 1)
  await query.fill('жёлтый')
  await openSettings()
  await settings.click()
  await page.evaluate(() => window.release())
  await close()
  await page.getByText('Ничего не найдено').waitFor()
  assert.equal(await page.locator('.on-image').count(), 0)
  await db.rpc('agentAccess', { id: 0 })
  await inspectTools(agent.send, 0)
  const denied = await agent.call('search_materials', { query: 'Multiply' }, true)
  assert.equal(denied.code, 'access_denied')
  await page.reload()
  await card(id).waitFor()
  assert.deepEqual(await page.evaluate(() => window.scans), [])
  // Keep the same numeric card and original while replacing the generation
  // under a delayed recognition reply. The fresh library must opt in again.
  await page.evaluate(() => (window.hold = true))
  await openSettings()
  await settings.click()
  await page.waitForFunction(() => typeof window.release === 'function')
  await close()
  await page.route(db.base + '/api/rpc', async (route) => {
    if (route.request().postDataJSON().op !== 'state') return route.continue()
    const response = await route.fetch()
    const catalog = await response.json()
    return route.fulfill({ response, json: { ...catalog, generation: 'other-library' } })
  })
  await db.rpc('edit', { id, title: 'Другой граф', body: '' })
  await page.getByText('Другой граф', { exact: true }).waitFor()
  await page.evaluate(() => window.release())
  await openSettings()
  assert.equal(await settings.getAttribute('aria-checked'), 'false')
  assert.equal(await page.evaluate(() => window.scans.length), 1)
  assert.deepEqual(errors, [])
  console.log(
    'SCREENSHOT TEXT PASS · explicit viewer, session index, resize, zoom, IME, replacement, clear and MCP isolation'
  )
} finally {
  await closeMcpClients()
  await browser.close()
  await db.stop()
}
