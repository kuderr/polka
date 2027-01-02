import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { filePoster, PosterQueue } from '../src/posters.ts'

const row = { attachment: 'a'.repeat(64), kind: 'file', filename: 'Chapter.PDF', size: 1024, state: 'ready' }
const file = (hash) => ({ hash, type: 'application/pdf', size: row.size })
const one = file('one')
const image = new Blob(['jpeg'])
const request = () => new AbortController()

test('only bounded, attached, uncovered files are candidates', () => {
  assert.deepEqual(filePoster(row), file(row.attachment))
  assert.equal(filePoster({ ...row, filename: 'take.m4v' }).type, 'video/mp4')
  assert.equal(filePoster({ ...row, filename: 'take.WebM' }).type, 'video/webm')
  for (const change of [
    { kind: 'link' },
    { cover: 'user-cover' },
    { attachment: '' },
    { size: 0 },
    { state: 'missing' },
    { size: 128 * 1024 * 1024 + 1 },
    { filename: 'book.pdf.zip' },
    { filename: 'video.m3u8' },
    { filename: 'video.constructor' },
    { filename: 'script.html' },
  ])
    assert.equal(filePoster({ ...row, ...change }), undefined)
})

test('every audio player type has a cover action, even above the waveform size limit', () => {
  for (const [ext, mime] of [
    ['mp3', 'audio/mpeg'],
    ['wav', 'audio/wav'],
    ['m4a', 'audio/mp4'],
    ['ogg', 'audio/ogg'],
    ['flac', 'audio/flac'],
    ['aac', 'audio/aac'],
  ]) {
    const item = { ...row, filename: 'Lecture.' + ext.toUpperCase(), size: 48 * 1024 * 1024 }
    assert.equal(filePoster(item), undefined)
    assert.equal(filePoster(item, 'card').type, mime)
    assert.equal(filePoster({ ...item, size: 4 * 1024 * 1024 }).type, mime)
    assert.equal(filePoster({ ...item, cover: 'user-cover' }, 'card'), undefined)
  }
})

test('document thumbnails follow the reader limits and stay bound to the current card', () => {
  const match = (filename, size = 1, props = {}) => filePoster({ ...row, id: 8, filename, size, ...props })
  const mib = 1024 * 1024
  for (const ext of ['pptx', 'docx', 'xlsx']) {
    assert.deepEqual(match('Test.' + ext.toUpperCase(), 64 * mib), {
      hash: row.attachment,
      id: 8,
      type: ext,
      size: 64 * mib,
    })
    assert.equal(match('Test.' + ext, 64 * mib + 1), undefined)
  }
  for (const [ext, kind] of [
    ['md', 'markdown'],
    ['csv', 'csv'],
    ['ndjson', 'jsonl'],
    ['vtt', 'text'],
  ]) {
    assert.equal(match('Test.' + ext, 4 * mib).type, kind)
    assert.equal(match('Test.' + ext, 4 * mib + 1), undefined)
  }
  for (const props of [{ id: 0 }, { trashed: 1 }, { cover: 'chosen' }, { state: 'missing' }])
    assert.equal(match('Test.pptx', 30, props), undefined)
})

test('the same Office bytes on another card cannot reuse the first card’s authorization', async () => {
  const ids = []
  const queue = new PosterQueue(async ({ id }) => {
    ids.push(id)
    return image
  })
  const doc = { ...one, type: 'docx', id: 73 }
  await queue.request(doc, request().signal)
  assert.equal(queue.cached({ ...doc, id: 84 }), undefined)
  await queue.request({ ...doc, id: 84 }, request().signal)
  assert.deepEqual(ids, [73, 84])
})

