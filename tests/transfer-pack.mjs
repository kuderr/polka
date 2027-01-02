// Two populated, disposable libraries and an empty backup receiver. No host
// clipboard, browser profile, external URL fetches or desktop dialogs.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { dir, fresh, start } from './fixture.mjs'

const from = await start(await fresh())
let to, restored
const auth = (app) => ({ Authorization: 'Bearer ' + app.key })
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function post(app, route, data, key = app.key) {
  const binary = Buffer.isBuffer(data)
  // Omit Content-Length and split ZIP headers and attachment data over
  // separate chunks, as a streaming client can do.
  async function* chunks() {
    yield data.subarray(0, 7)
    for (let i = 7; i < data.length; i += 32749) yield data.subarray(i, i + 32749)
  }
  return fetch(app.base + '/api/share/' + route, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': binary ? 'application/zip' : 'application/json',
    },
    body: binary ? chunks() : JSON.stringify(data),
    duplex: 'half',
  })
}

async function share(app, route, data) {
  const result = await post(app, route, data)
  if (!result.ok) throw Error(route.split('?')[0] + ' ' + result.status + ' ' + (await result.text()))
  assert.equal(result.headers.get('cache-control'), 'no-store')
  if (route !== 'export') return result.json()
  assert.equal(result.headers.get('content-type'), 'application/zip')
  const parts = []
  for await (const chunk of result.body) parts.push(chunk)
  const bytes = Buffer.concat(parts)
  assert.equal(Number(result.headers.get('content-length')), bytes.length)
  return bytes
}

async function rejected(app, route, data, code) {
  const result = await post(app, route, data)
  assert.equal(result.status, 400, route.split('?')[0])
  const message = await result.json()
  assert.ok(message.error)
  if (code) assert.equal(message.code, code)
}

async function upload(app, name, data, id = 0) {
  const resp = await fetch(app.base + '/api/file?name=' + encodeURIComponent(name) + '&cover=' + id, {
    method: 'POST',
    headers: auth(app),
    body: data,
  })
  assert.equal(resp.status, 200)
  return resp.json()
}

// Inspect the writer's ordinary local ZIP records independently of the app.
function unpack(bytes) {
  const entries = new Map()
  let at = 0
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8)
    const size = bytes.readUInt32LE(at + 18)
    const nameEnd = at + 30 + bytes.readUInt16LE(at + 26)
    const name = bytes.toString('utf8', at + 30, nameEnd)
    const start = nameEnd + bytes.readUInt16LE(at + 28)
    const raw = bytes.subarray(start, start + size)
    const entry = method === 8 ? inflateRawSync(raw) : raw
    assert.ok(method === 8 || method === 0)
    assert.equal(entry.length, bytes.readUInt32LE(at + 22))
    assert.equal(crc32(entry), bytes.readUInt32LE(at + 14))
    assert.ok(!entries.has(name))
    entries.set(name, entry)
    at = start + size
  }
  assert.equal(bytes.readUInt32LE(at), 0x02014b50)
  assert.equal(entries.size, bytes.readUInt16LE(bytes.length - 12))
  return entries
}

async function bundle(selection) {
  const preview = await share(from, 'preview', selection)
  const request = { ...selection, digest: preview.digest }
  const bytes = await share(from, 'export', request)
  const files = unpack(bytes)
  assert.equal(preview.bytes, bytes.length)
  assert.equal(
    preview.unpackedBytes,
    [...files.values()].reduce((sum, item) => sum + item.length, 0)
  )
  return { preview, request, bytes, files }
}

async function snapshot(app) {
  const { rev, ...state } = await app.rpc('state')
  return state
}

