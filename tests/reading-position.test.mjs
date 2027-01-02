import test from 'node:test'
import assert from 'node:assert/strict'
import {
  beginReading,
  bookmarks,
  clearBookmarks,
  positionFor,
  pruneBookmarks,
  readingKey,
} from '../src/readingPosition.ts'

const key = readingKey({ identity: '1'.repeat(32) })
const other = readingKey({ identity: '1'.repeat(32), generation: '2'.repeat(32) })
const file = (id) => ({
  id,
  kind: 'file',
  attachment: String(id).padStart(64, '0'),
  filename: 'private.pdf',
  url: 'https://example.org',
  title: 'Private',
  body: 'Personal notes',
  state: 'ready',
})
const page = { page: 2, pages: 4, zoom: 1.25 }
const playback = { seconds: 3.5, duration: 7 }
const data = new Map()
let writes = 0

Object.defineProperty(globalThis, 'window', { value: new EventTarget() })
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => data.get(key),
    setItem(key, value) {
      writes++
      data.set(key, value)
    },
    removeItem: (key) => data.delete(key),
  },
})

test('Reading positions only store bounded file references and numeric locations', () => {
  for (let id = 1; id <= 40; id++) beginReading(key, file(id)).save(page)
  assert.equal(bookmarks(key).length, 32)
  assert.equal(positionFor(bookmarks(key), file(8)), undefined)
  assert.deepEqual(positionFor(bookmarks(key), file(9)), page)
  assert.doesNotMatch(data.get(key), /private|personal|\.pdf|https?:|token|key/i)
  assert.deepEqual(bookmarks(other), [])
  assert.equal(readingKey({ identity: 'https://example.org' }), '')
  const before = writes
  beginReading(key, file(40)).save(page)
  assert.equal(writes, before, 'Closing a file at its saved position is a no-op')
  pruneBookmarks(key, [file(40), { ...file(38), trashed: 1 }, { ...file(39), state: 'missing' }])
  assert.deepEqual(
    bookmarks(key).map((entry) => entry.id),
    [40]
  )
  const replacement = { ...file(40), attachment: file(41).attachment }
  assert.equal(beginReading(key, replacement).initial, undefined)
  pruneBookmarks(key, [replacement])
  assert.equal(data.has(key), false)
})

test('Invalid PDF, elapsed time and malformed or oversized history are ignored', () => {
  for (const position of [
    { ...page, page: 5 },
    { ...page, page: 1.5 },
    { ...page, zoom: 10 },
    { ...page, offset: -1 },
    { ...page, offset: 1 },
    { ...page, offset: 'private' },
    { ...playback, seconds: -1 },
    { ...playback, seconds: 7 },
    { ...playback, seconds: '3' },
    null,
    'invalid',
  ]) {
    data.set(key, JSON.stringify([{ ...file(1), position }]))
    assert.deepEqual(bookmarks(key), [])
  }
  for (const raw of ['[', '{}', 'x'.repeat(20000), '[{"id":1,"attachment":"/Users/private"}]']) {
    data.set(key, raw)
    assert.deepEqual(bookmarks(key), [])
  }
  data.set(key, JSON.stringify([{ ...file(1), position: { ...page, extra: 'private' } }]))
  beginReading(key, file(2)).save(playback)
  assert.doesNotMatch(data.get(key), /private|personal/i)
  clearBookmarks(key)
})

test('Reader offsets are optional and preserved without storing document content', () => {
  for (const offset of [0.412, -0.02, 0]) {
    beginReading(key, file(1)).save({ ...page, offset })
    assert.deepEqual(beginReading(key, file(1)).initial, offset ? { ...page, offset } : page)
  }
  clearBookmarks(key)
})

test('A late close cannot overwrite a newer seek or undo clearing history', () => {
  beginReading(key, file(1)).save(playback)
  const older = beginReading(key, file(1))
  const newer = beginReading(key, file(1))
  newer.save({ ...playback, seconds: 4 })
  older.save({ ...playback, seconds: 2 })
  assert.equal(positionFor(bookmarks(key), file(1)).seconds, 4)
  beginReading(other, file(1)).save(page)
  clearBookmarks(key)
  newer.save({ ...playback, seconds: 5 })
  assert.deepEqual(bookmarks(key), [])
  assert.deepEqual(positionFor(bookmarks(other), file(1)), page)
  clearBookmarks(other)
})

test('Clearing history cancels a first save even in another window', async () => {
  const tab = await import('../src/readingPosition.ts?second-window')
  const waiting = tab.beginReading(key, file(33))
  const separate = tab.beginReading(other, file(33))
  assert.equal(waiting.initial, undefined)
  assert.equal(clearBookmarks(key), true)
  waiting.save(page)
  assert.deepEqual(bookmarks(key), [])
  separate.save(page)
  assert.deepEqual(positionFor(bookmarks(other), file(33)), page)
  tab.beginReading(key, file(33)).save(playback)
  waiting.save({ ...page, page: 3 })
  assert.deepEqual(positionFor(bookmarks(key), file(33)), playback)
  clearBookmarks(key)
  clearBookmarks(other)
})

test('Denied storage uses a clearable, window-local copy', () => {
  const prior = globalThis.localStorage
  const get = prior.getItem,
    set = prior.setItem,
    remove = prior.removeItem
  const denied = () => {
    throw new DOMException('Denied', 'SecurityError')
  }
  prior.getItem = prior.setItem = prior.removeItem = denied
  try {
    const waiting = beginReading(key, file(5))
    const session = beginReading(key, file(1))
    session.save(page)
    assert.equal(session.temporary(), true)
    assert.deepEqual(beginReading(key, file(1)).initial, page)
    clearBookmarks(key)
    waiting.save(page)
    assert.deepEqual(bookmarks(key), [])
  } finally {
    prior.getItem = get
    prior.setItem = set
    prior.removeItem = remove
  }
})
