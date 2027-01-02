import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { wait } from './fixture.mjs'
import { twoPages, uploadFile } from './reader.mjs'

// A silent PCM file and a short local recording. No checked-in media or external sites.
function silence() {
  const pcm = Buffer.alloc(8000 * 2 * 5 + 44)
  pcm.write('RIFF', 0)
  pcm.writeUInt32LE(pcm.length - 8, 4)
  pcm.write('WAVEfmt ', 8)
  pcm.writeUInt32LE(16, 16)
  pcm.writeUInt16LE(1, 20)
  pcm.writeUInt16LE(1, 22)
  pcm.writeUInt32LE(8000, 24)
  pcm.writeUInt32LE(16000, 28)
  pcm.writeUInt16LE(2, 32)
  pcm.writeUInt16LE(16, 34)
  pcm.write('data', 36)
  pcm.writeUInt32LE(pcm.length - 44, 40)
  return pcm
}

async function movie(browser, dir) {
  const size = { width: 240, height: 160 }
  const page = await browser.newPage({ viewport: size, recordVideo: { dir, size } })
  const video = page.video()
  try {
    await page.setContent('<body style="background:#32716b">1</body>')
    await wait(1600)
    await page.setContent('<body style="background:#ed9157">2</body>')
    await wait(1600)
  } finally {
    await page.close()
  }
  return fs.readFile(await video.path())
}

