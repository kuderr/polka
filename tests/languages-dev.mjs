// Exercise Vite's development module loader on the sign-in screen without a library.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'
import { launchBrowser } from './browser.mjs'
import { freePort, fresh } from './fixture.mjs'

const server = await createServer({
  cacheDir: await fresh(),
  server: { host: '127.0.0.1', port: await freePort(), strictPort: true, open: false, hmr: false },
})
let browser
try {
  await server.listen()
  browser = await launchBrowser()
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' })
  const picker = page.locator('.language-pref select')
  await page.goto(server.resolvedUrls.local[0], { timeout: 60000 })
  await picker.waitFor()
  assert.equal(await picker.inputValue(), 'auto')
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  for (const id of Object.keys(languages)) {
    await chooseLanguage(id, false)
    await picker.selectOption(id)
    // Spanish and Brazilian Portuguese share the same sign-in label.
    await page.locator('html[lang="' + id + '"]').waitFor({ timeout: 7500 })
    await page.getByRole('button', { name: tr('Войти'), exact: true }).waitFor({ timeout: 7500 })
    assert.equal(await picker.inputValue(), id)
  }
  console.log(
    'VITE LANGUAGES PASS ·',
    browser.browserType().name(),
    '· automatic English and all eight languages'
  )
} finally {
  await browser?.close()
  await server.close()
}