test('poster work deduplicates by attachment, stops on last owner and prioritizes a visible card', async () => {
  const calls = []
  const queue = new PosterQueue(
    ({ hash }, signal) =>
      new Promise((resolve) => {
        calls.push({ hash, signal, resolve })
        signal.addEventListener('abort', () => resolve(null), { once: true })
      })
  )
  const first = request(),
    second = request(),
    skipped = request(),
    other = request()
  const a = queue.request(one, first.signal)
  const b = queue.request(one, second.signal)
  const c = queue.request(file('two'), other.signal)
  const d = queue.request(file('invisible'), skipped.signal)
  const e = queue.request(file('three'), other.signal)
  const f = queue.request(file('card'), other.signal, true)
  assert.deepEqual(
    calls.map((c) => c.hash),
    ['one', 'two']
  )
  first.abort()
  assert.equal(calls[0].signal.aborted, false)
  skipped.abort()
  second.abort()
  assert.equal(calls[0].signal.aborted, true)
  await setImmediate()
  assert.deepEqual(
    calls.map((c) => c.hash),
    ['one', 'two', 'card']
  )
  calls[1].resolve(image)
  calls[2].resolve(image)
  await setImmediate()
  assert.equal(calls[3].hash, 'three')
  calls[3].resolve(image)
  assert.deepEqual(await Promise.all([a, b, c, d, e, f]), [null, null, image, null, image, image])
  assert.equal(queue.cached(one), undefined)
  assert.equal(await queue.request(file('two'), other.signal), image)
  assert.equal(calls.length, 4)
})

test('opening a reader releases active work and resumes remaining subscribers after the last close', async () => {
  const calls = []
  const queue = new PosterQueue((file, signal) => new Promise((resolve) => calls.push({ signal, resolve })))
  const signal = request().signal
  const pending = queue.request(one, signal)
  const close = queue.pause(),
    secondClose = queue.pause()
  const later = queue.request(file('next'), signal)
  assert.equal(calls[0].signal.aborted, true)
  close()
  calls[0].resolve(new Blob(['stale']))
  await setImmediate()
  assert.equal(queue.cached(one), undefined)
  assert.equal(calls.length, 1)
  secondClose()
  assert.equal(calls.length, 3)
  calls[1].resolve(image)
  calls[2].resolve(image)
  assert.equal(await pending, image)
  assert.equal(await later, image)
})

test('the cache bounds both entry count and retained bytes and throttles failures', async () => {
  const signal = request().signal
  let attempts = 0
  const queue = new PosterQueue(async ({ hash }) => {
    if (hash === 'bad') {
      attempts++
      throw Error('damaged')
    }
    return image
  })
  for (let i = 0; i < 65; i++) await queue.request(file(String(i)), signal)
  assert.equal(queue.cached(file('0')), undefined)
  assert.equal(queue.cached(file('1')), image)
  await queue.request(file('1'), signal)
  for (let i = 0; i < 2; i++) assert.equal(await queue.request(file('bad'), signal), null)
  assert.equal(attempts, 1)
  assert.equal(queue.cached(file('1')), image)
  assert.equal(queue.cached(file('2')), undefined)
  const other = new PosterQueue(async () => new Blob([new Uint8Array(5 * 1024 * 1024)]))
  assert.equal(other.cached(file('1')), undefined)
  await other.request(file('large'), signal)
  await other.request(file('larger'), signal)
  assert.equal(other.cached(file('large')), undefined)
})

test('large posters run one at a time and never overlap an existing small transfer', async () => {
  const calls = []
  const queue = new PosterQueue((row) => new Promise((resolve) => calls.push({ hash: row.hash, resolve })))
  const { signal } = request()
  const queued = [
    queue.request(file('small'), signal),
    queue.request({ ...file('large'), size: 48 * 1024 * 1024 }, signal),
    queue.request({ ...file('movie'), size: 128 * 1024 * 1024 }, signal),
    queue.request(file('end'), signal),
  ]
  for (const [index, name] of ['small', 'large', 'movie', 'end'].entries()) {
    assert.equal(calls.length, index + 1)
    assert.equal(calls[index].hash, name)
    calls[index].resolve(image)
    await setImmediate()
  }
  assert.deepEqual(await Promise.all(queued), Array(4).fill(image))
})