try {
  to = await start(await fresh())
  await from.rpc('previews', { done: false })
  await to.rpc('previews', { done: false })
  const state = await from.rpc('state')
  const generation = state.generation ?? state.identity
  const destination = await to.rpc('state')
  const localGeneration = destination.generation ?? destination.identity
  const name = 'Учебная подборка'
  const sourceUrl = 'https://example.org/study?unit=9'
  const note = '- [x] шаг\n\n' + 'Важный текст 📝 '.repeat(3500) + '\n\nконец'
  const annotation = 'Личная аннотация'
  const privateText = 'Скрытый блок другого проекта'
  const trashed = 'Текст из корзины'
  const sourceFolder = await from.rpc('folder', { name: 'Папка отправителя' })
  const { ids } = await from.rpc('add', {
    folder: sourceFolder.id,
    items: [
      { title: 'Оригинал', url: sourceUrl + '&utm_source=blog', body: annotation },
      { title: 'Заметка', body: note },
      { title: 'Третий блок', body: privateText },
      { title: 'Корзина', body: trashed },
      { title: 'Второй сайт', url: 'https://example.org/watch?t=3' },
    ],
  })
  const [link, text, hidden, removed, website] = ids
  const body = Buffer.alloc(2 * 1024 * 1024 + 39, 90)
  body.write('large streamed document')
  await upload(from, 'конспект.pdf', body)
  const photo = await readFile(join(dir, 'public/examples/forest.jpg'))
  await upload(from, 'my cover.jpg', photo, link)
  const sender = await from.rpc('state')
  const file = sender.items.find((item) => item.attachment === sha256(body))
  const original = sender.items.find((item) => item.id === link)
  assert.ok(file && original.cover && original.originalCover !== original.cover)
  const selection = { generation, name, ids: [text, link, file.id, website] }

  // Never authorize an extension key or a session key from an MCP client.
  const ticket = JSON.parse(await readFile(join(from.root, 'polka-mcp.session'), 'utf8'))
  for (const key of [from.clip, ticket.read, ticket.token]) {
    assert.equal(key.length, 64)
    for (const route of ['preview', 'export', 'inspect', 'import', 'undo']) {
      const response = await post(from, route, selection, key)
      assert.equal(response.status, 401, route)
    }
  }
  await rejected(from, 'preview', { ...selection, generation: 'replaced' }, 'changed')
  await rejected(from, 'preview', { ...selection, ids: [link, link] }, 'selection')
  await rejected(from, 'export', selection, 'changed')
  const protectedNotes = await from.rpc('add', {
    items: [from.key, from.clip, ticket.read, ticket.token].map((secret) => ({
      title: 'Private fixture',
      body: 'Never share ' + secret,
    })),
  })
  for (const id of protectedNotes.ids) {
    await rejected(from, 'preview', { generation, ids: [id] }, 'private')
  }
  const split = Buffer.concat([Buffer.alloc(65529), Buffer.from(from.clip)])
  await upload(from, 'private.txt', split)
  const splitId = (await from.rpc('state')).items.find((item) => item.attachment === sha256(split)).id
  await rejected(from, 'preview', { generation, ids: [splitId] }, 'private')
  const closed = await from.rpc('add', { items: [{ url: 'https://example.org/study?token=fake' }] })
  await rejected(from, 'preview', { generation, ids: closed.ids }, 'private')

  const first = await bundle(selection)
  assert.deepEqual(first.bytes, await share(from, 'export', first.request))
  assert.deepEqual(
    first.preview.cards.map((c) => c.id),
    selection.ids
  )
  assert.equal(first.preview.cards[0].body, note)
  assert.equal(first.preview.cards[1].body, '')
  assert.ok(!first.files.has('files/' + original.originalCover))
  assert.equal(first.files.size, 7)
  const manifest = JSON.parse(first.files.get('manifest.json'))
  assert.deepEqual(manifest, {
    format: 'polka',
    version: 1,
    name,
    includeNotes: false,
    includeProgress: false,
    cards: selection.ids,
    boards: [],
  })
  for (const [path, content] of first.files) {
    if (path.startsWith('files/')) {
      assert.equal(path, 'files/' + sha256(content))
    } else {
      assert.match(path, /^(manifest|cards\/\d+)\.json$/)
      assert.ok(content.toString().startsWith('{\n  "'))
      assert.ok(content.toString().endsWith('\n'))
    }
    for (const secret of [
      annotation,
      privateText,
      trashed,
      'Папка отправителя',
      from.key,
      from.clip,
      ticket.read,
      original.originalCover,
      from.root,
      generation,
    ].filter(Boolean)) {
      assert.ok(!content.includes(secret))
    }
  }
  assert.deepEqual(first.files.get('files/' + sha256(body)), body)
  const md = await bundle({ ...selection, format: 'markdown', includeNotes: true })
  assert.equal(md.files.size, 2)
  assert.equal(md.files.get('Polka.md').toString('utf8'), md.preview.markdown)
  assert.ok(md.preview.markdown.includes(annotation) && md.preview.markdown.includes(note))
  const pdfPath = 'files/' + sha256(body) + '.pdf'
  assert.ok(md.preview.markdown.includes('[' + file.filename + '](' + pdfPath + ')'))
  assert.deepEqual(md.files.get(pdfPath), body)
  await rejected(to, 'inspect', md.bytes, 'invalid')

  // Make both numeric board IDs and existing URLs collide with source IDs.
  await to.rpc('folder', { name })
  const {
    ids: [local],
  } = await to.rpc('add', {
    items: [{ url: sourceUrl, title: 'Получатель', body: 'Сохранить без правок' }],
  })
  const existing = (await to.rpc('state')).items.find((item) => item.id === local)
  await to.rpc('saveBoard', { name: 'На устройстве', scene: { nodes: [], edges: [] } })
  await to.rpc('previews', { done: true })
  const baseline = await snapshot(to)
  const before = await to.rpc('state')
  const seen = await share(to, 'inspect', first.bytes)
  assert.equal(seen.matches.length, 1)
  assert.equal(seen.matches[0].id, link)
  assert.equal(seen.matches[0].existing, local)
  assert.equal(seen.matches[0].copyBody, original.url)
  assert.notEqual(seen.name, name)
  assert.deepEqual(seen.cards, first.preview.cards)
  assert.deepEqual(await to.rpc('state'), before)
  const importRoute = 'import?digest=' + seen.digest
  await rejected(to, importRoute + '&reuse=' + text, first.bytes, 'match')
  await rejected(to, 'import?digest=' + '0'.repeat(64), first.bytes, 'changed')

  const bad = Buffer.from(first.bytes)
  const pos = bad.indexOf('large streamed document')
  assert.ok(pos > 0)
  bad[pos] ^= 1
  await rejected(to, 'inspect', bad, 'invalid')
  await rejected(to, importRoute, bad)
  await rejected(to, 'inspect', first.bytes.subarray(0, first.bytes.length - 5), 'invalid')
  assert.deepEqual(await to.rpc('state'), before)
  assert.deepEqual(await readdir(join(to.root, 'files')), [])
  const receipt = await share(to, importRoute, first.bytes)
  assert.deepEqual(receipt.boards, [])
  assert.equal(receipt.name, seen.name)
  const after = await to.rpc('state')
  assert.equal(after.rev, before.rev + 1)
  assert.deepEqual(
    after.items.find((item) => item.id === local),
    existing
  )
  const added = receipt.ids.map((id) => after.items.find((item) => item.id === id))
  assert.ok(added.every((item) => item.folder === receipt.folder && item.state === 'ready'))
  assert.equal(added[0].body, note)
  assert.equal(added[1].kind, 'note')
  assert.equal(added[1].body, original.url)
  assert.equal(added[1].cover, original.cover)
  assert.equal(added[2].attachment, sha256(body))
  assert.equal(added[3].kind, 'link')
  assert.deepEqual(after.orders.find((order) => order.scope === receipt.folder).ids, receipt.ids)
  assert.deepEqual(await readFile(join(to.root, 'files', added[2].attachment)), body)
  await rejected(to, importRoute, first.bytes, 'changed')
  const repeated = await share(to, 'inspect', first.bytes)
  assert.equal(repeated.matches.length, 3)
  assert.notEqual(repeated.name, receipt.name)
  await rejected(to, 'undo', { undo: 'forged' }, 'undo')
  await share(to, 'undo', { undo: receipt.undo })
  await rejected(to, 'undo', { undo: receipt.undo }, 'undo')
  assert.deepEqual(await snapshot(to), baseline)

  // A stale export/receiver preview must never silently select different text.
  await from.rpc('edit', { id: text, title: 'Заметка', body: note + '\nизменено' })
  await rejected(from, 'export', first.request, 'changed')
  const plan = await share(to, 'inspect', first.bytes)
  await to.rpc('edit', { id: local, title: existing.title, body: 'Другая запись' })
  await rejected(to, 'import?digest=' + plan.digest + '&reuse=' + link, first.bytes, 'changed')
  await to.rpc('edit', { id: local, title: existing.title, body: existing.body })
  const own = (await to.rpc('state')).items.find((item) => item.id === local)

  const save = (data) => from.rpc('saveBoard', { ...data, board_format: 4, generation })
  const block = (id, x, attr) => ({ id, x, y: -3.25, w: 230, h: 140, kind: 'note', ...attr })
  const card = (id, x, item) => block(id, x, { kind: 'card', item, done: true })
  const target = await save({
    name: 'Нужный раздел',
    scene: { nodes: [block('anchor', 200, { text: 'Текст якоря' })], edges: [] },
  })
  const edge = (id, from, to, text) => ({ id, from, to, text, dashed: true, end: 'l', start: 'r' })
  const main = await save({
    name: 'Карта',
    scene: {
      nodes: [
        card('origin', -145.875, link),
        card('omit', 2, hidden),
        card('trash', 3, removed),
        block('next', 250, { text: 'Переход', link: { board: target.id, node: 'anchor' } }),
        block('tiny', 900, {
          kind: 'ink',
          points: [
            [1.25, -5],
            [7, 42],
          ],
          tone: 'ink',
          weight: 3,
        }),
      ],
      edges: [
        edge('wire', 'origin', 'next', 'Подпись видимой связи'),
        edge('hidden-wire', 'origin', 'omit', 'Невидимая подпись'),
        edge('trash-wire', 'trash', 'next', 'Корзина скрыта'),
      ],
    },
  })
  await from.rpc('trash', { ids: [removed], trashed: true })
  const chosen = { ...main, nodes: ['origin', 'next', 'tiny'] }
  const whole = await bundle({ generation, boards: [main] })
  assert.equal(whole.preview.boards[0].scene.nodes.length, 4)
  assert.equal(whole.preview.boards[0].scene.edges.length, 2)
  assert.deepEqual(
    whole.preview.cards.map((c) => c.id),
    [link, hidden]
  )
  const part = await bundle({ generation, boards: [chosen] })
  assert.deepEqual(
    part.preview.cards.map((c) => c.id),
    [link]
  )
  assert.deepEqual(part.preview.external, [
    { board: main.id, node: 'next', target: target.id, name: 'Нужный раздел', version: target.version },
  ])
  const visible = part.preview.boards[0].scene
  assert.deepEqual(
    visible.nodes.map((n) => n.id),
    chosen.nodes
  )
  assert.ok(visible.nodes.every((n) => !('link' in n) && !('done' in n)))
  assert.equal(visible.edges.length, 1)
  assert.equal(visible.edges[0].text, 'Подпись видимой связи')
  for (const [path, content] of part.files) {
    if (path.startsWith('files/')) continue
    for (const secret of [
      privateText,
      trashed,
      annotation,
      'Текст якоря',
      'Невидимая подпись',
      'Нужный раздел',
    ]) {
      assert.ok(!content.includes(secret))
    }
  }
  await rejected(from, 'preview', { generation, boards: [{ ...chosen, nodes: null }] }, 'selection')
  await rejected(from, 'preview', { generation, boards: [{ ...chosen, edges: null }] }, 'selection')
  const noWires = await share(from, 'preview', { generation, boards: [{ ...chosen, edges: [] }] })
  assert.equal(noWires.boards[0].scene.edges.length, 0)
  await rejected(from, 'preview', { generation, boards: [{ ...chosen, version: 1 }] }, 'changed')
  const linked = await bundle({
    name,
    generation,
    boards: [chosen, target],
    includeNotes: true,
    includeProgress: true,
  })
  assert.deepEqual(linked.preview.external, [])
  assert.equal(linked.preview.cards[0].body, annotation)
  assert.equal(linked.preview.boards[0].scene.nodes[0].done, true)
  const proposed = await share(to, 'inspect', linked.bytes)
  assert.deepEqual(proposed.boards, linked.preview.boards)
  assert.equal(proposed.matches[0].copyBody, original.url + '\n\n' + annotation)
  const received = await share(to, 'import?digest=' + proposed.digest + '&reuse=' + link, linked.bytes)
  assert.deepEqual(received.ids, [])
  assert.equal(received.boards.length, 2)
  const board = (id) => to.rpc('board', { id, generation: localGeneration })
  const [a, b] = await Promise.all(received.boards.map(board))
  const [source, next, stroke] = a.scene.nodes
  assert.equal(a.scope, received.folder)
  assert.equal(source.item, local)
  assert.equal(source.x, -145.875)
  assert.equal(source.done, true)
  assert.notEqual(source.id, 'origin')
  assert.deepEqual(next.link, { board: b.id, node: b.scene.nodes[0].id })
  assert.notEqual(next.link.node, 'anchor')
  assert.deepEqual(stroke.points, [
    [1.25, -5],
    [7, 42],
  ])
  assert.equal(a.scene.edges[0].from, source.id)
  assert.equal(a.scene.edges[0].to, next.id)
  assert.notEqual(a.scene.edges[0].id, 'wire')
  assert.equal(a.scene.edges[0].dashed, true)
  assert.deepEqual(
    (await to.rpc('state')).items.find((item) => item.id === local),
    own
  )
  await share(to, 'undo', { undo: received.undo })
  assert.equal((await to.rpc('state')).boards.length, 1)

  const again = await share(to, 'inspect', linked.bytes)
  const independent = await share(to, 'import?digest=' + again.digest, linked.bytes)
  assert.equal(independent.ids.length, 1)
  assert.equal((await board(independent.boards[0])).scene.nodes[0].item, independent.ids[0])
  const another = await share(to, 'inspect', linked.bytes)
  const copy = await share(to, 'import?digest=' + another.digest, linked.bytes)
  assert.notEqual(copy.folder, independent.folder)
  assert.notEqual(copy.ids[0], independent.ids[0])
  const changed = await to.rpc('state')
  const noteCopy = changed.items.find((item) => item.id === copy.ids[0])
  assert.equal(noteCopy.body, original.url + '\n\n' + annotation)
  await to.rpc('edit', { id: noteCopy.id, title: noteCopy.title, body: 'Новые пометки' })
  await rejected(to, 'undo', { undo: copy.undo }, 'undo')
  const retained = await to.rpc('state')
  assert.equal(retained.items.find((item) => item.id === noteCopy.id).body, 'Новые пометки')
  assert.deepEqual(
    retained.items.find((item) => item.id === local),
    own
  )

  // Normal full backups of a library that received duplicate links and
  // cross-board jumps must still restore in an empty library.
  restored = await start(await fresh())
  const backup = await fetch(to.base + '/api/backup', { headers: auth(to) })
  assert.ok(backup.ok)
  const response = await fetch(restored.base + '/api/restore', {
    method: 'POST',
    headers: auth(restored),
    body: await backup.arrayBuffer(),
  })
  assert.ok(response.ok)
  const freshState = await restored.rpc('state')
  assert.deepEqual(freshState.items, retained.items)
  assert.deepEqual(freshState.boards, retained.boards)
  const old = await board(copy.boards[0])
  const current = await restored.rpc('board', { id: old.id })
  assert.deepEqual(current.scene, old.scene)
  console.log(
    'Portable selections, ZIP streams, privacy, matches, boards, undo and backup round trip passed.'
  )
} finally {
  await from.stop()
  await to?.stop()
  await restored?.stop()
}
