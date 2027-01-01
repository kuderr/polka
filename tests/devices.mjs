// Run on Linux after building the standalone server. All credentials live
// inside a fresh private directory and never appear in arguments or output.
import { exe, start, wait } from './fixture.mjs'
import { execFile } from 'node:child_process'
import { mkdtemp, chmod, stat, readFile, rm, symlink, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

if (process.platform !== 'linux') {
  console.log('Device CLI tests require Linux.')
  process.exit(0)
}

const box = await mkdtemp(path.join(os.tmpdir(), 'polka-devices-'))
const root = path.join(box, 'Test library')
const registry = path.join(root, 'devices.json')
const phoneFile = path.join(box, 'phone.key')
const laptopFile = path.join(box, 'laptop.key')
let app
async function cli(args, success = true) {
  const result = await new Promise((resolve) => {
    execFile(
      exe('polka-server'),
      ['--device', ...args],
      {
        env: { ...process.env, POLKA_DATA: root },
        timeout: 10000,
      },
      (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr })
    )
  })
  assert(!/[a-f0-9]{64}/i.test(result.stdout + result.stderr), 'CLI exposed a key or verifier')
  assert.equal(result.ok, success, 'Unexpected result for device ' + args[0])
  return result.stdout
}

function request(key, endpoint, data) {
  return fetch(app.base + '/api/' + endpoint, {
    method: data ? 'POST' : 'GET',
    headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
}
async function status(response, code) {
  const r = await response
  await r.body?.cancel()
  assert.equal(r.status, code)
}
async function json(response) {
  const r = await response
  assert.equal(r.status, 200)
  return r.json()
}
const info = (token) => request(token, 'connection')
const rpc = (token, op, args = {}) => request(token, 'rpc', { op, ...args })
const verify = (token) => request(token, 'capture', { op: 'verify' })
const unlock = (pass) => request(null, 'unlock', pass)
try {
  await cli(['list'], false)
  app = await start(root)
  await app.rpc('previews', { done: false })
  const before = await app.rpc('state')
  await Promise.all([
    cli(['add', 'Phone', '--output', phoneFile]),
    cli(['add', 'Laptop', '--output', laptopFile]),
  ])
  const list = await cli(['list'])
  const id = /^([a-f0-9]{32})\t\d+\tPhone$/m.exec(list)?.[1]
  assert(id && list.includes('Laptop'))
  const phone = await readFile(phoneFile, 'utf8')
  const laptop = await readFile(laptopFile, 'utf8')
  assert(phone !== laptop && phone !== app.key && laptop !== app.key)
  for (const file of [phoneFile, laptopFile, registry, path.join(root, 'devices.lock')]) {
    assert.equal((await stat(file)).mode & 0o777, 0o600)
  }
  await cli(['add', 'Collision', '--output', phoneFile], false)
  await cli(['add', 'Phone', '--output', path.join(box, 'other')], false)
  await cli(['add', 'Unsafe', '--output', path.join(root, 'bad.key')], false)
  await cli(['revoke', 'missing'], false)
  assert((await readFile(phoneFile, 'utf8')) === phone)
  assert((await cli(['list'])) === list)
  assert.equal((await app.rpc('state')).rev, before.rev)
  const first = await json(info(phone))
  const second = await json(info(laptop))
  assert(first.app === 'polka' && first.v === 1 && /^[a-f0-9]{64}$/.test(first.clip))
  assert((await json(info(app.key))).clip === app.clip)
  const secrets = [phone, laptop, first.clip, second.clip, app.key, app.clip]
  assert.equal(new Set(secrets).size, secrets.length)
  const stored = await readFile(registry, 'utf8')
  assert(!secrets.some((value) => stored.includes(value)))
  for (const token of [phone, laptop]) {
    await status(verify(token), 401)
    await status(request(token, 'agent', {}), 401)
    await status(request(token, 'restore', {}), 403)
    for (const op of ['previews', 'agentAccess', 'unknown']) await status(rpc(token, op), 403)
    await status(rpc(token, 'navigation'), 200)
    await status(rpc(token, 'state'), 200)
  }
  for (const token of [first.clip, second.clip, app.clip]) {
    await status(verify(token), 200)
    await status(info(token), 401)
    await status(rpc(token, 'openWeb'), 401)
    await status(request(token, 'agent', {}), 401)
    await status(request(token, 'backup'), 401)
  }
  await status(request(first.clip, 'capture', { items: [{ body: 'Test from phone' }] }), 200)
  await status(rpc(laptop, 'add', { items: [{ body: 'Test from laptop' }] }), 200)
  assert.equal((await app.rpc('state')).items.length, 2)
  const zip = Buffer.from(await (await request(phone, 'backup')).arrayBuffer())
  assert(zip.readUInt32LE(0) === 0x04034b50 && !zip.includes('devices.json'))
  const pass = await json(rpc(phone, 'openWeb'))
  assert((await json(unlock(pass))).key === phone)
  await status(unlock(pass), 401)
  const pending = await json(rpc(phone, 'openWeb'))
  const state = await app.rpc('state', { incremental: true })
  assert(state.instance)
  const watch = rpc(phone, 'watch', { since: state.rev, instance: state.instance })
  await wait(100)
  await cli(['revoke', id])
  await app.rpc('add', { items: [{ body: 'Wake up the pending watch' }] })
  await status(watch, 401)
  await status(unlock(pending), 401)
  await status(rpc(phone, 'state'), 401)
  await status(info(phone), 401)
  await status(verify(first.clip), 401)
  await status(verify(second.clip), 200)
  await status(verify(app.clip), 200)
  assert((await json(info(laptop))).clip === second.clip)
  await app.stop()
  app = await start(root)
  assert(secrets[4] === app.key && secrets[5] === app.clip)
  await status(info(phone), 401)
  await status(info(laptop), 200)
  await chmod(registry, 0o644)
  await status(info(laptop), 401)
  await status(info(app.key), 200)
  await chmod(registry, 0o600)
  const saved = path.join(box, 'saved.json')
  await rename(registry, saved)
  await symlink(saved, registry)
  await status(info(laptop), 401)
  await cli(['list'], false)
  await rm(registry)
  await writeFile(registry, '{', { mode: 0o600 })
  await status(info(laptop), 401)
  await status(verify(second.clip), 401)
  await status(info(app.key), 200)
  await status(verify(app.clip), 200)
  console.log('DEVICE PASS · private CLI, two devices, web login, extension, revocation and restart')
} finally {
  await app?.stop()
  await rm(box, { recursive: true, force: true })
}
