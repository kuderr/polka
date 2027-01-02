// All playheads, URLs and responses here are synthetic. Previews are disabled on the test server.
import path from 'node:path'
import { createHmac, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pageEntry } from '../extension/bridge.js'
import { atTime, readTime } from '../extension/video.js'
import { fresh, freePort, start, wait, result } from './fixture.mjs'

export function checkSelection() {
  const tab = { title: 'Page', url: 'https://demo.example.test/page' }
  const info = {
    linkUrl: 'https://demo.example.test/link',
    srcUrl: 'https://demo.example.test/image.png',
    selectionText: 'Text selected outside the visible part of the page',
  }
  assert.deepEqual(pageEntry(tab, 'quote', info), { ...tab, body: info.selectionText })
  for (const kind of ['shot', 'save']) assert.deepEqual(pageEntry(tab, kind, info), tab)
  assert.deepEqual(pageEntry(tab, 'link', info), { url: info.linkUrl })
  assert.deepEqual(pageEntry(tab, 'image', info), { url: info.srcUrl })
}

// Exercise the real options page with a localhost tab (covered by the built-in
// host permission). The context-menu handler is exercised by the Node tests.
export async function checkTaggedPage(ctx, page, worker, server, msg) {
  const source = await ctx.newPage()
  const review = await ctx.newPage()
  const url = server.base + '/?tagged=one'
  try {
    await source.goto(url)
    await source.evaluate(() => {
      document.title = 'Lighting lesson'
    })
    const tabId = await worker.evaluate(
      async (url) => (await chrome.tabs.query({ currentWindow: true })).find((tab) => tab.url === url)?.id,
      url
    )
    assert(Number.isInteger(tabId))
    const sends = []
    review.on('request', (r) => {
      if (r.url().startsWith(server.base + '/api/')) sends.push(new URL(r.url()).pathname)
    })
    const open = async () => {
      await review.goto(page.url() + '?save=' + tabId)
      await review.locator('#tags').waitFor()
      assert.equal(review.url(), page.url())
    }
    await review.setViewportSize({ width: 360, height: 780 })
    await review.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await open()
    assert(await review.locator('#list').isVisible())
    assert.equal(await review.locator('#tabs [title]').getAttribute('title'), url)
    assert(await review.locator('#tags').evaluate((input) => input === document.activeElement))
    await review.locator('#tags').fill('x'.repeat(101))
    await review.locator('#send').click()
    await review.getByText(await msg('invalidTags'), { exact: true }).waitFor()
    assert.equal(await review.locator('#tags').inputValue(), 'x'.repeat(101))
    assert.deepEqual(sends, [])
    await review.locator('#tags').fill('world, #３Ｄ')
    assert(await review.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await review.screenshot({ path: path.join(result, 'extension-tags-mobile.png') })
    await review.locator('#tags').press('Enter')
    await review.getByText(await msg('added', '1'), { exact: true }).waitFor()
    await open()
    await review.locator('#tags').fill('Never add to duplicates')
    await review.locator('#send').click()
    await review
      .locator('#status')
      .filter({ hasText: await msg('repeated', '1') })
      .waitFor()
    assert.deepEqual(sends, ['/api/capture', '/api/capture'])
    const state = await server.rpc('state')
    const id = state.items.find((i) => i.url === url)?.id
    const tags = state.itemTags.filter(([item]) => item === id).map(([, tag]) => tag)
    assert.deepEqual(
      state.tags
        .filter((t) => tags.includes(t.id))
        .map((t) => t.name)
        .sort(),
      ['World', '３Ｄ']
    )
    assert.equal(state.tags.length, 3)
    const request = (path, data) =>
      fetch(server.base + '/api/' + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + server.clip, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
    assert.deepEqual(await (await request('capture', { op: 'verify' })).json(), { ok: true })
    for (const [path, data] of [
      ['rpc', { op: 'navigation' }],
      ['rpc', { op: 'setMaterialTags', ids: [id], mode: 'remove', tag_ids: tags }],
      ['tagged-file', {}],
    ])
      assert.equal((await request(path, data)).status, 401)
    for (const data of [
      { items: [{ url, tag_ids: tags }] },
      { op: 'addTagged', tag_names: ['World'], tagged_items: [{ url }], tag_ids: tags },
      { op: 'addTagged', tag_names: ['X'], tagged_items: [{ url, tag_names: ['Y'] }] },
      { op: 'addTagged', tag_names: ['#'], tagged_items: [{ url }] },
    ]) {
      const r = await request('capture', data)
      assert([400, 422].includes(r.status))
      assert(!(await r.text()).includes('Свет и тень'))
    }
    assert.equal((await server.rpc('state')).rev, state.rev)
    assert(!(await worker.evaluate(() => chrome.permissions.getAll())).permissions.includes('tabs'))
    assert.equal(
      await worker.evaluate(async () =>
        JSON.stringify(await chrome.storage.local.get(null)).includes('３Ｄ')
      ),
      false
    )
  } finally {
    await review.close()
    await source.close()
    await page.bringToFront()
  }
}

export async function checkTabActions(ctx, page, worker, server, msg) {
  const before = (await server.rpc('state')).items.length
  const urls = ['one', 'two', 'three', 'other', 'private&token=test'].map((s) => server.base + '/?multi=' + s)
  const pages = []
  for (const url of urls) {
    const source = await ctx.newPage()
    await source.goto(url)
    pages.push(source)
  }
  // Dispatch Chromium's extension events from a user-activated message. Use a
  // real, already granted permission to catch lost gestures without a native prompt.
  await worker.evaluate(() => {
    const request = chrome.permissions.request.bind(chrome.permissions)
    const remove = chrome.permissions.remove.bind(chrome.permissions)
    const update = chrome.contextMenus.update.bind(chrome.contextMenus)
    self.resultMenu = {}
    chrome.contextMenus.update = async (id, info) => {
      await update(id, info)
      self.resultMenu[id] = info
    }
    self.access = { requests: 0, releases: 0 }
    chrome.permissions.request = async (value) => {
      if (value.permissions?.join() !== 'tabs') throw Error('Unexpected permission')
      self.access.requests++
      const allowed = await request({ permissions: ['storage'] })
      if (self.changeSelection) await chrome.tabs.update(self.changeSelection, { active: true })
      return allowed && !self.deny
    }
    chrome.permissions.remove = async (value) => {
      self.access.releases++
      return remove(value)
    }
    chrome.runtime.onMessage.addListener(({ testAction, tab, deny, changeSelection }) => {
      if (!testAction) return
      self.deny = deny
      self.changeSelection = changeSelection
      if (testAction === 'action') chrome.action.onClicked.dispatch(tab)
      else chrome.commands.onCommand.dispatch(testAction, tab)
    })
  })
  const select = (indexes) =>
    worker.evaluate(
      async ({ urls, indexes }) => {
        const tabs = await chrome.tabs.query({ currentWindow: true })
        const selected = indexes.map((i) => tabs.find((t) => t.url === urls[i]))
        await chrome.tabs.highlight({ tabs: selected.map((t) => t.index) })
        return selected[0]
      },
      { urls, indexes }
    )
  const trigger = (testAction, tab, extra = {}) =>
    page.evaluate((payload) => chrome.runtime.sendMessage(payload), { testAction, tab, ...extra })
  const notice = async (tab) => {
    const [{ result }] = await worker.evaluate(
      (tabId) =>
        chrome.scripting.executeScript({
          target: { tabId },
          func: () =>
            Array.from(document.body.children)
              .map((el) => chrome.dom.openOrClosedShadowRoot(el)?.querySelector('[role="status"]'))
              .filter(Boolean)
              .map((box) => box.innerText),
        }),
      tab.id
    )
    return result
  }
  const checkNotice = async (tab, lines) => {
    const expected = lines.length ? [['Polka', ...lines].join('\n')] : []
    let actual
    for (let i = 0; i < 50; i++) {
      actual = await notice(tab)
      if (JSON.stringify(actual) === JSON.stringify(expected)) break
      await wait(50)
    }
    assert.deepEqual(actual, expected)
  }
  const badge = async (tab, text) => {
    let actual
    for (let i = 0; i < 80; i++) {
      actual = await worker.evaluate((tabId) => chrome.action.getBadgeText({ tabId }), tab.id)
      if (actual === text) return
      await wait(50)
    }
    assert.equal(actual, text)
  }
  const open = async (command, tab, extra) => {
    const opened = ctx.waitForEvent('page')
    await trigger(command, tab, extra)
    const picker = await opened
    await picker.locator('#reviewClose').waitFor()
    return picker
  }
  const other = await select([3])
  const first = await select([0])
  await trigger('action', first)
  await badge(first, '✓')
  await checkNotice(first, [])
  assert.deepEqual(await worker.evaluate(() => self.access), { requests: 0, releases: 0 })
  const count = ctx.pages().length
  const multi = await select([1, 2])
  await trigger('action', multi, { deny: true })
  await badge(multi, '!')
  await checkNotice(multi, [await msg('noTabPermission')])
  assert.equal((await server.rpc('state')).items.length, before + 1)
  await trigger('action', multi)
  await badge(multi, '2')
  await checkNotice(multi, [])
  assert.equal(ctx.pages().length, count)
  assert.deepEqual(
    (await server.rpc('state')).items
      .filter((i) => urls.includes(i.url))
      .map((i) => i.url)
      .sort(),
    urls.slice(0, 3).sort()
  )
  assert.deepEqual(await worker.evaluate(() => self.access), { requests: 2, releases: 1 })
  const title = (tab) => worker.evaluate((tabId) => chrome.action.getTitle({ tabId }), tab.id)
  await trigger('action', await select([1, 2, 4]))
  await badge(multi, '0/3')
  const blocked = await msg('protectedTabs', '1')
  const duplicate = await msg('repeated', '1')
  assert.equal(await title(multi), (await msg('repeated', '2')) + '\n' + blocked)
  await checkNotice(multi, [await msg('repeated', '2'), blocked])
  await pages[1].setViewportSize({ width: 360, height: 740 })
  await pages[1].emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await pages[1].evaluate(() => {
    const editor = document.createElement('input')
    editor.id = 'draft'
    document.body.prepend(editor)
    editor.focus()
  })
  await trigger('action', await select([1, 4]))
  await badge(multi, '0/2')
  await checkNotice(multi, [duplicate, blocked])
  assert.equal(await title(multi), duplicate + '\n' + blocked)
  assert(await pages[1].evaluate(() => document.activeElement?.id === 'draft'))
  assert(
    await pages[1].evaluate(() => {
      const host = document.body.lastElementChild
      return (
        !host.shadowRoot &&
        !host.textContent &&
        !host.contains(document.elementFromPoint(innerWidth - 30, 40))
      )
    })
  )
  await pages[1].screenshot({ path: path.join(result, 'extension-reasons.png') })
  const menu = await worker.evaluate(() => self.resultMenu)
  assert(menu.result.visible)
  assert.deepEqual(menu['result-1'], { title: duplicate, visible: true })
  assert.deepEqual(menu['result-2'], { title: blocked, visible: true })
  await trigger('action', await select([1, 2]))
  await badge(multi, '=')
  await checkNotice(multi, [await msg('repeated', '2')])
  // Dispatch the actual screenshot command. A synthetic command does not grant
  // activeTab, so supply the pixels from the same disposable local page.
  const image = (await pages[1].screenshot({ type: 'jpeg' })).toString('base64')
  await worker.evaluate((data) => {
    const capture = chrome.tabs.captureVisibleTab
    chrome.tabs.captureVisibleTab = async () => {
      chrome.tabs.captureVisibleTab = capture
      return 'data:image/jpeg;base64,' + data
    }
  }, image)
  await trigger('saveScreenshot', multi)
  await badge(multi, '✓')
  await checkNotice(multi, [])
  assert.ok((await server.rpc('state')).items.find((item) => item.url === urls[1])?.cover)
  await trigger('action', multi, { changeSelection: other.id })
  await badge(multi, '!')
  assert.equal((await server.rpc('state')).items.length, before + 3)
  const picker = await open('saveWithTags', await select([1, 2, 4]))
  await picker.locator('#search').waitFor()
  assert(await picker.locator('#tags').evaluate((el) => document.activeElement === el))
  await picker.getByText(await msg('protectedTabs', '1'), { exact: true }).waitFor()
  assert(await picker.locator('#account').isHidden())
  assert(await picker.locator('#shortcuts').isHidden())
  assert(await picker.locator('#list').isHidden())
  assert.equal(
    await picker
      .locator('#tabs label')
      .evaluateAll((rows) => rows.some((row) => row.title.includes('token='))),
    false
  )
  assert.deepEqual(
    await picker.locator('#tabs label:has(:checked)').evaluateAll((rows) => rows.map((row) => row.title)),
    urls.slice(1, 3)
  )
  await picker.setViewportSize({ width: 360, height: 740 })
  await picker.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  assert(await picker.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await picker.locator('#search').fill('multi=other')
  await picker.locator('#toggle').check()
  await picker.screenshot({ path: path.join(result, 'extension-picker.png'), fullPage: true })
  await picker.keyboard.press('Meta+Enter')
  await picker
    .locator('#status')
    .filter({ hasText: await msg('added', '1') })
    .waitFor()
  assert.equal((await server.rpc('state')).items.length, before + 4)
  await picker.close()
  urls[3] = server.base + '/?multi=fresh'
  await pages[3].goto(urls[3])
  const mixed = await select([3, 4])
  await trigger('action', mixed)
  await badge(mixed, '1/2')
  assert.equal(await title(mixed), (await msg('added', '1')) + '\n' + (await msg('protectedTabs', '1')))
  await checkNotice(mixed, [await msg('added', '1'), blocked])
  await pages[3].screenshot({ path: path.join(result, 'extension-partial.png') })
  assert.equal((await server.rpc('state')).items.length, before + 5)
  // The protected page and the extension's own settings cannot be sent in
  // a batch. Both reasons are available even without a server response.
  const protectedPage = await select([4])
  await worker.evaluate(
    async ({ id, options }) => {
      const tabs = await chrome.tabs.query({ currentWindow: true })
      const indexes = [tabs.find((t) => t.id === id).index, tabs.find((t) => t.url === options).index]
      await chrome.tabs.highlight({ tabs: indexes })
    },
    { id: protectedPage.id, options: page.url() }
  )
  await trigger('action', protectedPage)
  await badge(protectedPage, '!')
  await checkNotice(protectedPage, [blocked, await msg('unsupported', '1')])
  assert.equal((await server.rpc('state')).items.length, before + 5)
  // An explicit single-page save is still possible after a batch skipped it.
  const explicit = await select([4])
  await trigger('action', explicit)
  await badge(explicit, '✓')
  assert.ok((await server.rpc('state')).items.some((item) => item.url === urls[4]))
  // Server diagnostics can include private details. Keep them out of both
  // the original page and the toolbar, even when the response is unexpected.
  await worker.evaluate(() => {
    const fetch = self.fetch
    self.fetch = async (...args) => {
      if (!String(args[0]).endsWith('/api/capture')) return fetch(...args)
      self.fetch = fetch
      return Response.json({ error: 'private diagnostic' }, { status: 500 })
    }
  })
  await trigger('action', explicit)
  await badge(explicit, '!')
  await checkNotice(explicit, [await msg('notConfirmed')])
  assert.equal(await title(explicit), await msg('notConfirmed'))
  assert.equal(
    await worker.evaluate(async () => (await chrome.storage.local.get('lastError')).lastError),
    'private diagnostic'
  )
  // On sites where scripts are blocked, the original save and menu still work.
  await worker.evaluate(() => {
    const execute = chrome.scripting.executeScript
    chrome.scripting.executeScript = async () => {
      chrome.scripting.executeScript = execute
      throw Error('Restricted page')
    }
  })
  await trigger('action', await select([0]))
  await badge(first, '=')
  await checkNotice(first, [])
  assert.equal(await title(first), duplicate)
  assert.deepEqual(await worker.evaluate(() => self.resultMenu['result-1']), {
    title: duplicate,
    visible: true,
  })
  assert.equal(await worker.evaluate(() => self.resultMenu['result-2'].visible), false)
  assert.equal(
    await worker.evaluate(async () => (await chrome.storage.local.get('lastError')).lastError),
    undefined
  )
  const denied = await open('saveWithTags', await select([0, 1]), { deny: true })
  await denied.getByText(await msg('noTabPermission'), { exact: true }).waitFor()
  assert(await denied.locator('#list').evaluate((el) => document.activeElement === el))
  // The key handler closes the picker synchronously. Chromium can tear down
  // the target before acknowledging keydown. Require both the real key event
  // and a close, even in that order of delivery.
  await denied.evaluate(() => {
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.isTrusted && event.key === 'Escape') console.debug('picker received Escape')
      },
      { capture: true, once: true }
    )
  })
  await Promise.all([
    denied.waitForEvent('console', (m) => m.type() === 'debug' && m.text() === 'picker received Escape'),
    denied.waitForEvent('close'),
    denied.keyboard.down('Escape').catch((error) => {
      assert.match(error.message, /Target page, context or browser has been closed/)
    }),
  ])
  const requests = await worker.evaluate(() => self.access.requests)
  const single = await open('saveWithTags', await select([0]))
  await single.locator('#tags').waitFor()
  assert(await single.locator('#tags').evaluate((el) => el === document.activeElement))
  assert.equal(await worker.evaluate(() => self.access.requests), requests)
  await single.locator('#tags').fill('stay here')
  await single.evaluate(() => {
    chrome.permissions.request = async ({ permissions }) => permissions.join(',') === 'tabs'
  })
  await single.locator('#list').click()
  await single.locator('#search').waitFor()
  assert.equal(await single.locator('#tags').inputValue(), 'stay here')
  assert.equal(await single.locator('#tabs label:has(:checked)').getAttribute('title'), urls[0])
  await single.close()
  for (const i of [1, 2]) {
    urls[i] = server.base + '/?sharedTag=' + i
    await pages[i].goto(urls[i])
  }
  const both = await open('saveWithTags', await select([1, 2]))
  await both.locator('#tags').fill('Shared batch')
  await both.locator('#tags').press('Enter')
  await both.getByText(await msg('added', '2'), { exact: true }).waitFor()
  const state = await server.rpc('state')
  const tag = state.tags.find((t) => t.name === 'Shared batch')
  assert.ok(tag)
  for (const i of [1, 2]) {
    const item = state.items.find((t) => t.url === urls[i])
    assert(state.itemTags.some(([id, t]) => id === item.id && t === tag.id))
  }
  await both.close()
  await Promise.all(pages.map((p) => p.close()))
  await page.bringToFront()
}

