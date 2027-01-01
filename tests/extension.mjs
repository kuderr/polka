// Run npm exec -- playwright-core install chromium --no-shell first.
import { chromium } from 'playwright-core'
import { start, fresh, wait, result, dir } from './fixture.mjs'
import {
  checkOptions,
  checkVideo,
  checkLocales,
  checkSelection,
  checkReconnect,
  checkTaggedPage,
  checkTabActions,
  checkPairing,
  checkServerAccess,
} from './clipper.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const server = await start(await fresh()),
  ext = path.join(dir, 'extension')
let ctx
try {
  await checkLocales(ext)
  checkSelection()
  await server.rpc('previews', { done: false })
  ctx = await chromium.launchPersistentContext(path.join(server.root, 'chromium'), {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + ext,
      '--load-extension=' + ext,
      '--disable-background-networking',
      '--no-default-browser-check',
    ],
  })
  ctx.setDefaultTimeout(process.env.GITHUB_ACTIONS ? 12000 : 6000)
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'))
  const id = new URL(worker.url()).hostname
  const options = 'chrome-extension://' + id + '/options.html'
  // onInstalled opens its own tab asynchronously. Test that tab without racing a second navigation.
  const optionsTab = () => ctx.pages().find((p) => p.url() === options)
  for (let i = 0; i < 120 && !optionsTab(); i++) await wait(75)
  const page = optionsTab()
  assert.ok(page, 'The extension did not open its options after installation')
  await page.waitForLoadState()
  const messages = []
  page.on('pageerror', (e) => messages.push(e.message))
  // Hold just the first storage read. Input must wait for the real extension handlers.
  await page.addInitScript(() => {
    const get = chrome.storage.local.get.bind(chrome.storage.local)
    chrome.storage.local.get = async (...args) => {
      chrome.storage.local.get = get
      await new Promise((resolve) => (window.finishInitialRead = resolve))
      return get(...args)
    }
  })
  await page.reload({ waitUntil: 'commit' })
  await page.waitForFunction(() => !!window.finishInitialRead)
  assert.ok(await page.locator('#key').isDisabled(), 'The connection input was editable before init')
  assert.ok(await page.locator('#copy').isDisabled())
  assert.ok(await page.locator('#connect').isDisabled())
  await page.evaluate(() => window.finishInitialRead())
  await page.waitForFunction(() => !document.getElementById('key').disabled)
  const msg = (key, values) =>
    worker.evaluate(([id, args]) => chrome.i18n.getMessage(id, args), [key, values])
  await checkOptions(ctx, page, worker, msg)
  assert.equal(await page.locator('#key').inputValue(), 'http://127.0.0.1:37841')
  await checkServerAccess(ctx, page, msg)
  const use = async (v) => {
    await page.locator('#key').fill(v)
    await page.locator('#connect').click()
  }
  await use('invalid')
  await page.getByText(await msg('invalidAddress'), { exact: true }).waitFor()
  await use(server.base + '/#clip=' + server.key)
  await page.getByText(await msg('invalidKey'), { exact: true }).waitFor()
  assert.ok(await page.locator('#connection.bad').isVisible())
  assert.equal(await worker.evaluate(async () => !!(await chrome.storage.local.get('cfg')).cfg), false)
  await use(server.base + '/#clip=' + server.clip)
  await page.getByText(await msg('connected')).waitFor()
  await page.screenshot({ path: path.join(result, 'extension.png') })
  assert.equal(await page.locator('#key').inputValue(), server.base + '/#clip=••••••••')
  assert.equal(await worker.evaluate(async () => !!(await chrome.storage.local.get('cfg')).cfg), true)
  const tab = await ctx.newPage()
  await tab.goto(server.base + '/?example=1')
  await tab.evaluate(() => {
    document.title = 'Урок для проверки'
    document.body.innerText = 'Проверочная вкладка'
  })
  const tab2 = await ctx.newPage()
  await tab2.goto(server.base + '/?example=2')
  await tab2.evaluate(() => {
    document.title = 'Вторая вкладка'
  })
  const privateURL = await ctx.newPage()
  await privateURL.goto(server.base + '/?%74oken=synthetic')
  const privateTitle = await ctx.newPage()
  await privateTitle.goto(server.base + '/?example=3')
  await privateTitle.evaluate(() => {
    document.title = 'Bearer synthetic-only'
  })
  await page.waitForFunction(async () => {
    const tabs = await chrome.tabs.query({ currentWindow: true })
    return tabs.some((t) => t.title === 'Bearer synthetic-only')
  })
  // Grant only in this throwaway profile, without interaction with any host browser.
  const perms = await worker.evaluate(() => chrome.permissions.getAll())
  console.log('installed permissions', perms.permissions.join(', '))
  assert.ok(!perms.permissions.includes('tabs') && !perms.permissions.includes('history'))
  // Exercise the real options page's picker with the existing localhost host permission.
  // Simulate only the browser's optional approval prompt in this isolated test.
  await page.evaluate(() => {
    chrome.permissions.request = async ({ permissions }) => permissions.join(',') === 'tabs'
  })
  await page.bringToFront()
  await page.locator('#list').click()
  const boxes = page.locator('#tabs input')
  await boxes.first().waitFor()
  assert.equal(await boxes.count(), 2)
  assert.deepEqual(await page.locator('#tabs label').evaluateAll((labels) => labels.map((l) => l.title)), [
    tab.url(),
    tab2.url(),
  ])
  await privateURL.close()
  await privateTitle.close()
  await page.getByLabel(await msg('searchTabs')).fill('пример=нет')
  assert.equal(await page.locator('#tabs input:visible').count(), 0)
  await page.getByLabel(await msg('searchTabs')).fill('example=2')
  await page.locator('#toggle').check()
  assert.equal(await boxes.first().isChecked(), false)
  assert.equal(await boxes.nth(1).isChecked(), true)
  await page.getByLabel(await msg('searchTabs')).fill('')
  await page.locator('#toggle').check()
  assert.equal(await page.locator('#counter').innerText(), await msg('selected', ['2', '2']))
  const tags = page.getByLabel(await msg('tags'), { exact: true })
  await tags.fill('World, Свет и тень')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.screenshot({ path: path.join(result, 'extension-tabs.png'), fullPage: true })
  await tags.fill('#World, World, Свет и тень')
  await page.locator('#send').click()
  await page.getByText(await msg('added', '2'), { exact: true }).waitFor()
  const r = await server.rpc('state')
  assert.equal(r.items.length, 2)
  assert.ok(r.items.every((i) => i.kind === 'link' && !i.folder))
  assert.equal(await tags.inputValue(), '')
  assert.deepEqual(r.tags.map((t) => t.name).sort(), ['World', 'Свет и тень'])
  assert.equal(r.itemTags.length, 4)
  assert(r.tags.every((t) => t.count === 2))
  await checkTaggedPage(ctx, page, worker, server, msg)
  const shot =
    'data:image/png;base64,' + (await fs.readFile(path.join(dir, 'assets/polka.png'))).toString('base64')
  const response = await page.evaluate(
    async ({ url, shot }) => {
      const { send } = await import('./bridge.js')
      return send([{ url, body: 'Цитата для проверки', screenshot: shot }])
    },
    { url: r.items[0].url, shot }
  )
  assert.deepEqual(response, { count: 0, repeated: 1 })
  const update = (await server.rpc('state')).items
  assert.equal(update.length, 3)
  const quoted = update.find((item) => item.url === r.items[0].url)
  assert.ok(quoted.cover)
  assert.equal(quoted.body, 'Цитата для проверки')
  await checkVideo(ctx, page, worker, server)
  await checkTabActions(ctx, page, worker, server, msg)
  await checkReconnect(ctx, page, server, msg)
  await checkPairing(page, msg)
  await page.getByText(await msg('disconnected')).waitFor()
  assert.equal(await worker.evaluate(async () => !!(await chrome.storage.local.get('cfg')).cfg), false)
  assert.deepEqual(messages, [])
  console.log(
    'EXTENSION PASS · real MV3 worker, shortcut remap, delayed storage, scoped key, optional tags, tab picker, highlighted tabs, duplicate and skip notices, menu fallback, explicit quotes, screenshot, reconnect, stale destination refused, unlink. Shortcut and menu events dispatched in worker, tabs grant simulated.'
  )
} finally {
  await ctx?.close()
  await server.stop()
}
