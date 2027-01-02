// Render the browser sign-in and the two desktop settings screens for the server guide.
// Run with --all --site to refresh the published illustrations.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'

const codes =
  process.env.POLKA_SHOWCASE_LOCALE?.split(',') ??
  (process.argv.includes('--all') ? Object.keys(languages) : ['ru'])
const browser = await launchBrowser()
try {
  for (const code of codes) await showcase(code)
} finally {
  await browser.close()
}

async function showcase(code) {
  await chooseLanguage(code, false)
  const page = await browser.newPage({
    locale: code,
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  })
  const db = await start(await fresh())
  const errors = []
  page.on('pageerror', (err) => errors.push(err.name))
  page.setDefaultTimeout(7500)
  const button = (key, parent = page) => parent.getByRole('button', { name: tr(key), exact: true })
  const shots = {}
  async function shot(name) {
    await page.mouse.move(715, 48)
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.locator('html.dark').getAttribute('lang'), code)
    assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute('content'), 'dark')
    const text = await page.locator('body').innerText()
    for (const secret of [db.key, db.clip, db.root, db.base]) assert.ok(!text.includes(secret))
    assert.doesNotMatch(text, /[A-Z]:\\Users\\(?!Demo\\)|#(?:pass|clip|key)=/i)
    assert.deepEqual(errors, [])
    shots[name] = await page.screenshot({ animations: 'disabled', caret: 'hide' })
  }
  try {
    await db.rpc('previews', { done: false })
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === db.base ? route.continue() : route.abort()
    )
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
    })
    // The browser visits the bare origin without a one-time sign-in link.
    await page.goto(db.base)
    const input = page.getByLabel(tr('Ключ доступа'), { exact: true })
    await input.waitFor()
    assert.equal(await input.inputValue(), '')
    assert.ok(await button('Войти').isDisabled())
    await shot('login')

    // Only the isolated server is real. Native commands never reach the host.
    const root = 'C:\\Users\\Demo\\AppData\\Local\\Polka\\Library'
    const files = root + '\\files'
    await page.addInitScript(
      (conn) => {
        window.isTauri = true
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
          transformCallback: () => 1,
          unregisterCallback: () => {},
          invoke: async (name) => {
            if (name === 'bootstrap') return conn
            if (name === 'sync_folder') return { state: 'off' }
            if (name === 'reference_shortcut') return 'available'
            if (name === 'set_language' || name.startsWith('plugin:')) return 1
            throw Error('Unexpected native call ' + name)
          },
        }
      },
      { base: db.base, key: db.key, root, files, launcher: 'C:\\Apps\\Polka\\Polka.exe' }
    )
    await page.reload()
    await button('Попробовать на примере Unreal Engine').click()
    await button('Освещение с Lumen').waitFor({ timeout: 45000 })
    await page.waitForFunction(
      () => [...document.querySelectorAll('.preview img')].filter((img) => img.naturalWidth).length === 5
    )
    await page.keyboard.press('ControlOrMeta+,')
    const dialog = page.getByRole('dialog')
    await button('Библиотека', dialog).click()
    await dialog.getByText(files, { exact: true }).waitFor()
    await button('Выбрать папку', dialog).waitFor()
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 8500 })
    const connect = button('Подключиться к другой библиотеке', dialog)
    await connect.scrollIntoViewIfNeeded()
    for (const control of [button('Открыть сайт', dialog), button('Ключ входа', dialog), connect]) {
      const box = await control.boundingBox()
      assert.ok(box && box.y >= 67 && box.y + box.height <= 900)
    }
    await shot('library')

    await connect.click()
    const address = dialog.getByLabel(tr('Адрес сервера'), { exact: true })
    await address.waitFor()
    assert.equal(await address.inputValue(), '')
    assert.equal(await dialog.getByPlaceholder(tr('Ключ входа'), { exact: true }).inputValue(), '')
    assert.ok(await button('Подключить', dialog).isDisabled())
    await shot('connect')
    if (process.argv.includes('--site')) {
      const folder = path.join(dir, 'site/media', code === 'ru' ? '' : code.toLowerCase())
      for (const [name, image] of Object.entries(shots))
        await writeFile(path.join(folder, name + '.png'), image)
    }
    console.log(code, 'SERVER SHOWCASE PASS ·', Object.keys(shots).join(', '))
  } finally {
    await page.close()
    await db.stop()
  }
}
