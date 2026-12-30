import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseInput,
  filterItems,
  webURL,
  sensitive,
  missingCovers,
  tree,
  chain,
  descend,
  moveOrder,
  excerpt,
} from '../src/model.ts'
import { Collector } from '../src/collect.ts'
import { parseAddress, usable } from '../extension/bridge.js'
const flush = () => new Promise((resolve) => setImmediate(resolve))

test('recover only missing public link images, preserving user images, drafts and private URLs', () => {
  const card = { url: 'https://example.org/doc', kind: 'link', state: 'ready' }
  const mix = [
    {},
    { state: 'missing', manual: 1 },
    { state: 'pending' },
    { kind: 'file' },
    { kind: 'note' },
    { trashed: 1 },
    { manual: 3 },
    { cover: 'original' },
    { originalCover: 'untouched' },
    { url: 'https://example.org/doc?%74oken=secret' },
    { url: 'https://name:secret@example.net/' },
    { url: 'http://127.0.0.1/x' },
    { url: 'http://[::1]/' },
    { url: 'http://device.local/' },
    { url: 'file:///private.txt' },
    { url: 'not a URL' },
    { url: 'https://host.invalid/' },
  ]
  assert.deepEqual(missingCovers(mix.map((item, index) => ({ ...card, ...item, id: index + 1 }))), [1, 2])
})

