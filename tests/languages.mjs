// Real browser language discovery and live window synchronization. A user's
// library content must not change when a different dictionary is chosen.
import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, result, start } from './fixture.mjs'
import { languages, chooseLanguage, tr } from '../src/i18n.ts'
import { setupPrompt } from '../src/mcp.ts'
import { languagePicker, selectLanguage } from './select-helpers.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const errors = []
const langCodes = Object.keys(languages)
const pageError = (e) => errors.push(e.message)
let id, page
const go = async (target, code) => target.locator('html[lang="' + code + '"]').waitFor()
const button = (label, root = page) => root.getByRole('button', { name: tr(label), exact: true })
async function fits(name) {
  const issues = await page.evaluate(() => {
    const elements = [
      document.documentElement,
      ...document.querySelectorAll(
        '.settings,.settings-page,.settings-nav button,.pref,.agent-connect,.agent-picker,.client-snippet,.prompt-code,.connection-code,.client-target,.gate,.shelf-selection,.capture,[role=dialog],[data-slot=context-menu-content],.quick-search'
      ),
    ].filter((el) => el.clientWidth > 0)
    return elements
      .filter((el) => el.scrollWidth > el.clientWidth + 2)
      .map((el) => [el.className || el.tagName, el.scrollWidth - el.clientWidth])
  })
  assert.deepEqual(issues, [], id + ' ' + name + ': ' + JSON.stringify(issues))
  if (id !== 'ru') {
    const copy = await page.evaluate(() =>
      [
        document.body.innerText,
        ...Array.from(document.querySelectorAll('[title],[placeholder],[aria-label]')).flatMap((el) => [
          el.title,
          el.placeholder,
          el.getAttribute('aria-label'),
        ]),
      ].join('\n')
    )
    assert.doesNotMatch(
      copy.replaceAll('Русский', '').replaceAll('Заметка U-42', ''),
      /[А-яЁё]/,
      id + ' ' + name + ' UI'
    )
  }
}
try {
  await db.rpc('previews', { done: false })
  await db.rpc('add', {
    items: [
      { title: 'Заметка U-42', body: 'Original data. No changes.' },
      { title: 'Sample 14', url: 'https://example.test/abc' },
    ],
  })
  const base = await db.rpc('state')
  for (const [index, code] of langCodes.entries()) {
    id = code
    await chooseLanguage(id, false)
    const context = await browser.newContext({
      locale: code === 'ru' ? 'ru-RU' : code,
      colorScheme: index % 2 === 0 ? 'light' : 'dark',
      reducedMotion: 'reduce',
      viewport: { width: 360, height: 800 },
    })
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copiedText = text
          },
        },
      })
    })
    page = await context.newPage()
    page.on('pageerror', pageError)
    page.setDefaultTimeout(7500)
    await page.goto(db.base)
    const picker = languagePicker(page)
    await picker.waitFor()
    await go(page, id)
    await button('Войти').waitFor()
    assert.equal(await picker.getAttribute('data-value'), 'auto')
    await fits('sign-in')
    await page.goto(await db.link())
    // A fragment change on an already-open sign-in page needs a document load.
    if (await page.locator('.gate').count()) await page.reload()
    await button('Заметка U-42').waitFor()
    await fits('shelf')
    await page.keyboard.press('ControlOrMeta+a')
    const toolbar = page.locator('.shelf-selection')
    await button('Скопировать как Markdown', toolbar).waitFor()
    await fits('selection')
    await page.locator('.material-body').first().click({ button: 'right' })
    const menu = page.locator('[data-slot=context-menu-content][data-state=open]')
    await menu.getByRole('menuitem', { name: tr('Скопировать как Markdown'), exact: true }).waitFor()
    await fits('context menu')
    const bounds = await menu.boundingBox()
    assert.ok(
      bounds.x >= 6 && bounds.x + bounds.width <= 354 && bounds.y >= 6 && bounds.y + bounds.height <= 794,
      code + ' · clipped group menu ' + JSON.stringify(bounds)
    )
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    await button('Снять выделение', toolbar).click()
    await page.keyboard.press('ControlOrMeta+k')
    await page.locator('.quick-search input').waitFor()
    await fits('search')
    await button('Закрыть поиск').click()
    await page.keyboard.press('Shift+n')
    const dialog = page.getByRole('dialog')
    await dialog.locator('textarea').waitFor()
    await fits('capture')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.keyboard.press('ControlOrMeta+,')
    await picker.waitFor()
    await fits('settings')
    for (const section of [
      'Горячие клавиши',
      'Библиотека',
      'Расширение',
      'Резервная копия',
      'Агенты · MCP',
    ]) {
      await button(section, dialog).click()
      await button('К настройкам', dialog).waitFor()
      if (section === 'Агенты · MCP') {
        await button('Скопировать промпт', dialog).click()
        const windows = await page.evaluate(() => /Win/.test(navigator.platform))
        assert.equal(
          await page.evaluate(() => window.copiedText),
          setupPrompt('codex', { command: 'polka-server', windows, readOnly: false })
        )
      }
      await fits(section)
      await button('К настройкам', dialog).click()
    }
    await page.setViewportSize({ width: 1280, height: 820 })
    await button('Основные', dialog).waitFor()
    await fits('desktop')
    await selectLanguage(page, id)
    await page.waitForFunction((code) => localStorage.getItem('polka.language') === code, id)
    await page.reload()
    await button('Заметка U-42').waitFor()
    await go(page, id)
    await page.keyboard.press('ControlOrMeta+,')
    await picker.waitFor()
    assert.equal(await picker.getAttribute('data-value'), id)
    const other = await context.newPage()
    other.on('pageerror', pageError)
    other.setDefaultTimeout(7500)
    await other.goto(db.base)
    await button('Заметка U-42', other).waitFor()
    await other.keyboard.press('Shift+n')
    await other.locator('.capture textarea').fill('Unfinished {notes} まだ…')
    const next = langCodes[(index + 1) % langCodes.length]
    await selectLanguage(page, next)
    await go(page, next)
    await go(other, next)
    await chooseLanguage(next, false)
    await button('Основные', dialog).waitFor()
    assert.equal(await other.locator('.capture textarea').inputValue(), 'Unfinished {notes} まだ…')
    await other.getByLabel(tr('Ссылки или заметка')).waitFor()
    await selectLanguage(page, 'auto')
    await go(page, id)
    await go(other, id)
    await other.close()
    await context.close()
    console.log(
      code +
        ' · automatic and manual, sign-in, shelf, selection, quick capture, all sections, MCP, reload and live sync'
    )
  }
  // Existing profiles keep the old UI until they choose their own preference.
  for (const [oldProfile, expected] of [
    [true, 'ru'],
    [false, 'en'],
  ]) {
    page = await browser.newPage({ locale: 'it-IT' })
    page.on('pageerror', pageError)
    if (oldProfile)
      await page.addInitScript(() => localStorage.setItem('polka.place', '{"type":"all","id":0}'))
    await page.goto(db.base)
    await languagePicker(page).waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), expected)
    const updated = oldProfile ? 'en' : 'ru'
    await selectLanguage(page, updated)
    await go(page, updated)
    await chooseLanguage(updated, false)
    await page.getByText(tr('Введи ключ из приложения или файла access.key'), { exact: true }).waitFor()
    await page.close()
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(await db.rpc('state'), base, 'Switching languages must not write to the library')
  console.log(
    'LANGUAGES PASS · ' + langCodes.length + ' languages, original content and open drafts preserved'
  )
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: path.join(result, 'translation-error-' + id + '.png') })
    console.log((await page.locator('body').innerText()).slice(0, 800))
  }
  throw error
} finally {
  await browser.close()
  await db.stop()
}
