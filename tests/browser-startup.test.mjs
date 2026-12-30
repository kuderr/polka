import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prefetch } from '../src/prefetch.ts'

const client = () => ({
  conn: { base: 'http://127.0.0.1', key: 'demo' },
  state: async () => ({ rev: 1 }),
})

test('the first connection and snapshot start before mount and can each be consumed once', async () => {
  let opened = 0
  let reads = 0
  const api = client()
  const data = Promise.resolve({ rev: 42 })
  api.state = () => {
    reads++
    return data
  }
  const startup = prefetch(async () => {
    opened++
    return opened === 1 ? api : client()
  })
  await Promise.resolve()
  assert.equal(opened, 1)
  assert.equal(reads, 1)
  assert.equal(await startup.connect(), api)
  assert.equal(startup.takeState(api), data)
  assert.equal(startup.takeState(api), undefined)
  assert.equal(opened, 1)
  assert.equal(reads, 1)
  assert.notEqual(await startup.connect(), api)
  assert.equal(opened, 2)
})

test('another client, key or endpoint invalidates the first snapshot', async () => {
  for (const change of ['client', 'key', 'base']) {
    const api = client()
    const startup = prefetch(async () => api)
    await startup.connect()
    const original = { ...api.conn }
    if (change !== 'client') api.conn[change] = 'changed'
    assert.equal(startup.takeState(change === 'client' ? { ...api } : api), undefined)
    Object.assign(api.conn, original)
    assert.equal(startup.takeState(api), undefined)
  }
})

test('a sign-in page does not request the library', async () => {
  const api = { conn: { base: '', key: '' }, state: () => assert.fail('unexpected state request') }
  const startup = prefetch(async () => api)
  assert.equal(await startup.connect(), api)
  assert.equal(startup.takeState(api), undefined)
})

test('early errors reach the original handlers even when the UI loads later', async () => {
  const expired = new Error('expired link')
  const offline = new Error('offline')
  const badLink = prefetch(async () => {
    throw expired
  })
  const api = client()
  api.state = async () => {
    throw offline
  }
  const badState = prefetch(async () => api)
  await new Promise((resolve) => setImmediate(resolve))
  await assert.rejects(badLink.connect(), (e) => e === expired)
  assert.equal(await badState.connect(), api)
  await assert.rejects(badState.takeState(api), (e) => e === offline)
  assert.equal(badState.takeState(api), undefined)
})
