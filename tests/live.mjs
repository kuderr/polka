// A single subscription must serve multiple visible windows without occupying
// every HTTP connection. Another window's saves must not reset an open editor.
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'
import { send as clip } from '../extension/bridge.js'
const db = await start(await fresh())
const browser = await launchBrowser()
const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' })
const errors = []
const subscriptions = new Set()
const waitUntil = async (test) => {
  for (let i = 0; i < 80; i++) {
    if (test()) return
    await wait(100)
  }
  throw Error('A visible window did not take over change notifications')
}
const open = async (url = db.base) => {
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().endsWith('/api/rpc') && r.postDataJSON()?.op === 'watch') subscriptions.add(page)
  })
  page.setDefaultTimeout(10500)
  await page.goto(url)
  await page.locator('.material').first().waitFor()
  return page
}
const shown = (page, name) => page.getByRole('button', { name, exact: true }).waitFor()
try {
  await db.rpc('previews', { done: false })
  await db.rpc('add', { items: [{ body: 'Start' }] })
  const main = await open(db.url)
  await waitUntil(() => subscriptions.has(main))
  const edit = await open()
  const reader = await open()
  await edit.keyboard.press('Shift+n')
  const field = edit.locator('.capture textarea')
  const draft = 'Leçon · カード 42'
  await field.fill(draft)
  assert.equal((await clip([{ title: 'Clip 1', url: 'https://example.test/one' }], db)).count, 1)
  await Promise.all([shown(main, 'Clip 1'), shown(reader, 'Clip 1')])
  assert.equal(subscriptions.size, 1)
  assert.equal(await field.inputValue(), draft)
  await main.close()
  await waitUntil(() => subscriptions.size > 1)
  await db.rpc('add', { items: [{ body: 'After close' }] })
  await shown(reader, 'After close')
  assert.equal(await field.inputValue(), draft)
  await edit.keyboard.press('ControlOrMeta+Enter')
  await field.waitFor({ state: 'hidden' })
  await shown(reader, draft)
  await context.close()

  // Simulate a server predating the watch RPC. Unavailable notifications
  // must not produce an offline banner or prevent the regular refresh.
  const legacy = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' })
  legacy.on('pageerror', (e) => errors.push(e.message))
  let unsupported = false
  await legacy.route('**/api/rpc', (r) => {
    if (r.request().postDataJSON().op !== 'watch') return r.continue()
    unsupported = true
    return r.fulfill({ status: 400, json: { error: 'Unknown operation' } })
  })
  await legacy.goto(await db.link())
  await shown(legacy, draft)
  await waitUntil(() => unsupported)
  await db.rpc('add', { items: [{ body: 'Regular refresh' }] })
  await shown(legacy, 'Regular refresh')
  assert.equal(await legacy.locator('.warning[role=alert]').count(), 0)
  assert.equal((await db.rpc('state')).items.length, 5)
  assert.deepEqual(errors, [])
  console.log(
    'LIVE PASS · one subscription across three windows, handoff, drafts, extension and older-server fallback'
  )
} finally {
  await browser.close()
  await db.stop()
}