export async function checkReconnect(ctx, page, server, msg) {
  const before = (await server.rpc('state')).items.length
  await page.locator('#list').click()
  await page.locator('#tabs input').first().check()
  await page.locator('#tags').fill('Do not cross libraries')
  const other = await start(await fresh())
  let settings
  try {
    await other.rpc('previews', { done: false })
    settings = await ctx.newPage()
    await settings.goto(page.url())
    await settings.locator('#unlink').click()
    await page.locator('#connect').waitFor()
    assert.equal(await page.locator('#tabs input').count(), 0)
    assert.equal(await page.locator('#tags').inputValue(), '')
    await settings.locator('#key').fill(other.base + '/#clip=' + other.clip)
    await settings.locator('#connect').click()
    await page.waitForFunction(
      (base) => document.getElementById('key').value.startsWith(base + '/#clip='),
      other.base
    )
    assert.ok(await page.locator('#send').isHidden())
    // A long-running action may still have the original destination even if
    // the picker is cleared. Neither a changed address nor a new key is OK.
    const errors = await page.evaluate(
      async (previous) => {
        const { sendCurrent } = await import('./bridge.js')
        const { cfg } = await chrome.storage.local.get('cfg')
        const results = []
        for (const expected of [
          { ...cfg, base: previous.base },
          { ...cfg, clip: previous.clip },
        ]) {
          try {
            await sendCurrent([{ url: 'https://demo.example.test/stale' }], expected)
            results.push('sent')
          } catch (e) {
            results.push(e.message)
          }
        }
        return results
      },
      { base: server.base, clip: server.clip }
    )
    assert.deepEqual(errors, Array(2).fill(await msg('connectionChanged')))
    assert.equal((await other.rpc('state')).items.length, 0)
    await page.locator('#list').click()
    await page.locator('#tabs input').first().check()
    await page.locator('#send').click()
    await page.getByText(await msg('added', '1'), { exact: true }).waitFor()
    assert.equal((await other.rpc('state')).items.length, 1)
    assert.deepEqual((await other.rpc('state')).tags, [])
    assert.equal((await server.rpc('state')).items.length, before)
    await page.locator('#unlink').click()
    await settings.locator('#connect').waitFor()
  } finally {
    await settings?.close()
    await other.stop()
  }
}