export async function inspectFileHistory(db, browser) {
  await db.rpc('previews', { done: false })
  const { id: folder } = await db.rpc('folder', { name: 'Практикум' })
  const audio = await uploadFile(db, 'Лекция.wav', silence(), folder)
  const video = await uploadFile(db, 'Урок.webm', await movie(browser, db.root), folder)
  const pdf = await uploadFile(
    db,
    'Пособие.pdf',
    Buffer.concat([twoPages(), Buffer.from('\n% example')]),
    folder
  )
  const before = await db.rpc('state')
  const file = (id) => before.items.find((i) => i.id === id)
  const key = 'polka.reading.' + (before.generation ?? before.identity)
  const options = { locale: 'ru-RU', viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' }
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const resume = button('Продолжить', page.locator('.drawer'))
  const media = page.locator('audio,video')
  const pdfPage = page.locator('.pdf-page[aria-busy=false]')
  const close = async () => {
    await button('К карточке').click()
    await page.locator('.card-dialog').waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  const positions = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key)
  const clear = async () => {
    await button('Недавние', page.locator('.drawer')).press('Enter')
    await page.getByRole('menuitem', { name: 'Очистить историю' }).click()
    await resume.waitFor({ state: 'hidden' })
    assert.deepEqual(await positions(), [])
  }
  await page.addInitScript((k) => {
    const set = Storage.prototype.setItem
    window.positionWrites = 0
    Storage.prototype.setItem = function (name, value) {
      if (name === k) window.positionWrites++
      set.call(this, name, value)
    }
  }, key)
  await page.goto(await db.link())
  for (const id of [audio, video]) {
    const savedTime = async () => (await positions()).find((mark) => mark.id === id)?.position.seconds
    const writes = () => page.evaluate(() => window.positionWrites)
    const ready = () =>
      page.waitForFunction(() => {
        const player = document.querySelector('audio,video')
        return player?.readyState >= 1 && !player.seeking && Number.isFinite(player.duration)
      })
    await button(file(id).title).click()
    await button('Воспроизвести').click()
    if (
      id === video &&
      !(await page.evaluate(() => document.createElement('video').canPlayType('video/webm; codecs="vp8"')))
    ) {
      await page.getByRole('dialog').getByRole('alert').waitFor()
      console.log('READER FORMAT · WebM/VP8 unavailable in', browser.browserType().name())
      await close()
      continue
    }
    await ready()
    assert.ok(await media.evaluate((player) => player.paused && !player.autoplay))
    await media.evaluate((player) => {
      player.currentTime = 0.6
    })
    await page.waitForFunction(
      ([k, id]) =>
        JSON.parse(localStorage.getItem(k))?.find((entry) => entry.id === id)?.position.seconds > 0.4,
      [key, id]
    )
    const baseline = await writes()
    await media.evaluate(async (player) => {
      player.muted = true
      await player.play()
    })
    await page.waitForFunction(() => document.querySelector('audio,video').currentTime > 1)
    assert.equal(await writes(), baseline, 'Playing frames must not write history')
    await media.evaluate((player) => player.pause())
    await page.waitForFunction((n) => window.positionWrites > n, baseline)
    const paused = await savedTime()
    await close()
    await page.reload()
    await resume.press('Enter')
    await ready()
    assert.ok(
      await media.evaluate((player, t) => player.paused && Math.abs(player.currentTime - t) < 0.15, paused)
    )
    const old = await media.elementHandle()
    await media.evaluate(async (player) => {
      player.muted = true
      // Leave room for a delayed Playwright click on this short recording.
      // Reaching the end would correctly clear the position instead.
      player.playbackRate = 0.25
      await player.play()
    })
    await page.waitForFunction((t) => document.querySelector('audio,video').currentTime > t + 0.2, paused)
    await close()
    const final = await old.evaluate(({ paused, ended, currentTime }) => ({ paused, ended, currentTime }))
    assert.ok(final.paused)
    assert.equal(final.ended, false, 'The close action must happen during playback')
    const closed = await savedTime()
    assert.ok(closed > paused)
    assert.ok(Math.abs(closed - final.currentTime) < 0.15, 'Save the actual time at close')
    await button(file(id).title).click()
    await button('Воспроизвести').click()
    await ready()
    assert.ok(
      await media.evaluate((player, t) => player.paused && Math.abs(player.currentTime - t) < 0.15, closed)
    )
    await media.evaluate(async (player) => {
      player.muted = true
      player.currentTime = player.duration - 0.25
      await player.play()
    })
    await page.waitForFunction(() => document.querySelector('audio,video').ended)
    await close()
    assert.equal(await savedTime(), 0)
    await resume.click()
    await ready()
    assert.ok(await media.evaluate((player) => player.paused && player.currentTime === 0))
    await close()
    console.log('PLAYBACK PASS', file(id).filename, '· seek, pause, close, restart, no autoplay, completion')
  }
  // The slot looked valid, but metadata for this player puts it past the end.
  await page.evaluate(
    ([k, id]) => {
      const saved = JSON.parse(localStorage.getItem(k))
      saved.find((e) => e.id === id).position = { seconds: 60, duration: 90 }
      localStorage.setItem(k, JSON.stringify(saved))
    },
    [key, audio]
  )
  await button(file(audio).title).click()
  await button('Воспроизвести').click()
  await page.waitForFunction(() => document.querySelector('audio')?.readyState >= 1)
  assert.ok(await media.evaluate((player) => player.paused && player.currentTime === 0))
  await close()
  assert.equal((await db.rpc('state')).rev, before.rev)
  const original = await fetch(db.base + '/api/media/' + file(audio).attachment, {
    headers: { Authorization: 'Bearer ' + db.key },
  })
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), silence())
  await clear()

  // Never apply another file's bookmark. An invalid page count also resets zoom.
  const hash = file(pdf).attachment
  const fake = async (attachment, pages) => {
    await page.evaluate(
      ([k, id, attachment, pages]) => {
        localStorage.setItem(
          k,
          JSON.stringify([{ id, attachment, position: { page: 2, pages, zoom: 1.75 } }])
        )
      },
      [key, pdf, attachment, pages]
    )
    await page.reload()
    await button(file(pdf).title).click()
    await button('Открыть PDF').click()
    await pdfPage.waitFor()
    await page.getByRole('dialog').getByText('1 / 2', { exact: true }).waitFor()
    await page.getByRole('dialog').getByText('100%', { exact: true }).waitFor()
    await close()
  }
  await fake(file(audio).attachment, 2)
  await fake(hash, 3)

  // A background first-page decode uses the same URL as the reader. Wait
  // until the cover is visible before intercepting the next open request.
  await page.locator('.material[data-itemid="' + pdf + '"] img[data-poster=pdf]').waitFor()
  const path = '**/api/media/' + hash
  await page.route(path, (route) => route.fulfill({ status: 404, json: { error: 'Нет файла' } }), {
    times: 1,
  })
  await resume.click()
  await page.getByRole('dialog').getByRole('alert').waitFor()
  await close()

  // Close a pending open, then finish the old response over another file.
  const delayed = Promise.withResolvers()
  await page.route(
    path,
    async (route) => {
      await delayed.promise
      await route.fulfill({ body: twoPages(), contentType: 'application/pdf' })
    },
    { times: 1 }
  )
  const request = page.waitForRequest(path)
  await resume.click()
  await request
  await close()
  await button(file(audio).title).click()
  await button('Воспроизвести').click()
  await media.waitFor()
  delayed.resolve()
  await media.evaluate((e) => {
    e.currentTime = 1.5
  })
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1.3)
  await close()
  assert.equal((await positions()).find((x) => x.id === pdf).position.page, 1)
  await clear()

  // A second tab holding an older position cannot repopulate cleared history.
  await button(file(pdf).title).click()
  await button('Открыть PDF').click()
  await button('Следующая страница').click()
  await pdfPage.waitFor()
  await close()
  const other = await context.newPage()
  await other.goto(db.base)
  await button('Продолжить', other.locator('.drawer')).click()
  await other.locator('.pdf-page[aria-busy=false]').waitFor()
  const { ids } = await db.rpc('add', { items: ['А', 'Б', 'В'].map((title) => ({ title, body: 'Текст' })) })
  for (const title of ['А', 'Б', 'В']) {
    await button(title).click()
    await page.locator('.card-dialog').waitFor()
    await page.keyboard.press('Escape')
  }
  await db.rpc('trash', { ids, trashed: true })
  await resume.getByText(file(pdf).title).waitFor()
  await clear()
  await button('Увеличить', other).click()
  await button('К карточке', other).click()
  await other.close()
  assert.deepEqual(await positions(), [])

  // Block history storage only. The web client's login and preferences stay available.
  await page.addInitScript(() => {
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const original = Storage.prototype[method]
      Storage.prototype[method] = function (name, ...args) {
        if (name.startsWith('polka.reading.') || name.startsWith('polka.resume.'))
          throw new DOMException('Denied', 'SecurityError')
        return original.call(this, name, ...args)
      }
    }
  })
  await page.reload()
  await button(file(pdf).title).click()
  await button('Открыть PDF').click()
  await button('Следующая страница').click()
  await page.getByText('Позиция сохранится только до перезагрузки окна.').waitFor()
  await close()
  await resume.click()
  await pdfPage.waitFor()
  await page.getByRole('dialog').getByText('2 / 2', { exact: true }).waitFor()
  await close()
  assert.deepEqual(errors, [])
  await context.close()
  console.log('READING HISTORY PASS · replaced, shorter, missing, overlapping, evicted, cleared and denied')
}
