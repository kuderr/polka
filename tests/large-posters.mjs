import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'
import { twoPages, uploadFile } from './reader.mjs'

const MiB = 1024 * 1024
// Append a legal gap before each file's final index. The original drawing
// commands and video samples keep their byte offsets, with no external codec.
function documentWithTail() {
  const pdf = twoPages()
  const at = pdf.indexOf('xref')
  const length = 48 * MiB
  const head = Buffer.from('7 0 obj\n<< /Length ' + length + ' >>\nstream\n')
  const end = Buffer.from('\nendstream\nendobj\n')
  const trailer = pdf
    .subarray(at)
    .toString()
    .replace('xref\n0 7', 'xref\n0 8')
    .replace('trailer', String(at).padStart(10, '0') + ' 00000 n \ntrailer')
    .replace('/Size 7', '/Size 8')
    .replace('startxref\n' + at, 'startxref\n' + (at + head.length + length + end.length))
  return Buffer.concat([pdf.subarray(0, at), head, Buffer.alloc(length), end, Buffer.from(trailer)])
}

async function movieWithTail(box) {
  const film = await readFile(path.join(dir, 'site/tours/board-ru.mp4'))
  const start = film.indexOf('moov') - 4
  assert.ok(start > 0)
  const index = Buffer.from(film.subarray(start, start + film.readUInt32BE(start)))
  film.write('free', start + 4)
  const gap = Buffer.alloc(64 * MiB)
  gap.writeUInt32BE(gap.length)
  gap.write(box, 4)
  return Buffer.concat([film, gap, index])
}

const db = await start(await fresh())
let browser
try {
  const folder = (await db.rpc('folder', { name: 'Книги' })).id
  await db.rpc('folder', { name: 'Другие' })
  const pdf = await uploadFile(db, 'Книга.pdf', documentWithTail(), folder)
  // A large padding box may be removed, a media payload must keep its offsets.
  const film = await uploadFile(db, 'Кадр.mp4', await movieWithTail('free'), folder)
  const recording = await uploadFile(db, 'Запись.mp4', await movieWithTail('mdat'), folder)
  const before = await db.rpc('state')
  const item = (id) => before.items.find((it) => it.id === id)
  const expectVideo = async (page) =>
    page.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'))
  browser = await launchBrowser()
  const page = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  page.setDefaultTimeout(16000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    window.aborts = 0
    const fetch = window.fetch
    window.fetch = function (url, options) {
      if (String(url).includes('/api/media/'))
        options?.signal?.addEventListener('abort', () => window.aborts++, { once: true })
      return fetch.call(this, url, options)
    }
  })
  const folderButton = (name) => page.locator('.drawer').getByRole('button', { name, exact: true })
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  const blocked = '**/api/media/*'
  const hold = async (route) => {
    await pending
    await route.abort().catch(() => {})
  }
  await page.route(blocked, hold)
  const waiting = page.waitForRequest((request) => request.url().includes('/api/media/'))
  await page.goto(db.url)
  await waiting
  await folderButton('Другие').click()
  await page.waitForFunction(() => window.aborts > 0)
  release()
  await page.unroute(blocked, hold)

  const stats = []
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (!url.pathname.startsWith('/api/media/')) return
    const range = response.request().headers().range
    const headers = response.headers()
    stats.push({
      hash: url.pathname.split('/').pop(),
      range,
      status: response.status(),
      bytes: Number(headers['content-length']),
      query: !!url.search,
    })
  })
  const video = await expectVideo(page)
  const start = Date.now()
  await folderButton('Книги').click()
  await page.waitForFunction((video) => {
    const ready = (kind) =>
      Array.from(document.querySelectorAll('.material img[data-poster=' + kind + ']')).filter(
        (img) => img.complete && img.naturalWidth > 0
      ).length
    return ready('pdf') === 1 && (!video || ready('video') === 2)
  }, video)
  const elapsed = Date.now() - start
  for (const id of [pdf, ...(video ? [film, recording] : [])]) {
    const row = item(id)
    const requests = stats.filter((r) => r.hash === row.attachment)
    assert.ok(requests.length >= 2)
    for (const request of requests) {
      assert.equal(request.status, 206)
      assert.match(request.range, /^bytes=\d+-\d+$/)
      assert.equal(request.query, false)
    }
    const total = requests.reduce((sum, r) => sum + r.bytes, 0)
    assert.ok(total <= 32 * MiB && total < row.size)
    console.log(row.filename, requests.length, 'ranges', total, 'of', row.size, 'bytes')
  }
  // An old server that ignores Range may answer 200. Its response must
  // never turn a thumbnail into a background full-file download.
  const legacy = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  legacy.setDefaultTimeout(12000)
  let probes = 0,
    explicit = 0
  legacy.on('pageerror', (e) => errors.push(e.message))
  await legacy.addInitScript(() => {
    window.mediaBodies = 0
    const blob = Response.prototype.blob
    Response.prototype.blob = function () {
      if (this.url.includes('/api/media/')) window.mediaBodies++
      return blob.call(this)
    }
  })
  await legacy.route(blocked, (route) => {
    if (route.request().headers().range) probes++
    else explicit++
    return route.fulfill({ status: 200, body: twoPages(), contentType: 'application/octet-stream' })
  })
  const responded = legacy.waitForResponse((response) => response.url().includes('/api/media/'))
  await legacy.goto(await db.link())
  const row = legacy.locator('.material[data-itemid="' + pdf + '"]')
  await row.waitFor()
  await responded
  await row.locator('.material-body').click()
  await legacy.getByRole('button', { name: 'Открыть PDF', exact: true }).click()
  await legacy.locator('.pdf-page canvas[data-current][aria-busy=false]').first().waitFor()
  assert.equal(probes, 1)
  assert.equal(explicit, 1)
  assert.equal(await legacy.evaluate(() => window.mediaBodies), 1)
  assert.deepEqual(errors, [])
  assert.equal((await db.rpc('state')).rev, before.rev)
  console.log('Large posters passed', browser.browserType().name(), elapsed + 'ms')
} finally {
  await browser?.close()
  await db.stop()
}