// The extension UI is real. Keep grants, the clipboard and server requests in this page only.
export async function checkServerAccess(ctx, settings, msg) {
  const page = await ctx.newPage()
  const base = 'https://library.example.test:8443'
  const value = base + '/#clip=' + randomBytes(32).toString('hex')
  try {
    await page.goto(settings.url())
    await page.bringToFront()
    const field = page.locator('#key')
    await field.waitFor()
    assert.equal(
      await page.evaluate((origin) => chrome.permissions.contains({ origins: [origin + '/*'] }), base),
      false
    )
    await page.evaluate(
      ({ base, value }) => {
        const expected = base + '/*'
        const valid = ({ origins }) => origins?.length === 1 && origins[0] === expected
        window.remote = { allow: false, access: false, requests: 0, verified: 0, removed: 0 }
        const state = window.remote
        chrome.permissions.request = async (permission) => {
          if (!valid(permission)) throw Error('Unexpected origin')
          state.requests++
          state.access = state.allow
          return state.access
        }
        chrome.permissions.contains = async (permission) => valid(permission) && state.access
        chrome.permissions.remove = async (permission) => {
          if (!valid(permission)) throw Error('Unexpected removal')
          state.removed++
          state.access = false
          return true
        }
        window.fetch = async (url, init) => {
          if (
            !state.access ||
            url !== base + '/api/capture' ||
            init.headers.Authorization !== 'Bearer ' + value.split('#clip=')[1] ||
            JSON.parse(init.body).op !== 'verify'
          )
            throw Error('Unexpected request')
          state.verified++
          return Response.json({ ok: true })
        }
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (text) => {
              window.copiedFull = text === value
            },
          },
        })
      },
      { base, value }
    )
    await field.fill(value)
    assert.equal(await field.getAttribute('type'), 'password')
    assert.equal(await page.locator('#accessHelp').innerText(), await msg('serverAccess', base))
    assert.equal(await page.evaluate(() => window.remote.requests), 0)
    await page.locator('#connect').click()
    await page.getByText(await msg('accessDeclined'), { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.remote.verified), 0)
    assert.equal(await page.evaluate(async () => !!(await chrome.storage.local.get('cfg')).cfg), false)
    await page.evaluate(() => {
      window.remote.allow = true
    })
    await page.locator('#connect').click()
    await page.locator('#unlink').waitFor()
    assert.equal(await field.inputValue(), base + '/#clip=••••••••')
    await page.locator('#copy').click()
    await page.getByText(await msg('copied'), { exact: true }).waitFor()
    assert(await page.evaluate(() => window.copiedFull))
    await page.locator('#reveal').click()
    assert.ok((await field.inputValue()) === value)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    assert.equal(await field.inputValue(), base + '/#clip=••••••••')
    await page.evaluate(() => {
      window.remote.access = false
      chrome.permissions.onRemoved.dispatch({ origins: ['https://library.example.test:8443/*'] })
    })
    await page.locator('#grant').waitFor()
    assert.equal(
      await page.evaluate(async () => {
        const { send } = await import('./bridge.js')
        return send([{ url: 'https://demo.example.test/blocked' }]).catch((e) => e.message)
      }),
      await msg('noServerPermission')
    )
    await page.locator('#grant').click()
    await page.getByText(await msg('connected'), { exact: true }).waitFor()
    await page.locator('#unlink').click()
    await page.getByText(await msg('disconnected'), { exact: true }).waitFor()
    await page.waitForFunction(() => window.remote.removed === 1)
    assert.deepEqual(await page.evaluate(() => window.remote), {
      allow: true,
      access: false,
      requests: 3,
      verified: 2,
      removed: 1,
    })
  } finally {
    await page.close()
    await settings.bringToFront()
    await settings.locator('#connect').waitFor()
  }
}

