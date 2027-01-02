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
const group = (name, root = dialog) => root.locator('[data-shortcut-group="' + name + '"] > summary')
const record = async (id, p = page) => {
  const item = row(id, p)
  const folded = p.locator('details:not([open]):has([data-shortcut="' + id + '"]) > summary')
  if (await folded.count()) await folded.click()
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
  await group('navigation').waitFor()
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
        '.settings,.settings-page,.shortcut-groups summary,.shortcut-item,.shortcut-record,.shortcut-line,.shortcut-record kbd,.shortcut-touch,.shortcut-static div'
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
  assert.equal(await row('quickPreview').count(), 0)
  assert.equal(
    await dialog
      .locator('.shortcut-static div')
      .filter({ hasText: 'Сведения в карточке' })
      .locator('kbd')
      .textContent(),
    'I'
  )
  assert.equal(await row('reference').count(), 0)
  assert.equal(await dialog.getByText('Перейти к вкладке по номеру').count(), 0)
  await shot('desktop')
  assert.equal(await dialog.locator('.shortcut-record:visible').count(), 0)
  const groups = dialog.locator('.shortcut-groups details')
  assert.deepEqual(await groups.evaluateAll((nodes) => nodes.map((n) => n.dataset.shortcutGroup)), [
    'navigation',
    'shelf',
    'card',
    'shared',
    'board',
    'extension',
  ])
  await group('navigation').press('Enter')
  await row('search').waitFor()
  await group('board').press('Space')
  await row('note').waitFor()
  assert.equal(await groups.and(page.locator('[open]')).count(), 2)
  await group('board').press('Space')
  await row('note').waitFor({ state: 'hidden' })
  await group('board').and(dialog.locator(':focus')).waitFor()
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
  await group('navigation').click()
  await row('settings').locator('.shortcut-reset').click()
  assert.deepEqual(await prefs(), {})
  const zen = row('zenCard')
  assert.equal(await zen.locator('.shortcut-record span').textContent(), 'Карточка во весь экран')
  assert.equal(await zen.locator('kbd').textContent(), 'Z')
  await record('zenCard')
  await press('ControlOrMeta+z')
  assert.match(await zen.getByRole('alert').textContent(), /Отменить действие/)
  await press('Escape')
  await set('zenCard', 'Shift+z')
  assert.deepEqual(await prefs(), { zenCard: 'Shift+KeyZ' })
  await set('zenCard', 'Backspace')
  assert.deepEqual(await prefs(), { zenCard: '' })
  await zen.locator('.shortcut-reset').click()
  assert.equal(await zen.locator('kbd').textContent(), 'Z')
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
  await press('i')
  await row('note')
    .getByRole('alert')
    .getByText(/Открыть карточку/)
    .waitFor()
  await press('Escape')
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
  for (const summary of await groups.locator('summary').all()) await summary.tap()
  assert.equal(await groups.and(page.locator('[open]')).count(), 6)
  await dialog.getByText('Когда карточка в фокусе', { exact: false }).waitFor()
  await dialog.locator('[data-shortcut-group=shelf]').getByText('Вставить на полку').waitFor()
  await dialog.locator('[data-shortcut-group=board]').getByText('Пробел + мышь').waitFor()
  assert.equal(await dialog.locator('[data-shortcut-group=extension] dt:visible').count(), 4)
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
  await group('shelf').click()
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
      const params = new URLSearchParams(location.search)
      const platform = params.get('platform') || sessionStorage.getItem('test-platform')
      if (platform) Object.defineProperty(navigator, 'platform', { value: platform })
      window.checks = []
      window.availability = params.get('availability') || 'available'
      window.attempts = []
      window.blocked = params.get('blocked')
      const bindings = new Set()
      const callbacks = new Map()
      window.quickCount = 0
      window.referenceCount = 0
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
          if (command === 'reference') return ++window.referenceCount
          if (command === 'reference_shortcut') {
            window.checks.push(args?.key)
            if (window.availability === 'error') throw Error('Could not inspect keys')
            return window.availability
          }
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
            window.attempts.push(name)
            if (name === window.blocked || name === 'Alt+Shift+X' || bindings.has(name))
              throw Error('OS conflict')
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
  const tab = (digit) => shelfTabs.getByRole('tab', { includeHidden: true }).nth(digit - 1)
  const selectedTab = (digit) => tab(digit).and(host.locator('[aria-selected=true]')).waitFor()
  const view = (digit) => key('Digit' + digit, { ctrlKey: false, metaKey: false, altKey: true, key: '¡' })
  const selectedView = (name) =>
    button(name, host.locator('.view-toggle')).and(host.locator('[aria-pressed=true]')).waitFor()
  await host.waitForFunction(() => window.tabKeys?.[0] && window.tabMenu)
  assert.ok(await key('Digit1'))
  // Start off the first view, then verify both the visible button position
  // and the content it opens. The DOM order alone cannot detect CSS reordering.
  assert.ok(!(await view(3)))
  await selectedView('Список')
  for (const [digit, name, content] of [
    [1, 'Полка', '.mat-grid'],
    [2, 'Галерея', '.mat-gallery'],
    [3, 'Список', '.mat-list'],
    [4, 'Доска', '.board-frame'],
  ]) {
    await host.keyboard.press('Alt+' + digit)
    await selectedView(name)
    await host.locator(content).first().waitFor()
    const position = await host
      .locator('.view-toggle button:visible')
      .evaluateAll((buttons) =>
        buttons
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
          .findIndex((button) => button.getAttribute('aria-pressed') === 'true')
      )
    assert.equal(position + 1, digit, name)
  }
  await host.keyboard.press('Alt+1')
  await selectedView('Полка')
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
  await selectedTab(2)
  assert.match(await tab(1).getAttribute('title'), / · (⌘|Ctrl) \+ 1$/)
  assert.match(await tab(2).getAttribute('aria-keyshortcuts'), /^(Meta|Control)\+2 \1\+9$/)
  assert.ok(await key('Digit3'))
  assert.ok(await key('Digit1', { repeat: true }))
  assert.ok(await key('Digit1', { isComposing: true }))
  await key('KeyT')
  await picker.waitFor()
  assert.ok(await key('Digit1'))
  await menu('close')
  await picker.waitFor({ state: 'hidden' })
  await selectedTab(2)
  assert.ok(!(await key('Digit1', { key: '&' })))
  await selectedTab(1)
  await host.keyboard.press('ControlOrMeta+k')
  await activeSearch.fill('Проверка')
  assert.ok(await view(2))
  assert.ok(!(await key('Digit9')))
  await selectedTab(2)
  assert.ok(!(await key('Digit1')))
  await selectedTab(1)
  await activeSearch.waitFor()
  assert.equal(await activeSearch.inputValue(), 'Проверка')
  await host.keyboard.press('Escape')
  await activeSearch.waitFor({ state: 'hidden' })
  await selectedView('Полка')
  assert.ok(!(await key('Digit2')))
  await selectedTab(2)
  await key('KeyW', { repeat: true })
  await host.evaluate(() =>
    document.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  )
  assert.ok(await key('Digit1'))
  await menu('close')
  await host.evaluate(() => document.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })))
  await button('Проверка', host).click()
  await button('Изменить', host).click()
  const draft = host.getByRole('dialog').locator('textarea')
  await draft.fill('Сохранить мою правку')
  assert.ok(await key('Digit1'))
  assert.ok(await view(1))
  await selectedTab(2)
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
  const standard = 'CommandOrControl+Shift+Space'
  const reference = 'Alt+Shift+R'
  await host.waitForFunction(() => window.registered().length === 2)
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard, reference])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.referenceKey')), null)
  assert.match(await row('reference', host).locator('kbd').textContent(), /Shift \+ R/)
  // The earlier tab/search remap remains active through a reference key change.
  assert.equal(await button('Сбросить все', host).count(), 1)
  await set('reference', 'Backspace', host)
  await host.waitForFunction(() => window.registered().length === 1)
  assert.equal(await row('quick', host).isVisible(), true)
  assert.equal(await row('note', host).isVisible(), false)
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
  await key('Digit3')
  await row('add', host)
    .getByRole('alert')
    .getByText(/переключения вкладок/)
    .waitFor()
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
  await row('quick', host).getByRole('button', { name: 'Убрать сочетание · Быстрый ввод' }).click()
  await host.waitForFunction(() => window.registered().length === 0)
  await row('quick', host).locator('.shortcut-record:focus').waitFor()
  assert.equal(await row('quick', host).locator('kbd').textContent(), 'Не назначено')
  assert.equal(await row('quick', host).locator('.shortcut-clear').count(), 0)
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.shortcut')), '')
  await row('quick', host).locator('.shortcut-reset').click()
  await host.waitForFunction(() => window.registered()[0] === 'CommandOrControl+Shift+Space')
  assert.equal(await row('reference', host).locator('kbd').textContent(), 'Не назначено')
  await record('reference', host)
  await host.keyboard.press('Shift+q')
  await row('reference', host)
    .getByRole('alert')
    .getByText(/два модификатора/)
    .waitFor()
  await host.evaluate((key) => window.trigger(key), standard)
  await row('reference', host)
    .getByRole('alert')
    .getByText(/Быстрый ввод/)
    .waitFor()
  await host.keyboard.press('Escape')
  await set('reference', 'Alt+Shift+r', host)
  await host.waitForFunction(() => localStorage.getItem('polka.referenceKey') === 'Alt+Shift+R')
  await host.evaluate(() => {
    window.trigger('Alt+Shift+R')
    window.trigger('Alt+Shift+R')
    window.trigger('Alt+Shift+R', 'Released')
  })
  assert.equal(await host.evaluate(() => window.referenceCount), 1)
  await record('quick', host)
  await host.evaluate(() => {
    window.trigger('Alt+Shift+R')
    window.trigger('Alt+Shift+R', 'Released')
  })
  await row('quick', host)
    .getByRole('alert')
    .getByText(/Окно референса/)
    .waitFor()
  assert.equal(await host.evaluate(() => window.referenceCount), 1)
  await host.keyboard.press('Escape')
  await set('reference', 'Alt+Shift+x', host)
  await row('reference', host).getByRole('alert').waitFor()
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard, 'Alt+Shift+R'])
  await set('reference', 'Alt+Shift+u', host)
  await host.waitForFunction(() => localStorage.getItem('polka.referenceKey') === 'Alt+Shift+U')
  await host.evaluate(() => {
    window.trigger('Alt+Shift+R') // stale callback from the previous registration
    window.trigger('Alt+Shift+U')
    window.trigger('Alt+Shift+U', 'Released')
  })
  assert.equal(await host.evaluate(() => window.referenceCount), 2)
  await host.reload()
  await button('Проверка', host).waitFor()
  await host.waitForFunction(() => window.registered().length === 2)
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard, 'Alt+Shift+U'])
  await host.keyboard.press('ControlOrMeta+,')
  await button('Горячие клавиши', host).click()
  await set('reference', 'Backspace', host)
  await host.waitForFunction(() => window.registered().length === 1)
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard])
  await row('quick', host).getByRole('button', { name: 'Убрать сочетание · Быстрый ввод' }).click()
  await host.waitForFunction(() => window.registered().length === 0)
  await set('reference', 'ControlOrMeta+Shift+Space', host)
  await host.waitForFunction(
    () => localStorage.getItem('polka.referenceKey') === 'CommandOrControl+Shift+Space'
  )
  await host.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'polka.referenceKey' && value === 'Alt+Shift+R') {
        Storage.prototype.setItem = setItem
        throw new DOMException('Storage full', 'QuotaExceededError')
      }
      return setItem.call(this, key, value)
    }
  })
  await button('Сбросить все', host).click()
  await button('Сбросить', host).click()
  await row('quick', host)
    .getByRole('alert')
    .getByText(/Не удалось сохранить сочетание/)
    .waitFor()
  assert.deepEqual(
    await host.evaluate(() => [
      localStorage.getItem('polka.shortcut'),
      localStorage.getItem('polka.referenceKey'),
    ]),
    ['', standard]
  )
  await host.evaluate((key) => window.trigger(key), standard)
  assert.deepEqual(await host.evaluate(() => [window.quickCount, window.referenceCount]), [0, 1])
  await button('Сбросить все', host).click()
  await button('Сбросить', host).click()
  await host.waitForFunction(() => localStorage.getItem('polka.referenceKey') === 'Alt+Shift+R')
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard, reference])
  await host.evaluate((key) => window.trigger(key), standard)
  assert.deepEqual(await host.evaluate(() => [window.quickCount, window.referenceCount]), [1, 1])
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
    await key('Digit1')
    await selectedTab(1)
    await key('Digit9')
    await selectedTab(2)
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
    assert.ok(await key('Digit1'))
    assert.ok(await view(1))
    await selectedTab(2)
    assert.ok(await key('KeyT', { isComposing: true }))
    assert.ok(!(await key('KeyT')))
    await picker.waitFor()
    await host.keyboard.press('Escape')
    await picker.waitFor({ state: 'hidden' })
    await find.press('Escape')
    await sticky.dblclick()
    const editor = host.getByLabel('Текст на доске')
    await editor.fill('Туман · ' + platform)
    assert.ok(await key('Digit1'))
    assert.ok(await view(1))
    await selectedTab(2)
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
  await host.unroute('**/api/rpc')
  // An old profile has no reference preference. A native check must run
  // before requesting the macOS binding, never overriding existing choices.
  const startDesktop = async (options = {}, saved = {}) => {
    await host.evaluate((saved) => {
      for (const name of ['polka.referenceKey', 'polka.shortcut', 'polka.shortcuts'])
        localStorage.removeItem(name)
      for (const [name, value] of Object.entries(saved)) localStorage.setItem(name, value)
    }, saved)
    await host.goto(db.base + '/?' + new URLSearchParams({ platform: 'MacIntel', ...options }))
    await button('Проверка', host).waitFor()
  }
  // An old explicit ⌘2 assignment still owns the keystroke. ⌘9 remains
  // available for the last tab and the strip only advertises that shortcut.
  await startDesktop({}, { 'polka.shortcuts': JSON.stringify({ list: 'Mod+Digit2' }) })
  await key('KeyT')
  await picker.getByRole('option', { name: 'Входящие', exact: true }).click()
  await selectedTab(2)
  assert.equal(await tab(2).getAttribute('aria-keyshortcuts'), 'Meta+9')
  await host.keyboard.press('Meta+1')
  await selectedTab(1)
  await host.keyboard.press('Meta+2')
  await selectedView('Список')
  await selectedTab(1)
  await host.keyboard.press('Alt+1')
  await selectedView('Полка')
  await host.keyboard.press('Meta+9')
  await selectedTab(2)
  await startDesktop()
  await host.keyboard.press('Meta+,')
  await button('Горячие клавиши', host).click()
  await row('reference', host).locator('kbd').waitFor()
  assert.equal(await button('Сбросить все', host).count(), 0)
  const command = host.getByRole('menuitem', { name: 'Окно референса', exact: true })
  const conflict = async (reason) => {
    const warning = host.locator('.warning').filter({ hasText: reason })
    await warning.waitFor()
    await button('Главное меню', host).click()
    assert.equal((await command.textContent()).includes('Shift'), false)
    await host.keyboard.press('Escape')
    await warning.click()
    const line = row('reference', host)
    await line.getByRole('alert').getByText(reason).waitFor()
    assert.equal(await line.locator('kbd').textContent(), 'Не назначено')
  }
  for (const [availability, reason] of [
    ['system', /занято в настройках macOS/],
    ['occupied', /занято другой программой/],
    ['error', /Не удалось проверить/],
    ['unknown', /Не удалось проверить/],
  ]) {
    await startDesktop({ availability })
    await conflict(reason)
    assert.deepEqual(await host.evaluate(() => [window.checks, window.attempts]), [[reference], [standard]])
    assert.equal(await host.evaluate(() => localStorage.getItem('polka.referenceKey')), null)
    await host.evaluate((key) => window.trigger(key), standard)
    assert.equal(await host.evaluate(() => window.quickCount), 1)
  }
  await host.evaluate(() => {
    window.availability = 'system'
  })
  await row('reference', host).locator('.shortcut-reset').click()
  await host
    .locator('.warning')
    .filter({ hasText: /занято в настройках macOS/ })
    .waitFor()
  await host.keyboard.press('Escape')
  await conflict(/занято в настройках macOS/)
  await host.evaluate(() => {
    window.availability = 'available'
  })
  await row('reference', host).locator('.shortcut-reset').click()
  await host.waitForFunction(() => window.registered().length === 2)
  await row('reference', host).getByRole('alert').waitFor({ state: 'hidden' })
  assert.equal(await row('reference', host).locator('kbd').textContent(), '⌥ + Shift + R')
  await row('reference', host)
    .getByRole('button', { name: 'Убрать сочетание · Окно референса' })
    .press('Enter')
  await host.waitForFunction(() => localStorage.getItem('polka.referenceKey') === '')
  await row('reference', host).locator('.shortcut-record:focus').waitFor()
  assert.equal(await row('reference', host).locator('kbd').textContent(), 'Не назначено')
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard])
  // The disabled preference must survive a restart, without probing or reserving a key.
  await host.reload()
  await button('Проверка', host).waitFor()
  await host.keyboard.press('Meta+,')
  await button('Горячие клавиши', host).click()
  await row('reference', host).getByText('Не назначено').waitFor()
  assert.deepEqual(await host.evaluate(() => [window.checks, window.registered()]), [[], [standard]])
  await host.evaluate(() => {
    window.availability = 'available'
  })
  await row('reference', host).locator('.shortcut-reset').click()
  await host.waitForFunction(() => window.registered().length === 2)
  await host.keyboard.press('Escape')
  await button('Главное меню', host).click()
  assert.match(await command.textContent(), /⌥ \+ Shift \+ R/)
  await startDesktop({}, { 'polka.shortcuts': JSON.stringify({ search: 'Alt+Shift+KeyR' }) })
  await conflict(/уже используется в Polka/)
  assert.match(await row('reference', host).getByRole('alert').textContent(), /Найти/)
  assert.deepEqual(await host.evaluate(() => [window.checks, window.attempts]), [[], [standard]])
  await startDesktop({}, { 'polka.shortcut': reference })
  await conflict(/уже используется в Polka/)
  assert.match(await row('reference', host).getByRole('alert').textContent(), /Быстрый ввод/)
  assert.deepEqual(await host.evaluate(() => [window.checks, window.attempts]), [[], [reference]])
  // The macOS plugin can map physical function keys only through F20.
  await startDesktop({}, { 'polka.referenceKey': 'F24' })
  await conflict(/F21–F24/)
  assert.deepEqual(await host.evaluate(() => [window.checks, window.attempts]), [[], [standard]])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.referenceKey')), 'F24')
  await record('quick', host)
  await host.evaluate(() => {
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'F21', code: 'F21' })
    )
  })
  await row('quick', host)
    .getByRole('alert')
    .getByText(/F21–F24/)
    .waitFor()
  await host.keyboard.press('Escape')
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard])
  await startDesktop({ platform: 'Win32' }, { 'polka.referenceKey': 'F24' })
  await host.waitForFunction(() => window.registered().includes('F24'))
  await startDesktop({ blocked: reference })
  await conflict(/Система не разрешила/)
  assert.deepEqual(await host.evaluate(() => [window.checks, window.attempts]), [
    [reference],
    [standard, reference],
  ])
  await set('reference', 'Alt+Shift+u', host)
  await host.waitForFunction(() => window.registered().includes('Alt+Shift+U'))
  await row('reference', host).getByRole('alert').waitFor({ state: 'hidden' })
  await host.evaluate(() => {
    window.availability = 'occupied'
  })
  // A shared registration can succeed without delivering any events on macOS.
  // Check a replacement first and keep the last working binding on refusal.
  await set('reference', 'Alt+Shift+y', host)
  await row('reference', host)
    .getByRole('alert')
    .getByText(/занято другой программой/)
    .waitFor()
  assert.deepEqual(await host.evaluate(() => window.checks), [reference, 'Alt+Shift+U', 'Alt+Shift+Y'])
  assert.deepEqual(await host.evaluate(() => window.attempts), [standard, reference, 'Alt+Shift+U'])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.referenceKey')), 'Alt+Shift+U')
  assert.equal(await row('reference', host).locator('kbd').textContent(), '⌥ + Shift + U')
  await button('Сбросить все', host).click()
  await button('Сбросить', host).click()
  await row('reference', host)
    .getByRole('alert')
    .getByText(/занято другой программой/)
    .waitFor()
  assert.equal(await row('reference', host).locator('kbd').textContent(), '⌥ + Shift + U')
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard, 'Alt+Shift+U'])
  await startDesktop({ availability: 'system' }, { 'polka.referenceKey': 'Alt+Shift+U' })
  await conflict(/занято в настройках macOS/)
  assert.deepEqual(await host.evaluate(() => [window.checks, window.attempts]), [['Alt+Shift+U'], [standard]])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.referenceKey')), 'Alt+Shift+U')
  await startDesktop({ blocked: 'Alt+Shift+U' }, { 'polka.referenceKey': 'Alt+Shift+U' })
  await conflict(/Система не разрешила/)
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.referenceKey')), 'Alt+Shift+U')
  await set('reference', 'Backspace', host)
  await host.waitForFunction(() => localStorage.getItem('polka.referenceKey') === '')
  await host.reload()
  await button('Проверка', host).waitFor()
  await host.keyboard.press('Meta+,')
  await button('Горячие клавиши', host).click()
  await row('reference', host).locator('.shortcut-record:not([aria-disabled])').waitFor()
  assert.deepEqual(await host.evaluate(() => [window.checks, window.attempts]), [[], [standard]])
  assert.equal(await row('reference', host).getByRole('alert').count(), 0)
  await startDesktop({ platform: 'Win32', availability: 'error' })
  await host.waitForFunction(() => window.registered().length === 2)
  assert.deepEqual(await host.evaluate(() => [window.checks, window.registered()]), [
    [],
    [standard, reference],
  ])
  // The OS can refuse a rollback if the previous key was taken while
  // preferences were being written. Never advertise that shortcut again.
  await host.keyboard.press('Control+,')
  await button('Горячие клавиши', host).click()
  await host.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'polka.referenceKey') {
        Storage.prototype.setItem = setItem
        window.blocked = 'Alt+Shift+R'
        throw new DOMException('Storage full', 'QuotaExceededError')
      }
      return setItem.call(this, key, value)
    }
  })
  await set('reference', 'Alt+Shift+u', host)
  await row('reference', host)
    .getByRole('alert')
    .getByText(/Не удалось сохранить/)
    .waitFor()
  assert.equal(await row('reference', host).locator('kbd').textContent(), 'Не назначено')
  await set('quick', 'Alt+Shift+s', host)
  await host.waitForFunction(() => localStorage.getItem('polka.shortcut') === 'Alt+Shift+S')
  assert.deepEqual(await host.evaluate(() => window.registered()), ['Alt+Shift+S'])
  assert.equal(await row('reference', host).locator('kbd').textContent(), 'Не назначено')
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
