import { dir, fresh, start } from './fixture.mjs'
import { readFile, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { rasterSize } from '../src/board/raster.ts'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { gunzipSync, zstdDecompressSync } from 'node:zlib'

const app = await start(await fresh())
const catalog = { op: 'state', incremental: true, itemRows: 1, bodyPreview: 2 }
const local = new URL(app.base).host
const tunnel = '127.0.0.1:' + (app.port === 37842 ? 37843 : 37842)
// Inspect the wire bytes. Fetch normally hides decompression and rewrites Host.
function rpc(host, encoding, data = catalog, key = app.key) {
  return new Promise((resolve, reject) => {
    const req = request(app.base + '/api/rpc', {
      method: 'POST',
      headers: {
        Host: host,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        ...(encoding && { 'Accept-Encoding': encoding }),
      },
    })
    req.on('error', reject)
    req.on('response', (res) => {
      const chunks = []
      res.on('error', reject)
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          headers: res.headers,
          encoding: res.headers['content-encoding'],
          body: Buffer.concat(chunks),
        })
      )
    })
    req.end(JSON.stringify(data))
  })
}

try {
  await app.rpc('add', {
    items: Array.from({ length: 60 }, (_, i) => ({ body: 'Материал ' + i + ' ёж'.repeat(800) })),
  })
  const plain = await rpc(local, 'zstd, gzip')
  assert.equal(plain.status, 200)
  assert.equal(plain.encoding, undefined)
  const view = JSON.parse(plain.body)
  assert.equal(view.items.length, 60)
  for (const [host, enc, expected] of [
    [tunnel, 'gzip, zstd', 'zstd'],
    ['polka.test', 'gzip, zstd;q=0', 'gzip'],
    ['polka.test', 'zstd', 'zstd'],
    [tunnel, 'identity', undefined],
    [tunnel, undefined, undefined],
    [tunnel, 'br', undefined],
    ['localhost:' + app.port, 'gzip', undefined],
    ['[::1]:' + app.port, 'zstd', undefined],
  ]) {
    const result = await rpc(host, enc)
    assert.equal(result.status, 200)
    assert.equal(result.encoding, expected, host + ' ' + enc)
    assert.equal(result.headers['cache-control'], 'no-store')
    if (expected) {
      assert.match(result.headers.vary, /accept-encoding/i)
      assert.ok(result.body.length < plain.body.length / 2)
    }
    const raw =
      expected === 'zstd'
        ? zstdDecompressSync(result.body)
        : expected === 'gzip'
          ? gunzipSync(result.body)
          : result.body
    assert.deepEqual(raw, plain.body)
  }
  for (const data of [
    { ...catalog, since: view.rev, instance: view.instance },
    { ...catalog, op: 'navigation' },
    { op: 'state' },
    { op: 'openWeb' },
  ]) {
    const result = await rpc(tunnel, 'zstd', data)
    assert.equal(result.status, 200)
    assert.equal(result.encoding, undefined)
  }
  const denied = await rpc(tunnel, 'zstd', catalog, 'missing')
  assert.equal(denied.status, 401)
  assert.equal(denied.encoding, undefined)
  const headers = { Authorization: 'Bearer ' + app.key }
  const upload = await fetch(app.base + '/api/file?name=forest.jpg&cover=1', {
    method: 'POST',
    headers,
    body: await readFile(join(dir, 'public/examples/forest.jpg')),
  })
  assert.equal(upload.status, 200)
  const hash = (await app.rpc('state')).items.find((item) => item.id === 1).cover
  const path = app.base + '/api/media/' + hash
  const files = join(app.root, 'files')
  const before = await readdir(files)
  const read = async (url) => {
    const r = await fetch(url, { headers })
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'no-store')
    return Buffer.from(await r.arrayBuffer())
  }
  const original = await read(path)
  const tile = path + '?tile=1'
  assert.equal((await fetch(tile)).status, 401)
  const small = await read(tile)
  assert.ok(small.length < original.length)
  assert.deepEqual(rasterSize(small, 'jpeg'), { w: 350, h: 194 })
  assert.deepEqual(rasterSize(original, 'jpeg'), { w: 700, h: 388 })
  assert.deepEqual(await read(tile), small)
  assert.deepEqual(await read(path), original)
  assert.deepEqual(await readdir(files), before)
  await unlink(join(files, hash))
  assert.equal((await fetch(tile, { headers })).status, 404)
  console.log('TRANSFER PASS · content negotiation, auth, deltas, compact covers, originals and deletion')
} finally {
  await app.stop()
}
