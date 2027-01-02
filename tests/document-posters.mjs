import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { examples } from './office-fixture.mjs'
import { uploadFile } from './reader.mjs'
import { referenceBridge } from './reference-bridge.mjs'

// Compare sampled pixels within each browser. Comparing re-encoded PNGs
// can fail in WebKit even when the image content is identical.
async function pixels(image) {
  await image.waitFor()
  const { contrast, sample } = await image.evaluate(async (img) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 144
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const red = rgba.filter((_, i) => i % 4 === 0)
    const sample = btoa(String.fromCharCode(...red))
    return { contrast: Math.max(...red) - Math.min(...red), sample }
  })
  assert.ok(contrast > 35, 'Expected visible document content')
  return sample
}

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const folder = (await db.rpc('folder', { name: 'Занятия' })).id
  const files = await examples()
  const put = (name, data) => uploadFile(db, name, Buffer.from(data ?? files[name]), folder)
  // End the 64 KiB sample midway through a UTF-8 letter. The poster should
  // still render and the reader must have access to the rest of the source.
  const source = 'const air = "clear"\n//'.padEnd(65535, 'x') + 'Я\n// Финал'
  // Two text files have identical names, extensions and byte counts.
  const cases = [
    ['Урок.PPTX', 'pptx', '.pdf-page .office-frame', 'Глава 1 & тема'],
    ['Задание.docx', 'docx', '.office-document h2', 'Лес & свет'],
    ['Замеры.xlsx', 'xlsx', '.office-reader tbody', 'Дуб'],
    ['Цвет.CSV', 'csv', 'tbody', 'Индиго', 'Тон;Код\nИндиго;4B0082'],
    ['Погода.tsv', 'tsv', 'tbody', 'Туман', 'День\tНебо\nУтро\tТуман'],
    ['Камера.json', 'json', '.json-tree', 'Затвор', '{"Затвор":125}'],
    ['Журнал.jsonl', 'jsonl', '.json-tree', 'Берег', '"Берег"\n"Равнина"'],
    ['Обзор.md', 'markdown', '.file-markdown', 'Маяк', '# Маяк\n\n![Фото](https://outside.invalid/x)'],
    ['План.txt', 'text', 'pre', 'Прохладный', 'Прохладный рассвет'],
    ['План.txt', 'text', 'pre', 'Серебряный', 'Серебряный рассвет'],
    ['Код.ts', 'text', 'pre', 'Финал', source],
  ]
  const docs = []
  for (const [name, kind, selector, text, data] of cases) {
    const id = await put(name, data)
    docs.push({ id, name, selector, text, image: '.file-poster img[data-poster=' + kind + ']' })
  }
  const broken = await put('Ошибка.docx')
  const unknown = await put('Резерв.bin', [0, 255, 1, 0])
  const custom = await put('Эскиз.md', '# Контуры')
  const cover = await fetch(db.base + '/api/file?cover=' + custom + '&name=cover.jpg', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: await readFile(new URL('../public/examples/forest.jpg', import.meta.url)),
  })
  assert.ok(cover.ok)
  const state = await db.rpc('state')
  const generation = state.generation ?? state.identity
  const hash = (id) => state.items.find((item) => item.id === id).attachment
  const board = await db.rpc('saveBoard', {
    generation,
    scope: folder,
    name: 'Документы',
    scene: {
      nodes: docs.map(({ id }, index) => ({
        id: 'doc' + id,
        kind: 'card',
        item: id,
        x: (index % 4) * 280,
        y: Math.floor(index / 4) * 210,
        w: 260,
        h: 190,
      })),
      edges: [],
    },
  })
  const before = await db.rpc('state')
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1680, height: 1260 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const requests = []
  await page.route(/^https?:\/\//, (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== db.base) {
      errors.push('Unexpected request to ' + url.origin)
      return route.abort()
    }
    if (url.pathname.startsWith('/api/media/')) requests.push({ url, range: route.request().headers().range })
    return route.continue()
  })
  const item = (id) => page.locator('.material[data-itemid="' + id + '"]')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const requestsFor = (id) => requests.filter(({ url }) => url.pathname.split('/')[3] === hash(id))
  await page.goto(db.url)
  await page.locator('.drawer').getByRole('button', { name: 'Занятия', exact: true }).click()
  for (const doc of docs) doc.sample = await pixels(item(doc.id).locator(doc.image))
  assert.equal(new Set(docs.map((doc) => doc.sample)).size, docs.length, 'File contents should differ')
  for (const { id, name } of docs.filter((doc) => Object.hasOwn(files, doc.name))) {
    const calls = requestsFor(id)
    assert.ok(calls.length, name)
    for (const { url } of calls) {
      assert.ok(url.pathname.endsWith('/office'))
      assert.equal(url.searchParams.get('poster'), 'true')
      assert.equal(url.searchParams.get('id'), String(id))
      assert.equal(url.searchParams.get('generation'), String(generation))
    }
  }
  const sourceCalls = requestsFor(docs.find((doc) => doc.name === 'Код.ts').id)
  assert.ok(sourceCalls.length && sourceCalls.every(({ range }) => range === 'bytes=0-65535'))
  await pixels(item(custom).locator('img.remote:not([data-poster])'))
  for (const id of [unknown, broken]) await item(id).locator('.file-art').waitFor()
  for (const id of [unknown, custom]) assert.equal(requestsFor(id).length, 0)

  await button('Доска').click()
  for (const doc of docs) {
    const node = page.locator('.react-flow__node[data-id="doc' + doc.id + '"] .live-card')
    assert.ok((await pixels(node.locator(doc.image))) === doc.sample, 'Board ' + doc.name)
  }
  await button('Полка').click()
  const reader = page.locator('.card-media[data-state=open]')
  const detail = page.locator('.card-dialog[data-state=open]')
  const closeCard = async () => {
    await page.keyboard.press('Escape')
    await detail.waitFor({ state: 'hidden' })
  }
  await item(unknown).locator('.material-body').click()
  await detail.getByRole('button', { name: 'Сохранить файл', exact: true }).waitFor()
  assert.equal(await detail.locator('.detail-main .file-poster').count(), 0)
  assert.equal(requestsFor(unknown).length, 0)
  await closeCard()

  // Use the chosen cover on the shelf, but open the attachment on a click.
  await item(custom).locator('.material-body').click()
  const coverImage = detail.locator('.card-cover img.remote:not([data-poster])')
  await coverImage.waitFor()
  assert.equal(requestsFor(custom).length, 0)
  await coverImage.click()
  await reader.getByRole('heading', { name: 'Контуры', exact: true }).waitFor()
  await button('К карточке').click()
  await coverImage.waitFor()
  await closeCard()

  for (const { id, name, image, selector, text, sample } of docs) {
    await item(id).locator('.material-body').click()
    if (name === 'Код.ts') {
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.setViewportSize({ width: 360, height: 720 })
    }
    const poster = detail.locator('.detail-main ' + image)
    const thumb = detail.locator('.card-strip-thumb[aria-current][data-card-id="' + id + '"] ' + image)
    assert.ok((await pixels(thumb)) === sample, 'Filmstrip ' + name)
    assert.ok((await pixels(poster)) === sample, 'Card ' + name)
    if (name === 'Задание.docx') await detail.locator('.detail-main .file-poster button').press('Enter')
    else await poster.click()
    await reader.getByRole('heading', { name, exact: true }).waitFor()
    await reader.locator(selector).filter({ hasText: text }).first().waitFor()
    if (name === 'Урок.PPTX') await button('1 / 24').waitFor()
    if (name === 'Замеры.xlsx') await reader.getByRole('combobox').waitFor()
    await button('К карточке').click()
    await poster.waitFor()
    await closeCard()
  }
  // A stationary reference board should fill beyond the first batch. Count
  // distinct decoded posters on the visible canvas, not just media requests.
  const context = await browser.newContext({ locale: 'ru-RU', reducedMotion: 'reduce' })
  await referenceBridge(context, db, {
    sequence: 1,
    visible: true,
    pin: { kind: 'board', id: board.id, generation },
  })
  const panel = await context.newPage()
  panel.setDefaultTimeout(12000)
  panel.on('pageerror', (e) => errors.push(e.message))
  await panel.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage
    const sources = new WeakMap()
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      const result = draw.call(this, source, ...args)
      if (source instanceof HTMLImageElement && source.naturalWidth) {
        const images = sources.get(this.canvas) ?? new Set()
        images.add(source.src)
        sources.set(this.canvas, images)
        this.canvas.dataset.posters = images.size
      }
      return result
    }
  })
  await panel.goto(db.base + '/?reference=1')
  await panel.locator('.reference-scene canvas[data-posters="' + docs.length + '"]').waitFor()
  await context.close()
  const after = await db.rpc('state')
  assert.deepEqual(after.items, before.items)
  assert.equal(after.rev, before.rev)
  assert.deepEqual(errors, [])
  console.log('Document posters passed', browser.browserType().name(), docs.length, 'attachments')
} finally {
  await browser?.close()
  await db.stop()
}