export async function checkPairing(page, msg) {
  const port = await freePort()
  const clip = randomBytes(32).toString('hex')
  let approved = false,
    wrongKey = false,
    captures = 0,
    requests = 0
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.origin, new URL(page.url()).protocol + '//' + new URL(page.url()).hostname)
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/capture') {
      captures++
      assert.equal(req.headers.authorization, 'Bearer ' + clip)
      res.end(JSON.stringify(body.op === 'verify' ? { ok: true } : { count: 1, repeated: 0 }))
      return
    }
    assert.equal(req.headers.authorization, undefined)
    if (req.url === '/api/extension/pair') {
      requests++
      const code = body.code
      assert.match(code, /^\d{6}$/)
      const expected = await msg('confirmPair', code)
      assert.equal(await page.locator('#connection').innerText(), expected)
      if (!approved) res.statusCode = 403
      res.end(JSON.stringify(approved ? { clip } : {}))
      return
    }
    assert.equal(req.url, '/api/extension/probe')
    assert.deepEqual(Object.keys(body), ['nonce'])
    assert.match(body.nonce, /^[0-9a-f]{64}$/)
    const proof = createHmac('sha256', wrongKey ? 'different' : clip)
      .update(body.nonce)
      .digest()
    res.end(JSON.stringify({ proof: [...proof] }))
  })
  const start = () => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const stop = () => new Promise((resolve) => server.close(resolve))
  const status = async (id) =>
    page
      .locator('#connection')
      .filter({ hasText: await msg(id) })
      .waitFor()
  const capture = () =>
    page.evaluate(async () => {
      const { send } = await import('./bridge.js')
      return send([{ url: 'https://demo.example.test/example' }]).catch((e) => e.message)
    })
  await page.bringToFront()
  await start()
  try {
    assert.equal(await page.locator('#key').inputValue(), 'http://127.0.0.1:37841')
    await page.locator('#key').fill('http://127.0.0.1:' + port)
    await page.locator('#connect').click()
    await status('pairDeclined')
    assert.equal(captures, 0)
    approved = true
    await page.locator('#connect').click()
    await status('connected')
    assert.equal(captures, 1)
    await stop()
    await status('unavailable')
    assert.equal(await capture(), await msg('unavailable'))
    wrongKey = true
    await start()
    await status('invalidKey')
    assert.equal(await capture(), await msg('invalidKey'))
    assert.equal(captures, 1)
    wrongKey = false
    await status('connected')
    assert.deepEqual(await capture(), { count: 1, repeated: 0 })
    assert.equal(captures, 2)
    assert.equal(requests, 2)
    await page.locator('#unlink').click()
  } finally {
    if (server.listening) await stop()
  }
}

