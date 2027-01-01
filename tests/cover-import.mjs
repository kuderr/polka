// CI: exercise a real ZIP restore without sending requests to any saved link.
// Run with --online to exercise the Rust fetcher on public examples instead.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { start, wait, fresh, dir } from './fixture.mjs'

const online = process.argv.includes('--online')
const targets = online
  ? [
      'https://dev.epicgames.com/documentation/unreal-engine/blueprint-debugging-example-in-unreal-engine',
      'https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python',
      'https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-cpp-quick-start',
      'https://ui.shadcn.com/docs/components/button',
      'https://dev.epicgames.com/documentation/unreal-engine/behavior-tree-in-unreal-engine-quick-start-guide',
      'https://docs.blender.org/manual/en/latest/animation/armatures/skinning/parenting.html',
      'https://www.rust-lang.org/learn',
    ]
  : ['https://docs.example.org/first', 'https://docs.example.org/second']
const urls = [
  ...targets,
  'https://docs.example.test/skip',
  'http://127.0.0.1/skip',
  'https://example.org/doc?%74oken=demo',
  'https://example.org/manual',
]
const items = urls.map((url, i) => ({
  url,
  title: 'Свой заголовок №' + (i + 1),
  body: 'Оставить заметку ' + (i + 1),
}))
const a = await start(await fresh()),
  b = await start(await fresh())
const browser = await launchBrowser()
try {
  await a.rpc('previews', { done: false })
  const added = await a.rpc('add', { items })
  assert.equal(added.count, items.length)
  const response = await fetch(
    a.base + '/api/file?cover=' + items.length + '&name=custom.jpg&plan=0&folder=0',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + a.key },
      body: await readFile(path.join(dir, 'public/examples/forest.jpg')),
    }
  )
  assert.equal(response.status, 200)
  await a.rpc('previews', { done: true })
  const initial = (await a.rpc('state')).items
  const first = await fetch(a.base + '/api/backup', { headers: { Authorization: 'Bearer ' + a.key } })
  assert.equal(first.status, 200)
  const archive = Buffer.from(await first.arrayBuffer())
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1160, height: 850 },
    reducedMotion: 'reduce',
  })
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const calls = []
  const expected = targets.map((_, i) => i + 1)
  await page.route('**/api/rpc', async (route) => {
    const data = route.request().postDataJSON()
    if (data?.op !== 'missingCovers') return route.continue()
    const ids = data.ids.slice().sort((x, y) => x - y)
    calls.push(ids)
    // Never send a local or sensitive test URL to the preview worker,
    // even when an online regression test would otherwise do so.
    if (!online || JSON.stringify(ids) !== JSON.stringify(expected))
      return route.fulfill({ json: { count: ids.length } })
    return route.continue()
  })
  page.setDefaultTimeout(8500)
  await page.goto(b.url)
  await button('Попробовать на примере Unreal Engine').waitFor()
  await page.keyboard.press('ControlOrMeta+,')
  await button('Резервная копия').click()
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({ name: 'demo.zip', mimeType: 'application/zip', buffer: archive })
  await button('Найти обложки').waitFor()
  const state = (await b.rpc('state')).items
  assert.deepEqual(state, initial)
  assert.ok(state[0].cover)
  assert.ok(state.slice(1).every((i) => !i.cover && i.state === 'ready'))
  assert.equal(calls.length, 0)
  const queued = () =>
    page
      .getByText('В очереди на обложку · ' + targets.length, { exact: true })
      .first()
      .waitFor()
  await button('Найти обложки').click()
  await queued()
  assert.deepEqual(calls, [expected])
  if (!online) {
    await page.keyboard.press('ControlOrMeta+,')
    const retry = button('Найти недостающие обложки · ' + targets.length)
    await retry.click()
    for (let n = 0; n < 80 && calls.length < 2; n++) await wait(50)
    assert.deepEqual(calls, [expected, expected])
    const previews = page.getByRole('dialog').getByRole('switch').first()
    await previews.click()
    await retry.waitFor({ state: 'hidden' })
    assert.equal((await b.rpc('state')).previews, false)
  }
  let updated
  for (let i = 0; i < 180; i++) {
    updated = (await b.rpc('state')).items
    if (!updated.some((x) => x.state.includes('pending') || x.state.includes('fetching'))) break
    await wait(300)
  }
  for (const i of updated) {
    const prior = state.find((o) => o.id === i.id)
    for (const key of ['url', 'body', 'title', 'description', 'manual', 'originalCover'])
      assert.equal(i[key], prior[key])
    if (!expected.includes(i.id) || !online) assert.deepEqual(i, prior)
    if (i.cover) {
      const r = await fetch(b.base + '/api/media/' + i.cover, {
        headers: { Authorization: 'Bearer ' + b.key },
      })
      assert.equal(r.status, 200)
      assert((await r.arrayBuffer()).byteLength > 100)
    }
  }
  assert.deepEqual(issues, [])
  if (online) {
    const fresh = updated.filter((i) => expected.includes(i.id))
    const loaded = fresh.filter((i) => i.cover)
    console.log('Online covers', loaded.length, '/', fresh.length)
    assert.ok(loaded.length >= 1)
    assert.ok(!fresh.some((i) => i.state === 'pending' || i.state === 'fetching'))
  }
  console.log(
    'COVER IMPORT PASS · ZIP, explicit request, candidate selection, manual image and original text retained'
  )
} finally {
  await browser.close()
  await a.stop()
  await b.stop()
}
