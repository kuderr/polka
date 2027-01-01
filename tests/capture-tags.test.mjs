import assert from 'node:assert/strict'
import test from 'node:test'
import { send, sendBatches, sendCurrent, tagNames } from '../extension/bridge.js'
import { Collector } from '../src/collect.ts'
import { checkLocales } from './clipper.mjs'
import { dir } from './fixture.mjs'
import path from 'node:path'

const cfg = { base: 'https://library.invalid', clip: 'a'.repeat(64) }
const items = [{ title: 'A #title', url: 'https://lesson.invalid/path#fragment' }]
const answer = (body, status = 200) => Response.json(body, { status })

test('clipboard review keeps choices only in its own session and drops them on reset', () => {
  const session = () =>
    new Collector(
      async () => '',
      () => {}
    )
  const c = session()
  c.value = { ...c.value, drafts: [{ body: 'a' }, { body: 'b' }, { body: 'c' }] }
  c.review = { generation: 'test', folder: 2, excluded: [0, 2], tags: { tag_names: ['World'] } }
  c.stop()
  assert.deepEqual(c.review.tags.tag_names, ['World'])
  assert.equal(session().review, undefined)
  c.remove(0)
  assert.deepEqual(c.review.excluded, [1])
  c.clear()
  assert.equal(c.review, undefined)
  assert.deepEqual(c.value.drafts, [])
})

test('extension tag names are explicit, bounded and translated into all UI languages', async () => {
  await checkLocales(path.join(dir, 'extension'))
  assert.deepEqual(tagNames('  '), [])
  assert.deepEqual(tagNames(' Мир, #Свет и тень，ＸＲ、C#, École, '), [
    'Мир',
    'Свет и тень',
    'ＸＲ',
    'C#',
    'École',
  ])
  assert.deepEqual(tagNames('#' + '🪐'.repeat(100)), ['🪐'.repeat(100)])
  for (const invalid of [' , , ', '#', ' # #wrong', 'One\u0000two', '🪐'.repeat(101), 'tag,'.repeat(129)])
    assert.throws(() => tagNames(invalid), /invalidTags/)
})

test('ordinary captures keep their original one-request contract, old servers reject tagged saves', async (t) => {
  globalThis.chrome = { permissions: { contains: async () => true } }
  t.after(() => {
    delete globalThis.chrome
  })
  const calls = []
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, cfg.base + '/api/capture')
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.headers.Authorization, 'Bearer ' + cfg.clip)
    const body = JSON.parse(init.body)
    calls.push(body)
    if (body.op === 'verify') return answer({ ok: true })
    // 1.4 accepts a capture with items, silently ignoring extra properties.
    if (!body.items?.length) return answer({ error: 'Нужно от 1 до 250 материалов' }, 400)
    return answer({ count: 1, repeated: 0 })
  })
  await send([], cfg)
  await send(items, cfg)
  await assert.rejects(send(items, cfg, ['World']), /tagsUnsupported/)
  assert.deepEqual(calls, [
    { op: 'verify' },
    { items },
    { op: 'addTagged', tagged_items: items, tag_names: ['World'] },
  ])
  fetch.mock.mockImplementation(async () => answer({ count: 0, repeated: 0 }))
  await assert.rejects(send(items, cfg, ['World']), /notConfirmed/)
  fetch.mock.mockImplementation(async () => answer({ error: 'Проверьте теги для сохранения' }, 400))
  await assert.rejects(send(items, cfg, ['World']), /invalidTags/)
})

test('tab saves split at 250 items and stop on a changed destination', async (t) => {
  let destination = cfg
  globalThis.chrome = {
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({ cfg: destination }) } },
  }
  t.after(() => {
    delete globalThis.chrome
  })
  const lengths = []
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const count = JSON.parse(init.body).items.length
    lengths.push(count)
    return answer({ count, repeated: 0 })
  })
  const pages = Array(501).fill(items[0])
  assert.deepEqual(await sendBatches(pages, cfg), { count: 501, repeated: 0 })
  assert.deepEqual(lengths, [250, 250, 1])
  lengths.length = 0
  await assert.rejects(
    sendBatches(pages, cfg, [], () => {
      destination = null
    }),
    /connectionChanged/
  )
  assert.deepEqual(lengths, [250])
})

test('tagged page action carries only a tab ID and rejects an old connection without sending data', async (t) => {
  const actions = {}
  const menus = []
  const urls = []
  const listen = (id) => ({
    addListener: (handler) => {
      actions[id] = handler
    },
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () => answer({ count: 1, repeated: 0 }))
  const chrome = {
    runtime: {
      onInstalled: listen('install'),
      onStartup: listen('startup'),
      onMessage: listen('message'),
      getURL: (path) => 'chrome-extension://polka/' + path,
    },
    contextMenus: { onClicked: listen('menu'), removeAll() {}, create: (info) => menus.push(info.id) },
    storage: { local: { get: async () => ({ cfg }) } },
    action: { onClicked: listen('click') },
    commands: { onCommand: listen('command') },
    tabs: { create: ({ url }) => urls.push(url) },
  }
  globalThis.chrome = chrome
  t.after(() => {
    delete globalThis.chrome
  })
  await import('../extension/background.js')
  await actions.startup()
  assert(menus.includes('tagged'))
  await actions.menu({ menuItemId: 'tagged' }, { ...items[0], id: 8 })
  await actions.command('tagged', { ...items[0], id: 9 })
  assert.deepEqual(urls, [
    'chrome-extension://polka/options.html?save=8',
    'chrome-extension://polka/options.html?save=9',
  ])
  await assert.rejects(sendCurrent(items, { ...cfg, clip: 'b'.repeat(64) }, ['One']), /connectionChanged/)
  assert.equal(fetch.mock.callCount(), 0)
})
