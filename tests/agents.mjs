import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import path from 'node:path'
import { checkPrompt, clients, connectionFor, setupPrompt } from '../src/mcp.ts'
import { fresh, result, start } from './fixture.mjs'

const db = await start(await fresh())
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1280, height: 806 },
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const dialog = page.getByRole('dialog')
const button = (name, root = dialog) => root.getByRole('button', { name, exact: true })
const shot = async (name) => page.screenshot({ path: path.join(result, 'agent-' + name + '.png') })
const limited = dialog.getByRole('switch', { name: 'Подключить только для чтения' })
const code = dialog.locator('.connection-code')
const clipboard = () => page.evaluate(() => window.copiedText)
// Do not change the computer clipboard, including on an interactive machine.
await page.addInitScript(() => {
  window.copiedText = ''
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        if (window.refuseCopy) throw new DOMException('Permission denied', 'NotAllowedError')
        window.copiedText = text
      },
    },
  })
})
async function fits() {
  const overflow = await page.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll(
        '.settings, .settings-page, .agent-connect, .client-choices button, .client-actions button, .agent-choice button, .connection-code, .client-target'
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className || el.tagName)
  )
  assert.deepEqual(overflow, [])
}
try {
  await db.rpc('previews', { done: false })
  const rev = (await db.rpc('state')).rev
  await page.goto(db.url)
  await button('Попробовать на примере Unreal Engine', page).waitFor()
  await page.keyboard.press('Control+,')
  await button('Агенты · MCP').click()
  const windows = await page.evaluate(() => /Win/.test(navigator.platform))
  await code.waitFor()
  await shot('desktop')
  assert.equal(await dialog.locator('.client-choices > button').count(), Object.keys(clients).length)
  for (const readOnly of [false, true]) {
    if (readOnly) await limited.click()
    for (const [client, label] of Object.entries(clients)) {
      const b = button(label)
      await b.focus()
      await page.keyboard.press('Enter')
      assert.equal(await b.getAttribute('aria-pressed'), 'true')
      const expected = connectionFor(client, { command: 'polka-server', windows, readOnly })
      assert.equal(await code.textContent(), expected.text)
      assert.ok(!expected.text.includes(db.key) && !expected.text.includes(db.clip))
      await button(expected.kind === 'command' ? 'Скопировать команду' : 'Скопировать JSON').click()
      assert.equal(await clipboard(), expected.text)
      await button('Скопировать промпт').click()
      const prompt = await clipboard()
      assert.equal(prompt, setupPrompt(client, { command: 'polka-server', windows, readOnly }))
      assert.ok(prompt.includes(expected.text) && prompt.includes('library_overview'))
      assert.ok(!prompt.includes(db.key) && !prompt.includes(db.clip))
      assert.equal(prompt.includes('--read-only'), readOnly)
      await fits()
    }
  }
  await page.evaluate(() => {
    window.refuseCopy = true
  })
  await button('Скопировать промпт').click()
  const field = page.getByRole('textbox', { name: 'Скопируй выделенный текст' })
  await field.waitFor()
  assert.equal(
    await field.inputValue(),
    setupPrompt('json', { command: 'polka-server', windows, readOnly: true })
  )
  await page.waitForFunction(
    () =>
      document.activeElement?.selectionEnd === document.activeElement?.value?.length &&
      document.activeElement?.selectionStart === 0
  )
  await page.keyboard.press('Escape')
  await field.waitFor({ state: 'hidden' })
  await page.evaluate(() => {
    window.refuseCopy = false
  })
  await button('Запрос для проверки').click()
  assert.equal(await clipboard(), checkPrompt())
  assert.equal((await db.rpc('state')).rev, rev)
  await button('Claude Code').click()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+,')
  await button('Агенты · MCP').click()
  await code.waitFor()
  assert.equal(await limited.getAttribute('aria-checked'), 'true')
  assert.ok((await code.textContent()).includes('claude mcp add'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 8500 })
  await shot('claude')
  for (const w of [360, 390, 415, 417, 456, 540, 680, 681, 740, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 760 })
    await page.waitForTimeout(100)
    await code.waitFor()
    for (const name of ['Claude Desktop', 'VS Code', 'Claude Code']) {
      await button(name).click()
      await fits()
    }
    if (w === 360) {
      await dialog.locator('.settings').evaluate((el) => (el.scrollTop = 0))
      await shot('mobile')
      await button('К настройкам').click()
      await button('Агенты · MCP').click()
      await code.waitFor()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'AGENTS UI PASS · 9 presets, two modes, check prompt, keyboard, saved choice, no writes, 11 widths, both themes'
  )
} catch (error) {
  await shot('error')
  throw error
} finally {
  await browser.close()
  await db.stop()
}
