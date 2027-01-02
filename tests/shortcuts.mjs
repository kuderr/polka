// Isolated browser profile, test server and mock native bridge. No system
// registrations, physical clipboard or operating system key events are used.
import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, result, start } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const context = await browser.newContext({
  locale: 'ru-RU',
  reducedMotion: 'reduce',
  viewport: { width: 1250, height: 840 },
  hasTouch: true,
})
const errors = []
context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
const page = await context.newPage()
context.setDefaultTimeout(7500)
await context.addInitScript(() => {
  if (location.origin === 'null') return // the second tab starts at about:blank
  localStorage.setItem('polka.language', 'ru')
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        window.copied = text
      },
    },
  })
})
const dialog = page.getByRole('dialog')
const button = (name, root = dialog) => root.getByRole('button', { name, exact: true })
const row = (id, root = dialog) => root.locator('[data-shortcut="' + id + '"]')
const press = (s) => page.keyboard.press(s)
const record = async (id, p = page) => {
  const item = row(id, p)
  await item.locator('.shortcut-record').click()
  await item.locator('[aria-pressed=true]').first().waitFor()
}
const set = async (id, stroke, p = page) => {
  await record(id, p)
  await p.keyboard.press(stroke)
  await row(id, p).locator('.shortcut-record[aria-pressed=false]').waitFor()
}
const settings = async () => {
  await press('ControlOrMeta+,')
  await button('Горячие клавиши').click()
  await row('search').waitFor()
}
const close = async () => {
  await press('Escape')
  await dialog.waitFor({ state: 'hidden' })
}
const prefs = async () => page.evaluate(() => JSON.parse(localStorage.getItem('polka.shortcuts') || '{}'))
const fits = async () => {
  const overflow = await page.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll(
        '.settings,.settings-page,.shortcut-item,.shortcut-record,.shortcut-line,.shortcut-record kbd,.shortcut-touch,.shortcut-static div'
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className || el.tagName)
  )
  assert.deepEqual(overflow, [])
}
const shot = async (name) => page.screenshot({ path: path.join(result, 'shortcuts-' + name + '.png') })
try {
  await db.rpc('previews', { done: false })
  await db.rpc('add', {
    items: [
      { title: 'Проверка', body: 'Не копировать эту строку' },
      { title: 'Второй', body: 'B' },
    ],
  })
  await page.goto(db.url)
  await button('Проверка', page).waitFor()
  await settings()
  await fits()
  await shot('desktop')
  // Recording the toggle must not dismiss its own editor. Remapping it
  // replaces both directions, including after focus moves to a control.
  await set('settings', 'ControlOrMeta+,')
  await set('settings', 'ControlOrMeta+Shift+,')
  await press('ControlOrMeta+,')
  await row('settings').waitFor()
  await press('ControlOrMeta+Shift+,')
  await dialog.waitFor({ state: 'detached' })
  await press('ControlOrMeta+Shift+,')
  await button('Горячие клавиши').click()
  await row('settings').locator('.shortcut-reset').click()
  assert.deepEqual(await prefs(), {})
  await record('add')
  await press('ControlOrMeta+k')
  await row('add').getByRole('alert').getByText(/Найти/).waitFor()
  await press('Escape')
  await dialog.waitFor()
  assert.deepEqual(await prefs(), {})
  await record('sidebar')
  await press('Alt+Shift+h')
  await row('sidebar').getByRole('alert').waitFor()
  await press('Tab')
  await row('sidebar').locator('[aria-pressed=false]').waitFor()
  assert.deepEqual(await prefs(), {})
  const mirror = await context.newPage()
  await mirror.goto(db.base)
  await button('Проверка', mirror).waitFor()
  await set('search', 'Shift+k')
  await set('add', 'Shift+j')
  await mirror.locator('.add-btn[title$="Shift + J"]').waitFor()
  // An existing window adopts the key without reopening. The physical K key
  // still invokes search on a Cyrillic keyboard.
  await mirror.evaluate(() =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyK', key: 'Л', shiftKey: true, bubbles: true })
    )
  )
  await mirror.locator('.quick-search input').waitFor()
  await mirror.close()
  await record('note')
  await row('note').locator('.shortcut-record').dispatchEvent('keydown', { key: 'й', code: 'KeyQ' })
  await row('note').locator('[aria-pressed=false]').waitFor()
  await record('save')
  await press('ControlOrMeta+Delete')
  await row('save').getByRole('alert').waitFor()
  await press('Escape')
  await set('save', 'ControlOrMeta+Shift+Enter')
  await set('sidebar', 'Backspace')
  assert.equal((await prefs()).sidebar, '')
  await row('sidebar').locator('.shortcut-reset').click()
  assert.deepEqual(await prefs(), {
    add: 'Shift+KeyJ',
    search: 'Shift+KeyK',
    save: 'Mod+Shift+Enter',
    note: 'KeyQ',
  })
  await close()
  await page.reload()
  await button('Проверка', page).waitFor()
  await page.evaluate(() =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyJ', shiftKey: true, isComposing: true, bubbles: true })
    )
  )
  await press('Shift+n')
  assert(!(await dialog.isVisible()))
  await press('Shift+k')
  const search = page.locator('.quick-search input')
  await search.waitFor()
  await press('Shift+j')
  assert.equal((await search.inputValue()).toUpperCase(), 'J')
  assert(!(await dialog.isVisible()))
  await press('Escape')
  await search.waitFor({ state: 'hidden' })
  await press('Shift+j')
  const text = dialog.locator('textarea')
  await text.fill('Готово')
  await text.press('ControlOrMeta+Enter')
  assert(await dialog.isVisible())
  await text.press('ControlOrMeta+Shift+Enter')
  await dialog.waitFor({ state: 'hidden' })
  await button('Готово', page).waitFor()
  await press('ControlOrMeta+a')
  await page.locator('.selection').waitFor()
  await press('Shift+m')
  await page.waitForFunction(() => window.copied?.includes('Проверка'))
  assert.equal(await page.evaluate(() => window.copied), '- Готово\n- Второй\n- Проверка')
  await press('Escape')
  await press('Shift+l')
  await page.locator('.list-head').waitFor()
  await press('Shift+b')
  const tool = button('Стикер', page)
  await tool.waitFor()
  await press('n')
  assert.equal(await tool.getAttribute('aria-pressed'), 'false')
  await press('q')
  assert.equal(await tool.getAttribute('aria-pressed'), 'true')
  await press('Escape')
  await press('Shift+g')
  await button('Проверка', page).waitFor()
  await settings()
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const width of [320, 360, 390, 680, 681, 930, 1280]) {
    await page.setViewportSize({ width, height: 765 })
    await page.waitForTimeout(70)
    await fits()
    if (width === 360) {
      await row('add').locator('button').first().tap()
      const touch = row('add').locator('.shortcut-touch')
      await touch.waitFor()
      await fits()
      for (const toast of await page.locator('[data-sonner-toast][data-visible="true"]').all()) {
        const rect = await toast.boundingBox()
        if (rect) assert.ok(rect.x >= -1 && rect.x + rect.width <= width + 1, 'Toast outside viewport')
      }
      await shot('touch')
      await button('Shift', touch).tap()
      const keyPicker = touch.getByRole('combobox', { name: 'Клавиша' })
      await keyPicker.tap()
      const options = page.locator('[data-touch-keys]')
      await options.waitFor()
      await press('Escape')
      await options.waitFor({ state: 'hidden' })
      await keyPicker.tap()
      await options.getByRole('option', { name: 'W', exact: true }).tap()
      await touch.waitFor({ state: 'hidden' })
      assert.equal((await prefs()).add, 'Shift+KeyW')
    }
  }
  await button('Сбросить все').click()
  await button('Отмена').click()
  assert.equal((await prefs()).add, 'Shift+KeyW')
  await button('Сбросить все').click()
  await button('Сбросить').click()
  assert.deepEqual(await prefs(), {})
  await close()
  await press('Shift+n')
  await text.waitFor()
  await close()

  // User assignments for J and F stay active across edits to other settings.
  const custom = { search: 'KeyJ', note: 'KeyF', gallery: '' }
  await page.evaluate((map) => localStorage.setItem('polka.shortcuts', JSON.stringify(map)), custom)
  await page.reload()
  await button('Проверка', page).waitFor()
  await press('j')
  await search.waitFor()
  for (const stroke of ['j', 'k', 'x', 'g', 'm', 'i', 'Shift+t', 'Shift+u']) await press(stroke)
  assert.equal((await search.inputValue()).toLowerCase(), 'jkxgmitu')
  assert(!(await dialog.isVisible()))
  await press('Escape')
  await search.waitFor({ state: 'hidden' })
  await settings()
  for (const id of ['nextItem', 'boardFocus', 'gallery']) {
    assert.equal(await row(id).locator('kbd').textContent(), 'Не назначено')
  }
  await row('nextItem').locator('.shortcut-reset').click()
  await row('nextItem').getByRole('alert').getByText(/Найти/).waitFor()
  assert.deepEqual(await prefs(), custom)
  await record('nextItem')
  const recorder = row('nextItem').locator('.shortcut-record')
  await recorder.dispatchEvent('keydown', { key: 'Process', code: 'KeyY', isComposing: true })
  await recorder.dispatchEvent('keydown', { key: 'Dead', code: 'KeyY' })
  assert.equal(await recorder.getAttribute('aria-pressed'), 'true')
  await press('Shift+p')
  await row('nextItem').locator('[aria-pressed=false]').waitFor()
  assert.deepEqual(await prefs(), { ...custom, nextItem: 'Shift+KeyP', boardFocus: '' })
  await close()
  await page.reload()
  await button('Проверка', page).waitFor()
  await settings()
  assert.equal(await row('nextItem').locator('kbd').textContent(), 'Shift + P')
  assert.equal(await row('note').locator('kbd').textContent(), 'F')
  await button('Сбросить все').click()
  await button('Сбросить').click()
  assert.deepEqual(await prefs(), {})
  await close()

  // Simulate an OS reservation failure while keeping the previous key active.
  const host = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  host.setDefaultTimeout(7000)
  host.on('pageerror', (e) => errors.push(e.message))
  await host.addInitScript(
    ({ base, key }) => {
      localStorage.setItem('polka.language', 'ru')
      window.isTauri = true
      const platform = sessionStorage.getItem('test-platform')
      if (platform) Object.defineProperty(navigator, 'platform', { value: platform })
      const bindings = new Set()
      const callbacks = new Map()
      window.quickCount = 0
      window.trigger = (key, state = 'Pressed') => callbacks.get(key).onmessage({ state })
      window.registered = () => Array.from(bindings)
      const handlers = []
      window.closedWindows = 0
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: (handler) => handlers.push(handler) - 1,
        invoke: async (command, args) => {
          if (command === 'bootstrap') return { base, key }
          if (command === 'set_language') {
            window.tabKeys = args.tabs
            return
          }
          if (command === 'plugin:window|close') {
            window.closedWindows++
            return
          }
          if (command === 'quick') return ++window.quickCount
          if (command === 'plugin:event|listen') {
            if (args.event === 'polka-tab-command')
              window.tabMenu = (payload) => handlers[args.handler]({ payload })
            return 1
          }
          if (command === 'plugin:global-shortcut|unregister_all') return bindings.clear()
          if (command === 'plugin:global-shortcut|unregister') {
            if (window.failRemoval && args.shortcuts[0] === 'Alt+Shift+S') throw Error('OS unregister failed')
            return bindings.delete(args.shortcuts[0])
          }
          if (command === 'plugin:global-shortcut|register') {
            const name = args.shortcuts[0]
            if (name === 'Alt+Shift+X' || bindings.has(name)) throw Error('OS conflict')
            bindings.add(name)
            callbacks.set(name, args.handler)
            return
          }
          throw Error('Unexpected native call ' + command)
        },
      }
    },
    { base: db.base, key: db.key }
  )
  await host.goto(db.base)
  await button('Проверка', host).waitFor()
  // Exercise physical webview keys and the native menu bridge separately.
  // Synthetic DOM key events cannot close a real browser tab.
  const key = (code, flags = {}) =>
    host.evaluate(
      ({ code, flags }) =>
        document.activeElement.dispatchEvent(
          new KeyboardEvent('keydown', {
            code,
            key: code === 'KeyT' ? 'е' : 'ц',
            bubbles: true,
            cancelable: true,
            [/Mac/.test(navigator.platform) ? 'metaKey' : 'ctrlKey']: true,
            ...flags,
          })
        ),
      { code, flags }
    )
  const menu = (command) => host.evaluate((name) => window.tabMenu(name), command)
  const picker = host.getByRole('dialog', { name: 'Новая вкладка' })
  const shelfTabs = host.locator('.place-tabs')
  await host.waitForFunction(() => window.tabKeys?.[0] && window.tabMenu)
  assert.ok(await key('KeyT', { isComposing: true }))
  assert.ok(await key('KeyT', { repeat: true }))
  assert.equal(await picker.count(), 0)
  assert.ok(!(await key('KeyT')))
  await picker.waitFor()
  await key('KeyW')
  await picker.waitFor({ state: 'hidden' })
  await host.keyboard.press('ControlOrMeta+k')
  const activeSearch = host.locator('.quick-search input')
  await activeSearch.fill('Проверка')
  await key('KeyT')
  await picker.waitFor()
  await host.keyboard.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  await host.locator('.quick-search input:focus').waitFor()
  assert.equal(await activeSearch.inputValue(), 'Проверка')
  await host.keyboard.press('Escape')
  await activeSearch.waitFor({ state: 'hidden' })
  await menu('new')
  await picker.getByRole('option', { name: 'Входящие', exact: true }).click()
  await shelfTabs.waitFor()
  await key('KeyW', { repeat: true })
  await host.evaluate(() =>
    document.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  )
  await menu('close')
  await host.evaluate(() => document.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
  await button('Проверка', host).click()
  await button('Изменить', host).click()
  const draft = host.getByRole('dialog').locator('textarea')
  await draft.fill('Сохранить мою правку')
  await menu('close')
  await host.getByText('Отменить правки?').waitFor()
  assert.equal(await draft.inputValue(), 'Сохранить мою правку')
  await button('Да, закрыть', host).click()
  await shelfTabs.waitFor()
  await key('KeyW')
  await shelfTabs.waitFor({ state: 'hidden' })
  await key('KeyT', { shiftKey: true })
  await shelfTabs.waitFor()
  await menu('close')
  await shelfTabs.waitFor({ state: 'hidden' })
  await menu('restore')
  await shelfTabs.waitFor()
  assert.equal(await host.evaluate(() => window.closedWindows), 0)
  await menu('close')
  await shelfTabs.waitFor({ state: 'hidden' })
  await key('KeyW')
  await host.waitForFunction(() => window.closedWindows === 1)
  await host.evaluate(() =>
    localStorage.setItem('polka.shortcuts', JSON.stringify({ search: 'Mod+KeyT', newTab: 'Shift+KeyY' }))
  )
  await host.reload()
  await button('Проверка', host).waitFor()
  await host.waitForFunction(() => window.tabKeys?.[0] === false)
  await key('KeyT')
  await host.locator('.quick-search input').waitFor()
  await host.keyboard.press('Escape')
  await host.keyboard.press('Shift+y')
  await picker.waitFor()
  await menu('close')
  await picker.waitFor({ state: 'hidden' })
  await host.keyboard.press('ControlOrMeta+,')
  await button('Горячие клавиши', host).click()
  await host.waitForFunction(() => window.registered().length === 1)
  await set('quick', 'Alt+Shift+s', host)
  await host.waitForFunction(() => localStorage.getItem('polka.shortcut') === 'Alt+Shift+S')
  assert.equal(
    await host.evaluate(() => {
      window.trigger('CommandOrControl+Shift+Space') // stale callback
      window.trigger('Alt+Shift+S', 'Released')
      window.trigger('Alt+Shift+S')
      return window.quickCount
    }),
    1
  )
  // The recorder owns tab chords from AppKit and physical keys.
  await record('add', host)
  if (await host.evaluate(() => /Mac/.test(navigator.platform))) await menu('close')
  else await key('KeyW')
  await row('add', host)
    .getByRole('alert')
    .getByText(/занято браузером или системой/)
    .waitFor()
  await key('KeyT')
  await row('add', host).getByRole('alert').getByText(/Найти/).waitFor()
  // A registered OS chord should also report a conflict in the recorder
  // without opening the quick capture window.
  await host.evaluate(() => window.trigger('Alt+Shift+S'))
  await row('add', host)
    .getByRole('alert')
    .getByText(/Быстрый ввод/)
    .waitFor()
  assert.equal(await host.evaluate(() => window.quickCount), 1)
  await host.keyboard.press('Escape')
  await host.reload()
  await button('Проверка', host).waitFor()
  await host.waitForFunction(() => window.registered()[0] === 'Alt+Shift+S')
  await host.keyboard.press('ControlOrMeta+,')
  await button('Горячие клавиши', host).click()
  await set('quick', 'Alt+Shift+x', host)
  await row('quick', host).getByRole('alert').waitFor()
  assert.deepEqual(await host.evaluate(() => window.registered()), ['Alt+Shift+S'])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.shortcut')), 'Alt+Shift+S')
  await host.evaluate(() => {
    window.failRemoval = true
  })
  await set('quick', 'Alt+Shift+y', host)
  await row('quick', host).getByRole('alert').waitFor()
  assert.deepEqual(await host.evaluate(() => window.registered()), ['Alt+Shift+S'])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.shortcut')), 'Alt+Shift+S')
  await host.evaluate(() => {
    window.failRemoval = false
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'polka.shortcut' && value === 'Alt+Shift+G')
        throw new DOMException('Storage full', 'QuotaExceededError')
      return setItem.call(this, key, value)
    }
  })
  await set('quick', 'Alt+Shift+g', host)
  await row('quick', host)
    .getByRole('alert')
    .getByText(/Не удалось сохранить сочетание/)
    .waitFor()
  assert.deepEqual(await host.evaluate(() => window.registered()), ['Alt+Shift+S'])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.shortcut')), 'Alt+Shift+S')
  await button('Выключен', host).click()
  await host.waitForFunction(() => window.registered().length === 0)
  await host.locator('.key-presets button').first().click()
  await host.waitForFunction(() => window.registered()[0] === 'CommandOrControl+Shift+Space')
  await host.keyboard.press('Escape')
  await host.getByRole('dialog').waitFor({ state: 'hidden' })
  // Simulate the modifier mapping without touching system shortcuts.
  const { id: board } = await db.rpc('saveBoard', {
    scope: 0,
    name: 'Этюды',
    scene: {
      nodes: [{ id: 'idea', kind: 'note', text: 'Туман', x: 0, y: 0, w: 240, h: 150, tone: 'mint' }],
      edges: [],
    },
  })
  for (const platform of ['Win32', 'Linux x86_64']) {
    await host.evaluate((platform) => {
      sessionStorage.setItem('test-platform', platform)
      localStorage.removeItem('polka.shortcuts')
    }, platform)
    await host.reload()
    await button('Проверка', host).waitFor()
    await host.waitForFunction(() => window.tabKeys?.[0] && window.tabMenu)
    await key('KeyT')
    await picker.getByRole('option', { name: 'Входящие', exact: true }).click()
    await shelfTabs.waitFor()
    await key('KeyW')
    await shelfTabs.waitFor({ state: 'hidden' })
    await key('KeyT', { shiftKey: true })
    await shelfTabs.waitFor()
    await key('KeyW')
    await shelfTabs.waitFor({ state: 'hidden' })
    // Board search and inline editing stop key propagation to protect typed
    // text. The desktop still owns tab chords in both fields.
    await key('KeyT')
    await picker.getByRole('option', { name: 'Этюды' }).click()
    const sticky = host.locator('.react-flow__node[data-id=idea]')
    await sticky.waitFor()
    await host.keyboard.press('Control+f')
    const find = host.locator('.board-find input')
    await find.fill('Туман')
    assert.ok(await key('KeyT', { isComposing: true }))
    assert.ok(!(await key('KeyT')))
    await picker.waitFor()
    await host.keyboard.press('Escape')
    await picker.waitFor({ state: 'hidden' })
    await find.press('Escape')
    await sticky.dblclick()
    const editor = host.getByLabel('Текст на доске')
    await editor.fill('Туман · ' + platform)
    assert.ok(await key('KeyW', { isComposing: true }))
    assert.ok(!(await key('KeyW')))
    await shelfTabs.waitFor({ state: 'hidden' })
    assert.equal((await db.rpc('board', { id: board })).scene.nodes[0].text, 'Туман · ' + platform)
    assert.equal(await host.evaluate(() => window.closedWindows), 0)
  }
  await host.route('**/api/rpc', (route) =>
    route.request().postDataJSON().op === 'state'
      ? route.fulfill({ status: 403, json: { error: 'No access' } })
      : route.continue()
  )
  await host.evaluate(() => window.dispatchEvent(new Event('focus')))
  await host.locator('.place-new').waitFor({ state: 'hidden' })
  await menu('close')
  await host.waitForFunction(() => window.closedWindows === 1)
  await host.close()
  assert.deepEqual(errors, [])
  console.log(
    'SHORTCUTS PASS · keyboard, touch, conflicts, layouts, tabs, IME, Markdown, board, editor, reload, reset and simulated native rollback'
  )
} catch (error) {
  console.error(errors)
  await shot('error')
  throw error
} finally {
  await browser.close()
  await db.stop()
}
