// Only the isolated library server is real. Native commands and clipboard stay in this page.
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import pkg from '../package.json' with { type: 'json' }

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce', colorScheme: 'dark' })
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const exe = 'C:\\Программы\\Полка\\Polka.exe'
const modes = {
  web: {},
  win: { launcher: exe, tray: true },
  noTray: { launcher: exe, tray: false },
  old: { launcher: exe },
  missing: {},
  linux: { launcher: '/opt/polka/polka', tray: true },
  mac: { launcher: '/Applications/Polka.app/Contents/MacOS/polka', tray: true },
  remote: { launcher: 'D:\\' + 'Переносная'.repeat(10) + '\\Polka.exe', tray: true },
  remoteOffline: {},
}
try {
  await db.rpc('previews', { done: false })
  await page.addInitScript(
    ({ base, key, modes }) => {
      const mode = new URLSearchParams(location.search).get('mode') || 'web'
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
      if (mode === 'web' || mode.startsWith('remote')) {
        localStorage.setItem(
          'polka.remote',
          JSON.stringify({ base, key, root: '/server/data', launcher: '/server/polka', tray: true })
        )
      } else localStorage.removeItem('polka.remote')
      if (mode === 'web') return
      window.isTauri = true
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => {},
        invoke: async (name, args) => {
          if (name === 'bootstrap') {
            if (mode === 'remoteOffline') throw Error('Local launcher unavailable')
            return { base, key, root: '/local/library', ...modes[mode] }
          }
          if (name === 'plugin:clipboard-manager|write_text') window.copied = args.text
          if (name === 'sync_folder') return { state: 'off' }
          if (name === 'reference_shortcut') return 'available'
          if (name === 'set_language' || name.startsWith('plugin:')) return 1
          throw Error('Unexpected native call ' + name)
        },
      }
    },
    { base: db.base, key: db.key, modes }
  )
  const dialog = page.getByRole('dialog')
  const copy = dialog.getByRole('button', { name: 'Скопировать путь', exact: true })
  for (const [mode, { launcher }] of Object.entries(modes)) {
    await page.setViewportSize({ width: mode === 'remote' ? 320 : 1280, height: 900 })
    await page.goto(mode === 'web' ? db.url : db.base + '/?mode=' + mode)
    await page.getByRole('button', { name: 'Попробовать на примере Unreal Engine' }).waitFor()
    await page.keyboard.press('ControlOrMeta+,')
    await dialog.waitFor()
    if (launcher) await dialog.getByText(launcher, { exact: true }).waitFor()
    assert.equal(await dialog.getByText('Polka ' + pkg.version, { exact: true }).count(), 1, mode)
    assert.equal(await copy.count(), launcher ? 1 : 0, mode)
    const text = await dialog.innerText()
    assert.equal(text.includes('Крестик сворачивает Polka в трей.'), ['win', 'remote'].includes(mode), mode)
    for (const hidden of ['/server/polka', '/local/library', db.key]) assert.ok(!text.includes(hidden), mode)
    const overflow = await dialog
      .locator('.settings,.settings-page,.settings p.muted')
      .evaluateAll((els) => els.some((el) => el.scrollWidth > el.clientWidth + 1))
    assert.equal(overflow, false, mode)
    if (launcher) {
      assert.match(text, /Запущенное приложение/)
      await copy.click()
      await page.waitForFunction(() => window.copied)
      assert.equal(await page.evaluate(() => window.copied), launcher, mode)
    }
    if (mode === 'remote') {
      await dialog.getByRole('button', { name: 'Библиотека', exact: true }).click()
      await dialog.getByText(db.base, { exact: true }).waitFor()
      assert.doesNotMatch(await dialog.innerText(), /\/server\//)
    }
  }
  assert.deepEqual(errors, [])
  console.log('Running app: exact version, local executable, tray availability and narrow layout OK')
} finally {
  await browser.close()
  await db.stop()
}