export async function checkLocales(ext) {
  const locales = ['de', 'en', 'es', 'fr', 'ja', 'pt_BR', 'ru', 'zh_CN']
  const all = await Promise.all(
    locales.map(async (locale) =>
      JSON.parse(await fs.readFile(path.join(ext, '_locales', locale, 'messages.json'), 'utf8'))
    )
  )
  const manifest = JSON.parse(await fs.readFile(path.join(ext, 'manifest.json'), 'utf8'))
  assert.equal(manifest.default_locale, 'en')
  assert.deepEqual(
    Object.values(manifest.commands).map((c) => c.suggested_key.default),
    [...'HJKL'].map((key) => 'Alt+Shift+' + key)
  )
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*', 'http://localhost/*'])
  assert(!manifest.content_scripts)
  const keys = Object.keys(all[0]).sort()
  const sources = await Promise.all(
    [
      'manifest.json',
      'options.html',
      'options.js',
      'bridge.js',
      'background.js',
      'feedback.js',
      'video.js',
    ].map((name) => fs.readFile(path.join(ext, name), 'utf8'))
  )
  for (const key of keys) {
    assert(
      sources.some(
        (s) =>
          s.includes("'" + key + "'") || s.includes('="' + key + '"') || s.includes('__MSG_' + key + '__')
      ),
      'Unused extension translation ' + key
    )
  }
  for (const [i, locale] of locales.entries()) {
    const data = all[i]
    assert.deepEqual(Object.keys(data).sort(), keys, locale)
    assert(data.description.message.length <= 132)
    for (const key of keys) {
      const entry = data[key]
      assert(entry.message.trim(), key)
      if (locale !== 'ru') assert(!/[а-яё]/i.test(entry.message), locale + ' ' + key)
      assert.deepEqual(entry.placeholders, all[0][key].placeholders, key)
      const seen = [...entry.message.matchAll(/\$(\w+)\$/g)].map((m) => m[1]).sort()
      assert.deepEqual(seen, Object.keys(entry.placeholders ?? {}).sort(), locale + ' ' + key)
    }
  }
}

