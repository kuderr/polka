// All native commands, including the browser opener and file picker, stay inside the test page.
import assert from 'node:assert/strict'
import pkg from '../package.json' with { type: 'json' }
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const current = pkg.version
const next = (version) => version.replace(/\d+$/, (patch) => String(Number(patch) + 1))
const release = next(current)
const day = 24 * 60 * 60 * 1000
const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    viewport: { width: 1280, height: 900 },
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.context().route(
    (url) => url.origin !== db.base,
    (route) => {
      // Local browser integrations may inject a script. Block every external URL,
      // and flag any navigation or data request from this workflow.
      if (['document', 'fetch', 'xhr'].includes(route.request().resourceType()))
        errors.push('Request outside the isolated server')
      return route.abort()
    }
  )
  await page.addInitScript((key) => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    localStorage.setItem('polka.sidebar', '1')
    const now = Date.now
    const mock = (window.mock = {
      checks: 0,
      downloads: [],
      links: [],
      events: {},
      release: null,
      offset: 0,
      switches: 0,
      canSwitch: true,
      installs: [],
      install: false,
    })
    Date.now = () => now() + mock.offset
    const reply = (value) => {
      if (value === 'reject') throw Error('Private native diagnostics')
      if (
        typeof value === 'string' &&
        [
          'file_exists',
          'library_folder',
          'no_download',
          'verification_failed',
          'verified_launch_failed',
          'busy',
          'unavailable',
        ].includes(value)
      )
        throw value
      if (value === 'pending')
        return new Promise((resolve) => {
          mock.finish = resolve
        })
      return value
    }
    const params = new URLSearchParams(location.search)
    const linux = params.has('linux')
    const mac = params.has('mac')
    Object.defineProperty(navigator, 'platform', {
      value: linux ? 'Linux x86_64' : mac ? 'MacIntel' : 'Win32',
    })
    window.isTauri = params.has('desktop') || params.has('capture')
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: params.has('capture') ? 'capture' : 'main' } },
      transformCallback: (handler) => handler,
      unregisterCallback: () => {},
      invoke: async (name, args) => {
        if (name === 'bootstrap')
          return {
            base: location.origin,
            key,
            launcher: linux
              ? '/opt/polka/polka'
              : mac
                ? '/Applications/Polka.app/Contents/MacOS/polka'
                : 'C:\\Apps\\Polka.exe',
            tray: true,
          }
        if (name === 'check_update') {
          mock.checks++
          return reply(mock.release)
        }
        if (name === 'download_update') {
          mock.downloads.push(args)
          return reply(mock.download)
        }
        if (name === 'can_switch') {
          mock.switches++
          return reply(mock.canSwitch)
        }
        if (name === 'install_update') {
          mock.installs.push(args)
          return reply(mock.install)
        }
        if (name === 'plugin:opener|open_url') return mock.links.push(args.url)
        if (name === 'plugin:event|listen') mock.events[args.event] = args.handler
        if (name === 'sync_folder') return { state: 'off' }
        if (name === 'reference_shortcut') return 'available'
        if (name === 'set_language' || name.startsWith('plugin:')) return 1
        throw Error('Unexpected native call ' + name)
      },
    }
  }, db.key)

  const desktop = db.base + '/?desktop'
  async function ready() {
    await page.getByRole('button', { name: 'Попробовать на примере Unreal Engine' }).waitFor()
    // Let native listeners finish loading before a reload cancels their dynamic import.
    await page.waitForFunction(() => !window.isTauri || !!window.mock.events['polka-refresh'])
  }
  const settings = page.locator('.preferences')
  const panel = settings.locator('.updates')
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const check = button('Проверить')
  const download = button('Скачать…')
  const install = button('Установить и выйти')
  const installs = () => page.evaluate(() => window.mock.installs)
  const daily = panel.getByRole('switch', { name: 'Проверять раз в день' })
  const dot = page.locator('.drawer-bottom .update-dot')
  const checks = () => page.evaluate(() => window.mock.checks)
  const persisted = (version) =>
    page.waitForFunction(
      (expected) =>
        (JSON.parse(localStorage.getItem('polka.updates') || '{}').available ?? null) === expected,
      version ?? null
    )
  const seed = (data) =>
    page.evaluate((data) => localStorage.setItem('polka.updates', JSON.stringify(data)), data)
  const mock = (values) =>
    page.evaluate((values) => {
      Object.assign(window.mock, values)
    }, values)
  async function openSettings() {
    await ready()
    // The test platform is injected, independent of the Playwright host.
    const modifier = (await page.evaluate(() => navigator.platform === 'MacIntel')) ? 'Meta' : 'Control'
    await page.keyboard.press(modifier + '+,')
    await settings.waitFor()
  }
  async function checkFooter(hasVersion) {
    const footer = settings.locator('.settings-side .pref')
    assert.equal(await footer.locator(':scope > span').count(), hasVersion ? 1 : 0)
    const inset = await footer.evaluate(
      (el) => el.firstElementChild.getBoundingClientRect().top - el.getBoundingClientRect().top
    )
    assert.ok(inset >= 12, 'Leave space below the divider before the version or the quit button')
  }
  async function advance(offset) {
    await page.evaluate((offset) => {
      window.mock.offset += offset
      window.dispatchEvent(new Event('focus'))
    }, offset)
  }

  // Even an opted-in profile cannot initiate an update in the browser or quick capture.
  await page.goto(db.url)
  await ready()
  await seed({ current, daily: true, available: release })
  await page.reload()
  await openSettings()
  await checkFooter(true)
  assert.equal(await panel.count(), 0)
  assert.equal(await dot.count(), 0)
  assert.equal(await checks(), 0)
  await page.goto(db.base + '/?capture=1')
  await page.getByLabel('Ссылки или заметка').waitFor()
  await page.waitForFunction(() => !!window.mock.events['polka-focus'])
  assert.equal(await checks(), 0)
  await seed({})

  await page.goto(desktop)
  await openSettings()
  await settings.getByText('Polka ' + current, { exact: true }).waitFor()
  await checkFooter(false)
  assert.equal(await daily.getAttribute('aria-checked'), 'false')
  assert.equal(await checks(), 0)
  await check.click()
  await panel.getByText('Установлена последняя версия').waitFor()
  assert.equal(await checks(), 1)
  await mock({ release: '9.9.9/path' })
  await check.click()
  await panel.getByText(/Не удалось проверить обновления/).waitFor()
  assert.equal(await download.count(), 0)
  await mock({ release: 'pending' })
  await check.press('Enter')
  assert.ok(await button('Проверяю…').isDisabled())
  await page.evaluate((version) => window.mock.finish(version), release)
  await panel.getByText('Доступна Polka ' + release).waitFor()
  await dot.waitFor()
  await persisted(release)
  assert.equal(await install.count(), 0)
  assert.deepEqual(await page.evaluate(() => window.mock.downloads), [])
  await button('Что нового').click()
  await page.waitForFunction(() => window.mock.links.length)
  assert.deepEqual(await page.evaluate(() => window.mock.links), [
    'https://github.com/kuderr/polka/releases/tag/v' + release,
  ])

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 740 })
  await page.locator('.update-menu').waitFor()
  await mock({ download: false })
  await download.click()
  assert.equal(await panel.locator('.update-status').count(), 0)
  assert.equal(await install.count(), 0)
  for (const [result, message] of [
    ['reject', /Не удалось скачать или проверить/],
    ['file_exists', /Файл уже есть в этой папке/],
    ['library_folder', /Выбери папку за пределами библиотеки Polka/],
  ]) {
    await mock({ download: result })
    await download.click()
    await panel.getByText(message).waitFor()
    assert.equal(await install.count(), 0)
  }
  assert.doesNotMatch(await settings.innerText(), /Private native diagnostics/)
  await mock({ download: true })
  await download.click()
  await panel.getByText('Файл скачан и проверен.').waitFor()
  assert.deepEqual(await page.evaluate(() => window.mock.downloads), Array(5).fill({ version: release }))
  await install.waitFor()
  assert.deepEqual(await installs(), [])
  assert.equal(await panel.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false)
  // An unfinished edit blocks even the native preflight. Quick capture blocks the installer itself.
  const blocked = panel.getByText('Заверши редактирование и быстрый ввод, затем повтори.')
  await page.evaluate(() => document.body.classList.add('item-dragging'))
  await install.click()
  await blocked.waitFor()
  assert.equal(await page.evaluate(() => window.mock.switches), 0)
  await page.evaluate(() => document.body.classList.remove('item-dragging'))
  await mock({ canSwitch: false })
  await install.click()
  await blocked.waitFor()
  assert.equal(await page.evaluate(() => window.mock.switches), 1)
  assert.deepEqual(await installs(), [])

  // A real unsaved draft started during the bridge call survives the reply.
  await mock({ canSwitch: 'pending' })
  await install.click()
  await page.waitForFunction(() => window.mock.switches === 2)
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+n')
  const draft = page.getByLabel('Ссылки или заметка')
  await draft.fill('Черновик во время проверки')
  await page.evaluate(() => window.mock.finish(true))
  assert.equal(await draft.inputValue(), 'Черновик во время проверки')
  assert.deepEqual(await installs(), [])
  await draft.fill('')
  await page.keyboard.press('Escape')
  await draft.waitFor({ state: 'hidden' })
  await openSettings()
  await blocked.waitFor()

  // No edit may begin between the last check and the native confirmation.
  await mock({ canSwitch: true, install: 'pending' })
  await install.click()
  const verifying = page.getByRole('dialog', { name: 'Проверяю…' })
  await verifying.waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+n')
  assert.ok(await verifying.isVisible())
  assert.equal(await draft.count(), 0)
  // Cancelling native confirmation keeps the file available for a verified retry.
  await page.evaluate(() => window.mock.finish(false))
  await verifying.waitFor({ state: 'hidden' })
  await blocked.waitFor({ state: 'hidden' })
  assert.deepEqual(await installs(), [{ version: release }])
  assert.equal(await panel.locator('.text-destructive').count(), 0)
  for (const result of ['busy', 'unavailable']) {
    await mock({ install: result })
    await install.click()
    await blocked.waitFor()
    assert.ok(await install.isEnabled())
  }
  // Never advise the user to run an unverified, altered or stale installer.
  for (const result of ['verification_failed', 'no_download', 'reject']) {
    await mock({ install: result })
    await install.click()
    await panel.getByText(/Не удалось проверить файл повторно/).waitFor()
    assert.equal(await install.count(), 0)
    assert.doesNotMatch(
      await settings.innerText(),
      /вручную|Файл скачан и проверен|Private native diagnostics/
    )
    await download.click()
    await install.waitFor()
  }
  // Only an OS launch error after a fresh checksum permits a manual fallback.
  await mock({ install: 'verified_launch_failed' })
  await install.click()
  await panel.getByText('Не удалось запустить установщик. Открой скачанный файл вручную.').waitFor()
  await panel.getByText(/Перед установкой сохрани изменения/).waitFor()
  assert.doesNotMatch(await settings.innerText(), /Private native diagnostics/)
  await mock({ install: true })
  await install.click()
  assert.deepEqual(await installs(), Array(8).fill({ version: release }))

  // Neither a new offer nor a reload may reuse a previous downloaded file.
  await mock({ release: next(release) })
  await check.click()
  await persisted(next(release))
  assert.equal(await install.count(), 0)
  await download.click()
  await install.waitFor()
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.reload()
  await ready()
  await dot.waitFor()
  assert.equal(await checks(), 0)
  await openSettings()
  assert.equal(await install.count(), 0)
  await check.click()
  await panel.getByText('Установлена последняя версия').waitFor()
  assert.equal(await dot.count(), 0)
  await persisted()

  // A fresh manual check also counts toward the daily limit. The tray can hide a still-visible DOM.
  await daily.click()
  await page.evaluate(() => window.mock.events['polka-pause']())
  await advance(day + 1000)
  assert.equal(await checks(), 1)
  await mock({ release: 'reject' })
  await page.evaluate(() => window.mock.events['polka-refresh']())
  await panel.getByText(/Не удалось проверить обновления/).waitFor()
  await advance(1000)
  assert.equal(await checks(), 2)
  await mock({ release })
  await advance(day)
  await dot.waitFor()
  assert.equal(await checks(), 3)
  await daily.click()
  await advance(day)
  assert.equal(await checks(), 3)

  // Reset stale releases on upgrade and recover after the machine clock moved backwards.
  await seed({ current: '0.0.0', daily: false, available: release })
  await page.reload()
  await ready()
  assert.equal(await dot.count(), 0)
  await persisted()
  await seed({ current, daily: true, checked: Date.now() + day })
  await page.reload()
  await ready()
  assert.equal(await checks(), 1)
  await page.reload()
  await ready()
  assert.equal(await checks(), 0)
  await seed({ current, daily: false, available: release })
  for (const platform of ['linux', 'mac']) {
    await page.goto(desktop + '&' + platform)
    await openSettings()
    await mock({ download: true })
    await download.click()
    await panel.getByText('Файл скачан и проверен.').waitFor()
    assert.equal(await install.count(), 0)
    assert.deepEqual(await installs(), [])
  }
  assert.deepEqual(errors, [])
  console.log(
    'UPDATES PASS · opt-in, tray, daily limit, clock rollback, cache, release link, mocked downloads and Windows install'
  )
} finally {
  await browser?.close()
  await db.stop()
}
