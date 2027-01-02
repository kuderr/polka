import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp } from './mcp-client.mjs'
import { pdfPages, twoPages, uploadFile } from './reader.mjs'
import { referenceBridge } from './reference-bridge.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 1 })
  const folder = (await db.rpc('folder', { name: 'Тетрадь и видео' })).id
  // Existing attachment, assigned cover, broken file and renamed playlist.
  const pdf = await uploadFile(db, 'Свет.PDF', twoPages(), folder)
  const custom = await uploadFile(db, 'Схема.pdf', pdfPages(3), folder)
  const response = await fetch(db.base + '/api/file?cover=' + custom + '&name=cover.jpg', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: await readFile(path.join(dir, 'public/examples/forest.jpg')),
  })
  assert.ok(response.ok)
  const broken = await uploadFile(db, 'Чертёж.pdf', Buffer.from('%PDF-1.6\ninvalid'), folder)
  const renamed = await uploadFile(
    db,
    'Поток.mp4',
    Buffer.from('#EXTM3U\nhttps://never.invalid/a.ts'),
    folder
  )
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 840 },
  })
  page.setDefaultTimeout(15000)
  const calls = new Map(),
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/media/')) {
      const hash = url.pathname.split('/').pop()
      calls.set(hash, (calls.get(hash) || 0) + 1)
    }
  })
  await page.route(
    (url) => url.origin !== db.base,
    (route) => {
      errors.push('Unexpected request to ' + new URL(route.request().url()).origin)
      return route.abort()
    }
  )
  await page.addInitScript(() => {
    window.played = 0
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      window.played++
      return play.call(this)
    }
  })
  const card = (id) => page.locator('.material[data-itemid="' + id + '"]')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const press = (key) => page.keyboard.press(key)
  const ready = async (selector) =>
    page.waitForFunction((selector) => {
      const img = document.querySelector(selector)
      return img?.complete && img.naturalWidth > 0
    }, selector)
  await page.goto(db.url)
  await page.locator('.drawer').getByRole('button', { name: 'Тетрадь и видео', exact: true }).click()
  const pdfImage = card(pdf).locator('img[data-poster=pdf]')
  const color = await pdfImage.evaluate(async (img) => {
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img, 0, 0, 20, 20)
    return Array.from(ctx.getImageData(10, 10, 1, 1).data)
  })
  // Page 1 is green and page 2 is orange.
  assert.ok(color[1] > 125 && color[0] < 60 && color[2] > 75, 'First PDF page RGBA ' + color.join(', '))

  // A new upload should appear without a reload. Use the same real local
  // clip in WebM on platforms where H.264 playback isn't available.
  const ext = await page.evaluate(() =>
    document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"') ? 'mp4' : 'webm'
  )
  const film = await uploadFile(
    db,
    'Этюд.' + ext,
    await readFile(path.join(dir, 'site/tours/board-ru.' + ext)),
    folder
  )
  const frame = card(film).locator('img[data-poster=video]')
  const shelf = async () => {
    await pdfImage.evaluate((img) => img.decode())
    await frame.evaluate((img) => img.decode())
  }
  await shelf()
  const checkFrame = async () => {
    const sample = await frame.evaluate(async (img) => {
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(img, 0, 0, 100, 50)
      const red = ctx.getImageData(0, 0, 100, 50).data.filter((_, i) => i % 4 === 0)
      return Math.max(...red) - Math.min(...red)
    })
    assert.ok(sample > 60, 'Video frame red channel range ' + sample)
  }
  await checkFrame()
  const state = await db.rpc('state')
  const generation = state.generation ?? state.identity
  const hash = (id) => state.items.find((i) => i.id === id).attachment
  assert.ok(await card(custom).locator('img.remote:not([data-poster])').count())
  assert.equal(calls.has(hash(custom)), false)
  for (const id of [broken, renamed]) assert.equal(await card(id).locator('.file-art').count(), 1)
  await card(pdf).locator('.material-body').press('Space')
  for (const mode of ['Галерея', 'Список', 'Полка']) {
    await button(mode).click()
    await shelf()
    await card(pdf).and(page.locator('.selected')).waitFor()
  }
  await card(pdf).locator('.material-body').press('Space')
  const board = await db.rpc('saveBoard', {
    generation,
    scope: folder,
    name: 'Кадры',
    scene: {
      nodes: [pdf, film, custom].map((item, i) => ({
        id: 'c' + i,
        kind: 'card',
        item,
        x: i * 320,
        y: 0,
        w: 300,
        h: 216,
      })),
      edges: [],
    },
  })
  await button('Доска').click()
  await ready('.live-card img[data-poster=pdf]')
  await ready('.live-card img[data-poster=video]')
  await button('Полка').click()
  await shelf()
  const before = await db.rpc('state')
  const { call } = await connectToMcp(db, { access: 'read' })
  const read = () => call('read_material', { id: pdf, library_id: generation })
  const original = await read()
  await card(pdf).locator('.material-body').click()
  await ready('.card-strip img[data-poster=video]')
  await ready('.detail-main img[data-poster=pdf]')
  for (const id of [pdf, film]) assert.equal(calls.get(hash(id)), 1)
  assert.equal(await page.evaluate(() => window.played), 0)
  assert.equal(await page.locator('video').count(), 0)
  await press('z')
  await page.locator('.card-full').waitFor()
  await press('i')
  await page.locator('.card-info-toggle[aria-expanded=false]').waitFor()
  await page.locator('.detail-main .file-poster button').click()
  await page.locator('.pdf-page canvas[data-current][aria-busy=false]').first().waitFor()
  await button('К карточке').click()
  await ready('.card-full .detail-main img[data-poster=pdf]')
  await press('Escape')
  await page.locator('.card-full').waitFor({ state: 'hidden' })
  await press('Escape')
  await card(film).locator('.material-body').click()
  await button('Воспроизвести').click()
  await page.waitForFunction(() => document.querySelector('video')?.duration > 0)
  assert.ok(await page.locator('video').evaluate((video) => video.paused && video.currentTime === 0))
  await press('Escape')
  await press('Escape')

  // Hold the reader button while the first page finishes rendering as a
  // poster. Moving the button between pointerdown and pointerup loses the click.
  const poster = Promise.withResolvers()
  await page.route(
    '**/api/media/' + hash(pdf),
    async (route) => {
      await poster.promise
      await route.continue()
    },
    { times: 1 }
  )
  await page.reload()
  await card(pdf).locator('.material-body').click()
  await button('Открыть PDF').hover()
  await page.mouse.down()
  poster.resolve()
  await ready('.detail-main img[data-poster=pdf]')
  await page.mouse.up()
  await page.locator('.pdf-page canvas[data-current][aria-busy=false]').first().waitFor()
  await press('Escape')
  await press('Escape')

  // A paused decoder can report seeked before a frame can be drawn. Leave
  // the canvas black after a seek or untouched for an unindexed recording.
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage
    let time, until
    window.delayedFrames = 0
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      if (source instanceof HTMLVideoElement) {
        // WebKitGTK draws no pixels if the decoder has no render box.
        if (!source.isConnected || !source.getClientRects().length) return
        if (time !== source.currentTime) {
          time = source.currentTime
          until = performance.now() + 50
        }
        if (performance.now() < until) {
          window.delayedFrames++
          if (time) this.fillRect(0, 0, this.canvas.width, this.canvas.height)
          return
        }
      }
      return draw.call(this, source, ...args)
    }
  })
  for (const unindexed of [false, true]) {
    if (unindexed)
      await page.addInitScript(() =>
        Object.defineProperty(HTMLVideoElement.prototype, 'duration', { value: Infinity })
      )
    await page.reload()
    await checkFrame()
    assert.ok(await page.evaluate(() => window.delayedFrames > 0 && window.played === 0))
    assert.equal(await page.locator('video').count(), 0)
  }

  const context = await browser.newContext({ locale: 'ru-RU', reducedMotion: 'reduce' })
  await referenceBridge(context, db, {
    sequence: 1,
    visible: true,
    pin: { kind: 'board', id: board.id, generation },
  })
  const panel = await context.newPage()
  panel.setDefaultTimeout(15000)
  panel.on('pageerror', (e) => errors.push(e.message))
  await panel.goto(db.base + '/?reference=1')
  await panel.waitForFunction(() => {
    const canvas = document.querySelector('.reference-scene canvas')
    const box = document.querySelector('.reference-scene svg')?.viewBox.baseVal
    if (!canvas || !box) return false
    const [r, g] = canvas
      .getContext('2d')
      .getImageData(
        ((150 - box.x) * canvas.width) / box.width,
        ((75 - box.y) * canvas.height) / box.height,
        1,
        1
      ).data
    return r < 60 && g > 125
  })
  // Drag the PDF clear of its old position. The moving crop must show its
  // decoded first page, and Escape must restore it without saving a change.
  await panel.getByRole('button', { name: 'Разблокировать доску' }).click()
  const origin = await panel.locator('.reference-scene svg').evaluate((surface) => {
    const { x, y } = new DOMPoint(150, 75).matrixTransform(surface.getScreenCTM())
    return { x, y }
  })
  const green = (position) =>
    panel.waitForFunction(({ x, y }) => {
      const canvas = document.querySelector('.reference-scene canvas')
      if (!canvas) return false
      const rect = canvas.getBoundingClientRect()
      if (x < rect.left || y < rect.top || x >= rect.right || y >= rect.bottom) return false
      const [r, g, b] = canvas
        .getContext('2d')
        .getImageData(
          ((x - rect.left) / rect.width) * canvas.width,
          ((y - rect.top) / rect.height) * canvas.height,
          1,
          1
        ).data
      return r < 60 && g > 125 && b > 75
    }, position)
  await green(origin)
  await panel.mouse.move(origin.x, origin.y)
  await panel.mouse.down()
  const moved = { x: origin.x, y: origin.y + 215 }
  await panel.mouse.move(moved.x, moved.y, { steps: 4 })
  await green(moved)
  await panel.keyboard.press('Escape')
  await panel.mouse.up()
  await green(origin)
  // The reader owns its keys while the reference board remains mounted.
  await panel.setViewportSize({ width: 320, height: 236 })
  await panel.getByRole('button', { name: 'Листать · 3' }).click()
  const cover = panel.locator('.reference-text .file-poster button')
  const reader = panel.locator('.card-media')
  await cover.click()
  await reader.locator('.pdf-page canvas[data-current][aria-busy=false]').first().waitFor()
  assert.ok(await reader.locator('.pdf-view').evaluate((view) => view.clientHeight > 100))
  assert.equal(await reader.getByRole('button', { name: 'Сохранить файл' }).count(), 0)
  await panel.keyboard.press('ControlOrMeta+k')
  await panel.keyboard.press('ArrowRight')
  await reader.getByText('2 / 2', { exact: true }).waitFor()
  await panel.keyboard.press('Escape')
  await panel.locator('.reference-text .file-poster button:focus').waitFor()
  assert.equal(await panel.locator('.reference-title strong').innerText(), 'Свет.PDF')
  await panel.setViewportSize({ width: 360, height: 450 })
  await panel.keyboard.press('ArrowRight')
  await panel.locator('.reference-text img[data-poster=video]').waitFor()
  await cover.press('Enter')
  const movie = reader.locator('video')
  await panel.waitForFunction(() => document.querySelector('.card-media video')?.duration > 0)
  assert.ok(await movie.evaluate((v) => v.preload === 'metadata' && v.paused && v.currentTime === 0))
  await movie.evaluate((v) => (v.currentTime = v.duration / 2))
  await panel.waitForFunction(() => {
    const v = document.querySelector('.card-media video')
    return v && !v.seeking && v.currentTime > 0 && v.readyState >= 2 && v.paused
  })
  await panel.evaluate(() => window.updateReference({ visible: false }))
  await reader.waitFor({ state: 'detached' })
  await panel.evaluate(() => window.updateReference({ visible: true }))
  await cover.waitFor()
  assert.equal(await reader.count(), 0)
  assert.equal(
    await panel.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('polka.reading.'))),
    false
  )
  await panel.keyboard.press('ArrowRight')
  await panel.locator('.reference-photo button').click()
  await reader.locator('.pdf-reader').waitFor()
  await panel.keyboard.press('Escape')
  await panel.locator('.reference-photo button:focus').waitFor()
  await panel.evaluate((pin) => window.updateReference({ pin }), { kind: 'item', id: film, generation })
  await panel.locator('.reference-text img[data-poster=video]').waitFor()
  await panel.locator('.reference-title').click()
  await panel.locator('.reference-icon img[data-poster=pdf]').first().waitFor()
  assert.deepEqual(await read(), original)
  const after = await db.rpc('state')
  assert.deepEqual(after.items, before.items)
  assert.equal(after.rev, before.rev)
  assert.deepEqual(errors, [])
  console.log('File posters passed', browser.browserType().name(), ext)
} finally {
  await closeMcpClients()
  await browser?.close()
  await db.stop()
}