export async function checkOptions(ctx, page, worker, msg) {
  assert.equal(await page.title(), await msg('title'))
  assert.equal(
    await page.locator('html').getAttribute('lang'),
    await worker.evaluate(() => chrome.i18n.getUILanguage())
  )
  const commands = await worker.evaluate(() => chrome.commands.getAll())
  const expected = new Set(['_execute_action', 'saveWithTags', 'saveScreenshot', 'saveTimestamp'])
  assert.deepEqual(
    await page.locator('[data-command]').evaluateAll((els) => els.map((el) => el.dataset.command)),
    [...expected]
  )
  assert.deepEqual(new Set(commands.map((c) => c.name)), expected)
  const unassigned = await msg('unassigned')
  for (const c of commands) {
    const row = page.locator('[data-command="' + c.name + '"]')
    await row.waitFor()
    assert.equal(await row.innerText(), c.shortcut || unassigned)
  }
  // Remap in this test's disposable Chromium profile. Only returning focus is
  // simulated because headless Chromium treats every tab as focused.
  const moment = commands.find((c) => c.name === 'saveTimestamp')
  assert.equal(moment.description, await msg('moment'))
  const opened = ctx.waitForEvent('page')
  await page.locator('#customize').click()
  const settings = await opened
  await settings.waitForURL('chrome://extensions/shortcuts')
  await settings.getByRole('button', { name: moment.description }).click()
  await settings.keyboard.press('Alt+Shift+g')
  const remapped = await page.waitForFunction(async (before) => {
    const { shortcut } = (await chrome.commands.getAll()).find((c) => c.name === 'saveTimestamp')
    return shortcut && shortcut !== before ? shortcut : null
  }, moment.shortcut)
  await settings.close()
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForFunction(
    (value) => document.querySelector('[data-command="saveTimestamp"]').textContent === value,
    await remapped.jsonValue()
  )
  for (const width of [320, 375, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Options overflow at ' + width
    )
  }
}