test('typed notes preserve text and link batches are split', () => {
  assert.deepEqual(parseInput('https://example.net/a\nhttps://example.net/b?q=новый'), [
    { url: 'https://example.net/a' },
    { url: 'https://example.net/b?q=новый' },
  ])
  assert.equal(parseInput('• https://example.net\n2) https://example.net/b').length, 2)
  const note = 'https://example.net/lesson просмотреть позже\nhttps://example.net/b'
  assert.deepEqual(parseInput(' ' + note + ' '), [{ body: note }])
  const links = 'https://example.org/a https://example.org/b\nhttps://example.org/c'
  assert.equal(parseInput(links).length, 3)
  assert.deepEqual(parseInput('\r \t \n '), [])
  assert.equal(excerpt({ body: '[Курс](https://example.org) и практика\nВторая строка' }), 'Курс и практика')
  for (const v of [
    'ftp://invalid.org',
    'javascript:alert(1)',
    'https://name:password@host/',
    'file:///c:/',
    'https://x/два слова',
  ])
    assert.equal(webURL(v), false)
})
test('folder ancestry, Cyrillic matching and manual order', () => {
  const folders = [
    { id: 2, parent: 1, name: 'Всё про свет' },
    { id: 1, parent: 0, name: 'Уроки' },
    { id: 3, parent: 2, name: 'Lumen' },
  ]
  assert.deepEqual(
    chain(folders, 3).map((i) => i.id),
    [1, 2, 3]
  )
  assert.deepEqual(
    tree(folders).map((i) => i.depth),
    [0, 1, 2]
  )
  assert.deepEqual([...descend(folders, 2)], [2, 3])
  const available = [
    { folder: 3, body: 'Учёба', title: 'ПРИМЕР' },
    { folder: 0, body: 'Учёба', title: 'свет' },
  ]
  assert.equal(filterItems(available, 'уроки все УчЕба пример', folders).length, 1)
  assert.deepEqual(moveOrder([2, 4, 6], 4, 6), [2, 6, 4])
  assert.deepEqual(moveOrder([2, 4, 6], 6, 2), [6, 2, 4])
})
test('pairing only accepts the capture token over a permitted origin', () => {
  const token = 'a'.repeat(64)
  const url = 'http://127.0.0.1:37841'
  assert.deepEqual(parseAddress(url + '/#clip=' + token), { base: url, clip: token })
  for (const u of [
    url + '/#key=' + token,
    'http://example.org/#clip=' + token,
    'https://user@site.org/#clip=' + token,
    url + '/#clip=0',
  ])
    assert.throws(() => parseAddress(u))
  assert.equal(usable('chrome://extensions'), false)
  assert.ok(sensitive(url + '/#clip=' + token) && sensitive(url + '/#key=' + token))
})
test('capture ignores baseline, repeated links, secrets and changes after stop', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let sample = 'https://example.org/start',
    reads = 0,
    images = false
  const c = new Collector(
    async (include) => {
      images = include
      reads++
      return sample
    },
    () => {}
  )
  const next = async (s) => {
    sample = s
    t.mock.timers.tick(320)
    await flush()
  }
  await next('https://example.org/history')
  assert.equal(reads, 0)
  c.start('links')
  await flush()
  assert.equal(images, false)
  assert.equal(c.value.drafts.length, 0)
  await next('https://example.org/a\nhttps://example.org/b')
  await next('https://example.org/b')
  await next('plain text')
  await next('https://example.org/?token=test')
  await next('https://example.org/a')
  assert.equal(c.value.drafts.length, 2)
  c.stop()
  const stopped = reads
  await next('https://example.org/after')
  assert.equal(reads, stopped)
  c.start('links')
  await flush()
  await next('https://example.org/b')
  assert.equal(c.value.drafts.length, 2)
  c.clear()
  assert.deepEqual(c.value.drafts, [])
})
test('all-mode screenshots are optional and deduplicated by bytes', async (t) => {
  // Await each scheduled poll, including the asynchronous image fingerprint.
  let poll
  t.mock.method(globalThis, 'setTimeout', (callback) => {
    poll = callback
  })
  let sample = '',
    images = false
  const c = new Collector(
    async (include) => {
      images = include
      return sample
    },
    () => {}
  )
  const next = async (s) => {
    sample = s
    const read = poll
    poll = undefined
    await read()
  }
  c.start('all')
  await flush()
  assert.ok(images)
  await next('123456')
  await next('password=local-example')
  await next(new File(['sample'], 'one.png'))
  await next('Будущий уровень')
  await next(new File(['sample'], 'two.png'))
  assert.equal(c.value.drafts.length, 2)
  assert.equal(c.value.drafts[0].name, 'one.png')
  assert.equal(c.value.drafts[1].body, 'Будущий уровень')
  c.clear()
})
test('deadline and capacity stop the collector', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let sample = ''
  const c = new Collector(
    async () => sample,
    () => {}
  )
  c.start('links', 120)
  await flush()
  sample = 'https://example.org/test'
  t.mock.timers.tick(300)
  await flush()
  assert.equal(c.value.until, 0)
  assert.equal(c.value.drafts.length, 0)
  c.start('links', 500000)
  await flush()
  assert.ok(c.value.until <= Date.now() + 300000)
  sample = Array.from({ length: 140 }, (_, i) => 'https://example.org/' + i).join('\n')
  t.mock.timers.tick(300)
  await flush()
  assert.equal(c.value.drafts.length, 100)
  assert.equal(c.value.until, 0)
  c.start('links')
  assert.equal(c.value.until, 0)
})
test('a late read or failure cannot write after cancellation or stop a later session', async () => {
  let finish,
    done = false
  const c = new Collector(
    () =>
      new Promise((resolve, reject) => {
        finish = done ? resolve : reject
      }),
    () => {}
  )
  c.start('links')
  const reject = finish
  c.stop()
  done = true
  c.start('links')
  const resolve = finish
  reject(Error('stub'))
  await flush()
  assert.ok(c.value.until)
  c.clear()
  resolve('https://example.org/')
  await flush()
  assert.equal(c.value.drafts.length, 0)
})
test('search reuses unchanged cards, respects edits and follows parent folder renames', () => {
  const folders = [
    { id: 1, parent: 0, name: 'Уроки' },
    { id: 2, parent: 1, name: 'テスト' },
  ]
  const item = { id: 1, folder: 2, title: 'Café', body: 'Берём' }
  const query = (text, record = item) => filterItems([record], text, folders).length
  assert.equal(query('cafe\u0301 УРОКИ тест'), 0)
  assert.equal(query('cafe\u0301 УРОКИ テスト берем'), 1)
  folders[0].name = 'Guides'
  assert.equal(query('Уроки'), 0)
  assert.equal(query('Guides'), 1)
  assert.equal(query('Café', { ...item, title: 'Tea' }), 0)
  assert.equal(query('Tea', { ...item, title: 'Tea' }), 1)
  assert.equal(query('Guides', { ...item, folder: 0 }), 0)
})
