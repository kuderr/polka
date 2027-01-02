import { dir, exe, freePort, fresh, start } from './fixture.mjs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
const home = await fresh()
// Inspecting a package must not open a library or start a listener.
const version = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')).version
const output = execFileSync(exe('polka-server'), ['--version'], {
  env: {
    ...process.env,
    POLKA_DATA: home,
    POLKA_BIND: '127.0.0.1:' + (await freePort()),
    POLKA_BACKUP_DIR: '',
  },
  encoding: 'utf8',
  timeout: 5000,
  windowsHide: true,
})
assert.equal(output.trim(), 'polka-server ' + version)
assert.deepEqual(await fs.readdir(home), [])
let app = await start(home),
  copy
const send = (name, path, body, more = {}) =>
  fetch(app.base + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + (app[name] || 'missing'),
      'Content-Type': 'application/json',
      ...more,
    },
    body: body && JSON.stringify(body),
  })
try {
  const addon = await fetch(app.base + '/Polka-Extension.zip')
  assert.equal(addon.headers.get('content-type'), 'application/zip')
  const data = Buffer.from(await addon.arrayBuffer())
  assert.equal(data.readUInt32LE(0), 0x04034b50)
  assert.ok(data.includes(Buffer.from('manifest.json')))
  assert.ok(data.includes(Buffer.from('LICENSE')))
  assert.equal(
    await (await fetch(app.base + '/LICENSE.txt')).text(),
    await fs.readFile(path.join(dir, 'LICENSE'), 'utf8')
  )
  assert.ok(!data.includes(app.clip) && !data.includes(app.key))
  const token = (await app.rpc('openWeb')).pass
  assert.equal(token.length, 32)
  const exchange = async () =>
    fetch(app.base + '/api/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pass: token }),
    })
  const first = await exchange()
  assert.equal((await first.json()).key, app.key)
  assert.equal(first.headers.get('cache-control'), 'no-store')
  assert.equal((await exchange()).status, 401)
  await app.rpc('previews', { done: false })
  for (const name of ['bad', 'clip']) {
    for (const [path, data] of [
      ['rpc', { op: 'state' }],
      ['rpc', { op: 'watch' }],
      ['backup'],
      ['connection'],
      ['file', { x: 1 }],
      ['media/' + 'f'.repeat(64)],
      ['restore', { test: 1 }],
    ])
      assert.equal((await send(name, path, data)).status, 401)
  }
  assert.equal((await send('key', 'capture', { op: 'verify' })).status, 401)
  assert.equal((await send('clip', 'capture', { op: 'verify' })).status, 200)
  assert.equal((await send('clip', 'capture', { op: 'state' })).status, 400)
  const beforeCapture = await app.rpc('state', { incremental: true })
  const notice = app.rpc('watch', { since: beforeCapture.rev, instance: beforeCapture.instance })
  const combined = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      send('clip', 'capture', {
        op: 'purge',
        ids: [1],
        folder: 99,
        items: [{ url: 'https://example.net/watch?utm_source=' + i, body: 'Образец №' + i }],
      }).then((r) => r.json())
    )
  )
  assert.equal(
    combined.reduce((n, r) => n + r.count, 0),
    1
  )
  assert.equal(
    combined.reduce((n, r) => n + r.repeated, 0),
    19
  )
  const latest = await app.rpc('state')
  const changed = await notice
  assert.deepEqual(Object.keys(changed).sort(), ['instance', 'rev'])
  assert.equal(changed.instance, beforeCapture.instance)
  assert.ok(changed.rev > beforeCapture.rev && changed.rev <= latest.rev)
  assert.equal(latest.items.length, 1)
  assert.equal(latest.items[0].folder, 0)
  assert.equal(new Set(latest.items[0].body.split('\n\n')).size, 20)
  const foreign = await send('key', 'rpc', { op: 'state' }, { Origin: 'https://example.org' })
  assert.equal(foreign.headers.get('access-control-allow-origin'), null)
  assert.equal(foreign.headers.get('cache-control'), 'no-store')
  const native = await send('key', 'rpc', { op: 'state' }, { Origin: 'http://tauri.localhost' })
  assert.equal(native.headers.get('access-control-allow-origin'), 'http://tauri.localhost')
  const file = Buffer.from('Пример файла\n' + 'Ш'.repeat(10240))
  const authorization = 'Bearer ' + app.key
  const sha = createHash('sha256').update(file).digest('hex')
  const r = await fetch(app.base + '/api/file?name=' + encodeURIComponent('Разбор.md'), {
    method: 'POST',
    headers: { Authorization: authorization },
    body: file,
  })
  assert.equal(r.status, 200)
  const region = (Range, key = 'key') =>
    send(key, 'media/' + sha, undefined, { Range, Origin: 'http://tauri.localhost' })
  for (const key of ['bad', 'clip']) assert.equal((await region('bytes=4-9', key)).status, 401)
  const piece = await region('bytes=4-9')
  assert.equal(piece.status, 206)
  assert.equal(piece.headers.get('content-range'), 'bytes 4-9/' + file.length)
  assert.equal(piece.headers.get('content-length'), '6')
  assert.equal(piece.headers.get('cache-control'), 'no-store')
  assert.match(piece.headers.get('access-control-expose-headers'), /content-range/i)
  assert.deepEqual(Buffer.from(await piece.arrayBuffer()), file.subarray(4, 10))
  assert.deepEqual(Buffer.from(await (await region('bytes=-3')).arrayBuffer()), file.subarray(-3))
  const invalid = await region('bytes=' + file.length + '-')
  assert.equal(invalid.status, 416)
  assert.equal(invalid.headers.get('content-range'), 'bytes */' + file.length)
  assert.equal((await region('bytes=1-3,5-7')).status, 416)
  const preflight = await fetch(app.base + '/api/media/' + sha, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://tauri.localhost',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization,range',
    },
  })
  assert.match(preflight.headers.get('access-control-allow-headers'), /range/i)
  const archive = Buffer.from(await (await send('key', 'backup')).arrayBuffer())
  assert.ok(!archive.includes(Buffer.from(app.key)) && !archive.includes(Buffer.from(app.clip)))
  const before = await app.rpc('state')
  const port = app.port
  await app.stop()
  app = await start(home, port)
  assert.deepEqual((await app.rpc('state')).items, before.items)
  assert.ok((await fs.stat(path.join(home, 'polka.sqlite'))).size > 0)
  copy = await start(await fresh())
  const restore = (bytes) =>
    fetch(copy.base + '/api/restore', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + copy.key },
      body: bytes,
    })
  const wrong = Buffer.from(archive)
  const index = wrong.indexOf(file)
  assert.ok(index >= 0)
  wrong[index] ^= 1
  assert.equal((await restore(wrong)).status, 400)
  assert.equal((await copy.rpc('state')).items.length, 0)
  assert.equal((await restore(archive)).status, 200)
  assert.equal((await restore(archive)).status, 400)
  const c = await copy.rpc('state')
  assert.deepEqual(c.items, before.items)
  const media = await fetch(copy.base + '/api/media/' + sha, {
    headers: { Authorization: 'Bearer ' + copy.key },
  })
  assert.deepEqual(Buffer.from(await media.arrayBuffer()), file)
  console.log(
    'SERVER PASS · scoped keys, 20 simultaneous saves, no cross-origin read, file round-trip, restart, corrupt ZIP rejected, valid import and refused overwrite'
  )
} finally {
  await app.stop()
  await copy?.stop()
}