// A tiny real WebM from Playwright's own video recorder. No media downloads or checked-in clips.
async function createMovie(root) {
  const browser = await chromium.launch({ channel: 'chromium' })
  try {
    const size = { width: 200, height: 136 }
    const page = await browser.newPage({ viewport: size, recordVideo: { dir: root, size } })
    const video = page.video()
    await page.setContent('<body style="background:#3c8559;color:white">Polka</body>')
    await wait(2100)
    await page.setContent('<body style="background:#66aa90">Video test</body>')
    await wait(220)
    await page.close()
    return await fs.readFile(await video.path())
  } finally {
    await browser.close()
  }
}

export async function checkVideo(ctx, page, worker, server) {
  const before = (await server.rpc('state')).items.length
  const yt = 'https://www.youtube.com/watch?v=AbCde123_45'
  for (const url of [
    yt + '&start=2&t=10#t=20',
    'https://youtu.be/AbCde123_45?si=public&list=PLdemo',
    'https://m.youtube.com/shorts/AbCde123_45',
    'https://www.youtube-nocookie.com/embed/AbCde123_45',
  ]) {
    assert.deepEqual(atTime(url, 90.99), { url: yt + '&t=90', label: '1:30' })
  }
  assert.deepEqual(atTime('https://vimeo.com/123456#t=8s', 3724.25), {
    url: 'https://vimeo.com/123456#t=1h2m4s',
    label: '1:02:04',
  })
  assert.equal(
    atTime('https://player.vimeo.com/video/123?quality=hd', 42).url,
    'https://player.vimeo.com/video/123?quality=hd#t=42s'
  )
  for (const url of [
    'https://youtube.com.invalid/watch?v=AbCde123_45',
    'https://example.org',
    'file:///demo.mp4',
    'https://vimeo.com/',
    'https://www.youtube.com/',
  ])
    assert.equal(atTime(url, 42), null)
  for (const value of [-1, Infinity, NaN, null]) assert.equal(atTime(yt, value), null)
  const asset = 'https://media.example.test/movie.webm'
  assert.equal(atTime(asset + '?quality=hd&h=720#t=18', 93, true).url, asset + '?quality=hd&h=720#t=93')
  for (const url of [
    asset + '?sig=%23synthetic',
    asset + '?X-Amz-Signature=synthetic',
    asset + '?X-Goog-Credential=synthetic',
    asset + '?download=1&%74oken=synthetic',
    asset + '?redirect=https%3A%2F%2Fdemo.test%2F%3Fsig%3Dsynthetic',
    asset + '?next=%2523clip%253Dsynthetic',
    asset + '#access_token=synthetic',
    yt + '&api_key=synthetic',
    'https://vimeo.com/123/hidden',
    'https://player.vimeo.com/video/123?h=hidden',
  ])
    assert.equal(atTime(url, 42, true), null, 'Never save a private video link')
  const body = await createMovie(server.root)
  const movie = server.base + '/demo.webm'
  await ctx.route(movie, async (route) => {
    const from = Number(/^bytes=(\d+)/.exec(route.request().headers().range)?.[1] ?? 0)
    await route.fulfill({
      status: 206,
      contentType: 'video/webm',
      body: body.subarray(from),
      headers: {
        'accept-ranges': 'bytes',
        'content-range': 'bytes ' + from + '-' + (body.length - 1) + '/' + body.length,
      },
    })
  })
  const tab = await ctx.newPage()
  const capture = async () => {
    const [active] = await worker.evaluate(() => chrome.tabs.query({ active: true, currentWindow: true }))
    return page.evaluate(async (active) => {
      const { videoEntry } = await import('./video.js')
      const { send } = await import('./bridge.js')
      const entry = await videoEntry(active)
      return { entry, reply: await send([entry]) }
    }, active)
  }
  await tab.goto(movie)
  await tab.bringToFront()
  await tab.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
  await tab.evaluate(() => {
    const video = document.querySelector('video')
    video.pause()
    video.currentTime = 1.6
    document.title = 'The Secret: A video tutorial'
  })
  const { entry, reply } = await capture()
  assert.equal(entry.url, movie + '#t=1')
  assert.match(entry.title, /^0:01 · /)
  assert.deepEqual(reply, { count: 1, repeated: 0 })
  assert.deepEqual((await capture()).reply, { count: 0, repeated: 1 })
  await tab.evaluate(() => {
    document.querySelector('video').currentTime = 2.1
  })
  await worker.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true })
    chrome.commands.onCommand.dispatch('saveTimestamp', active)
  })
  for (let i = 0; i < 80; i++) {
    if ((await server.rpc('state')).items.some((item) => item.url === movie + '#t=2')) break
    await wait(50)
  }
  const moments = (await server.rpc('state')).items.filter((i) => i.url.startsWith(movie))
  assert.deepEqual(
    moments.map((i) => i.url),
    [movie + '#t=2', movie + '#t=1']
  )
  // Private access details must not reach the library or appear in an error.
  const privacy = await worker.evaluate(() => chrome.i18n.getMessage('privateVideo'))
  const secret = 'a7'.repeat(32)
  const blocked = async () =>
    assert.rejects(capture, (e) => e.message.includes(privacy) && !e.message.includes(secret))
  await tab.goto(movie + '#%63lip%3D' + secret)
  await blocked()
  await tab.goto(movie)
  for (const title of ['Demo ' + secret, '100% done · ?%74oken%3Dsynthetic']) {
    await tab.evaluate((value) => {
      document.title = value
    }, title)
    await page.waitForFunction(
      async (value) => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.title === value,
      title
    )
    await blocked()
  }
  assert.equal((await server.rpc('state')).items.length, before + 2)
  // Exercise the same injected function against a local player and an ad.
  const player = server.base + '/player-test'
  await ctx.route(player, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<video width="220" height="140" src="' + movie + '"></video>',
    })
  )
  await tab.goto(player)
  await tab.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
  await tab.evaluate(() => {
    document.querySelector('video').currentTime = 1.2
  })
  const request = { expected: tab.url(), kind: 'youtube' }
  assert.equal(Math.floor((await tab.evaluate(readTime, request)).time), 1)
  await tab.evaluate(() => document.body.classList.add('ad-interrupting'))
  assert.equal((await tab.evaluate(readTime, request)).error, 'waitForAd')
  assert.equal((await tab.evaluate(readTime, { ...request, expected: movie })).error, 'changedPage')
  const unsupported = await worker.evaluate(() => chrome.i18n.getMessage('unsupportedVideo'))
  await assert.rejects(capture, (e) => e.message.includes(unsupported))
  // Serve a synthetic cross-origin Vimeo player locally. No Vimeo resources are fetched.
  await ctx.route('https://player.vimeo.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<script>onmessage=e=>{ if(e.data.method==="getCurrentTime") e.source.postMessage({method:e.data.method, value:42.25},e.origin) }</script>',
    })
  )
  await tab.setContent('<iframe src="https://player.vimeo.com/video/123"></iframe>')
  assert.equal((await tab.evaluate(readTime, { ...request, kind: 'vimeo', id: '123' })).time, 42.25)
  assert.equal((await server.rpc('state')).items.length, before + 2)
  await tab.close()
  await page.bringToFront()
  console.log(
    'VIDEO PASS · local WebM, two saved positions, duplicate, private links and titles, unsupported page, YouTube, Vimeo and ad guard'
  )
}
