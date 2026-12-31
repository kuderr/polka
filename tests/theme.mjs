import assert from 'node:assert/strict'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { selectLanguage } from './select-helpers.mjs'

const labels = { system: 'Системная', light: 'Светлая', dark: 'Тёмная' }
const picker = (page) => page.locator('.theme-picker')
const option = (page, mode, pressed) =>
  picker(page).getByRole('button', { name: tr(labels[mode]), exact: true, pressed })
async function openSettings(page) {
  await page.getByRole('button', { name: tr('Попробовать на примере Unreal Engine'), exact: true }).waitFor()
  await page.keyboard.press('ControlOrMeta+,')
  await picker(page).waitFor()
}

async function checkTheme(page, mode, scheme) {
  await option(page, mode, true).waitFor()
  await page.waitForFunction(
    (dark) => document.documentElement.classList.contains('dark') === dark,
    scheme === 'dark'
  )
  assert.equal(await picker(page).locator('button[aria-pressed=false]').count(), 2)
  assert.equal(await page.evaluate(() => localStorage.getItem('polka.theme') ?? 'system'), mode)
}

// Replace the bundled application with an empty module. The startup script
// must already have applied the saved choice while React is still absent.
async function beforeMount(context, os, expected) {
  const page = await context.newPage()
  try {
    await page.emulateMedia({ colorScheme: os })
    await page.route('**/assets/*.js', (route) =>
      route.fulfill({ contentType: 'application/javascript', body: '/* app delayed */' })
    )
    await page.goto(db.base)
    assert.equal(await page.locator('#root').evaluate((el) => el.childElementCount), 0)
    assert.equal(await page.locator('meta[name="color-scheme"]').getAttribute('content'), expected)
    assert.equal(
      await page.evaluate(() => document.documentElement.classList.contains('dark')),
      expected === 'dark'
    )
  } finally {
    await page.close()
  }
}

async function checkLabels(page, code) {
  await page.locator('html[lang="' + code + '"] .theme-picker').waitFor()
  await Promise.all(Object.keys(labels).map((mode) => option(page, mode).waitFor()))
  const { text, clipped } = await picker(page).evaluate(async (root) => {
    await document.fonts.ready
    const buttons = [...root.querySelectorAll('button')]
    const captions = [...root.querySelectorAll('button span')].filter((el) => el.textContent.trim())
    const clipped = [root, ...buttons, ...captions].filter((el) => {
      const box = el.getBoundingClientRect()
      return (
        !box.width ||
        !box.height ||
        box.left < -1 ||
        box.right > innerWidth + 1 ||
        (el.clientWidth && el.scrollWidth > el.clientWidth + 1) ||
        (el.clientHeight && el.scrollHeight > el.clientHeight + 1)
      )
    })
    return {
      text: buttons.map((b) => b.innerText.trim().replace(/\s+/g, ' ')),
      clipped: clipped.map((el) => el.innerText),
    }
  })
  assert.deepEqual(
    text.sort(),
    Object.values(labels)
      .map((key) => tr(key))
      .sort(),
    code + ' theme labels'
  )
  assert.deepEqual(clipped, [], code + ' clipped theme labels · ' + JSON.stringify(clipped))
}

const db = await start(await fresh())
let browser
try {
  browser = await launchBrowser()
  const context = await browser.newContext({
    locale: 'ru-RU',
    colorScheme: 'dark',
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  })
  context.setDefaultTimeout(7500)
  const errors = []
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)))
  const page = await context.newPage()
  await page.goto(db.url)
  await openSettings(page)
  await checkTheme(page, 'system', 'dark')

  const mobile = await context.newPage()
  await mobile.setViewportSize({ width: 320, height: 760 })
  await mobile.goto(db.base)
  await openSettings(mobile)
  const both = (mode, scheme) => Promise.all([page, mobile].map((p) => checkTheme(p, mode, scheme)))
  const system = (colorScheme) => Promise.all([page, mobile].map((p) => p.emulateMedia({ colorScheme })))

  await option(page, 'light').click()
  await both('light', 'light')
  await beforeMount(context, 'dark', 'light')
  await page.reload()
  await openSettings(page)
  await both('light', 'light')
  await system('light')
  await system('dark')
  await both('light', 'light')
  await option(mobile, 'dark').click()
  await both('dark', 'dark')
  await beforeMount(context, 'light', 'dark')
  await system('light')
  await both('dark', 'dark')
  await option(page, 'system').click()
  await both('system', 'light')
  await system('dark')
  await both('system', 'dark')

  // Change language in one window and measure the translated controls in the other.
  for (const code of Object.keys(languages)) {
    await chooseLanguage(code, false)
    await selectLanguage(page, code)
    await checkLabels(mobile, code)
  }
  assert.deepEqual(errors, [])
  console.log(
    'THEME PASS · first paint, system, light, dark, reload, two windows and eight languages at 320px'
  )
} finally {
  await browser?.close()
  await db.stop()
}
