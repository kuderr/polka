import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { uploadFile } from './reader.mjs'

// Two opposite channels of nonmusical noise bursts. A stereo downmix would
// cancel them. One half is completely silent and should stay flat.
function recording(first, seconds = 3, rate = 8000) {
  const frames = seconds * rate
  const wav = Buffer.alloc(44 + frames * 4)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(2, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 4, 28)
  wav.writeUInt16LE(4, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  let seed = 41
  for (let i = 0; i < frames; i++) {
    if (first ? i >= frames / 2 : i < frames / 2) continue
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const sample = Math.round(((seed / 2 ** 32) * 2 - 1) * 28000 * (1 - (i % 1900) / 1900))
    wav.writeInt16LE(sample, 44 + i * 4)
    wav.writeInt16LE(-sample, 46 + i * 4)
  }
  return wav
}

async function waveform(parent, first) {
  const halves = await parent.locator('img[data-poster=audio]').evaluate(async (img) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 288
    canvas.height = 150
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, 288, 150)
    function bright(x) {
      // Ignore the baseline and a few boundary pixels.
      return ctx.getImageData(x, 0, 132, 66).data.filter((v, i) => i % 4 === 1 && v > 130).length
    }
    return [bright(6), bright(150)]
  })
  assert.ok(halves[first ? 0 : 1] > 100, 'Missing peaks in ' + halves)
  assert.equal(halves[first ? 1 : 0], 0, 'Unexpected peaks in silent half')
}

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const sample = recording(true)
  const a = await uploadFile(db, 'Интервью.WAV', sample)
  const b = await uploadFile(db, 'Ответ.wav', recording(false))
  const custom = await uploadFile(db, 'Рассказ.wav', recording(true, 2))
  const cover = await fetch(db.base + '/api/file?cover=' + custom + '&name=cover.jpg', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key },
    body: await readFile(new URL('../public/examples/forest.jpg', import.meta.url)),
  })
  assert.ok(cover.ok)
  const bad = await uploadFile(db, 'Ссылка.ogg', Buffer.from('#EXTM3U\nhttps://outside.invalid/list'))
  const large = await uploadFile(db, 'Запись.wav', recording(false, 24, 48000))
  const long = await uploadFile(db, 'Лекция.wav', recording(false, 91))
  const before = await db.rpc('state')
  const hash = (id) => before.items.find((item) => item.id === id).attachment
  const errors = []
  const requests = []
  browser = await launchBrowser()
  const page = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:\/\//, (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== db.base) {
      errors.push('External request to ' + url.origin)
      return route.abort()
    }
    if (url.pathname.startsWith('/api/media/')) requests.push(url.pathname.split('/').pop())
    return route.continue()
  })
  await page.addInitScript(() => {
    window.played = 0
    window.decoded = []
    const decode = OfflineAudioContext.prototype.decodeAudioData
    OfflineAudioContext.prototype.decodeAudioData = function (...args) {
      window.decoded.push(args[0].byteLength)
      return decode.apply(this, args)
    }
    HTMLMediaElement.prototype.play = () => {
      window.played++
      return Promise.reject(Error('Unexpected playback'))
    }
  })
  const item = (id) => page.locator('.material[data-itemid="' + id + '"]')
  const open = (id) => item(id).locator('.material-body').click()
  const detail = page.locator('.card-dialog[data-state=open] .detail-main')
  const poster = detail.locator('button[data-type=audio]')
  const close = async () => {
    await page.getByRole('button', { name: 'К карточке', exact: true }).click()
    await detail.waitFor()
    await page.keyboard.press('Escape')
    await detail.waitFor({ state: 'hidden' })
  }
  const paused = (seconds) =>
    page.waitForFunction((n) => {
      const audio = document.querySelector('.card-media audio')
      return audio && audio.paused && !audio.autoplay && Math.abs(audio.duration - n) < 0.1
    }, seconds)

  await page.goto(db.url)
  await waveform(item(a), true)
  await waveform(item(b), false)
  await item(custom).locator('img.remote:not([data-poster])').waitFor()
  for (const id of [large, long, bad]) await item(id).locator('.file-art').waitFor()
  await open(a)
  await waveform(detail, true)
  await waveform(page.locator('.card-strip-thumb[data-card-id="' + b + '"]'), false)
  assert.equal(await page.locator('audio').count(), 0)
  assert.equal(requests.filter((r) => r === hash(a)).length, 1)
  await poster.click()
  await paused(3)
  await close()
  await open(custom)
  assert.ok(!requests.includes(hash(custom)))
  await detail.locator('.card-cover img').click()
  await paused(2)
  await close()
  for (const [id, seconds] of [
    [long, 91],
    [large, 24],
  ]) {
    await open(id)
    await poster.waitFor()
    assert.equal(await poster.locator('img').count(), 0)
    if (id === large) assert.ok(!requests.includes(hash(id)))
    await poster.press('Enter')
    await paused(seconds)
    const player = page.locator('.card-media audio')
    assert.equal(await player.getAttribute('preload'), 'metadata')
    await player.evaluate((v) => (v.currentTime = 4))
    await page.waitForFunction(() => {
      const v = document.querySelector('.card-media audio')
      return v && !v.seeking && v.currentTime >= 3.9 && v.paused
    })
    await close()
  }
  assert.equal(await page.evaluate(() => window.played), 0)
  const decoded = await page.evaluate(() => window.decoded)
  assert.ok(decoded.length >= 2 && decoded.every((size) => size === sample.length))
  assert.deepEqual(errors, [])
  const after = await db.rpc('state')
  assert.deepEqual(after.items, before.items)
  assert.equal(after.rev, before.rev)
  console.log('Audio posters passed', browser.browserType().name())
} finally {
  await browser?.close()
  await db.stop()
}
