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
  assert.equal(await row('reference').count(), 0)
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
      const params = new URLSearchParams(location.search)
      if (params.has('platform'))
        Object.defineProperty(navigator, 'platform', { value: params.get('platform') })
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
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        invoke: async (command, args) => {
          if (command === 'bootstrap') return { base, key }
          if (command === 'set_language') return
          if (command === 'quick') return ++window.quickCount
          if (command === 'reference') return ++window.referenceCount
          if (command === 'reference_shortcut') {
            window.checks.push(args?.key)
            if (window.availability === 'error') throw Error('Could not inspect keys')
            return window.availability
          }
          if (command === 'plugin:event|listen') return 1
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
  await host.keyboard.press('ControlOrMeta+,')
  await button('Горячие клавиши', host).click()
  const standard = 'CommandOrControl+Shift+Space'
  const reference = 'Alt+Shift+R'
  await host.waitForFunction(() => window.registered().length === 2)
  assert.deepEqual(await host.evaluate(() => window.registered()), [standard, reference])
  assert.equal(await host.evaluate(() => localStorage.getItem('polka.referenceKey')), null)
  assert.match(await row('reference', host).locator('kbd').textContent(), /Shift \+ R/)
  assert.equal(await button('Сбросить все', host).count(), 0)
  await set('reference', 'Backspace', host)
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
  // Pressing a registered OS chord while recording should report a conflict
  // in the recorder, without opening the quick capture window.
  await record('add', host)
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
