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
const picker = dialog.locator('.agent-picker')
const option = (name) => page.getByRole('option', { name, exact: true })
async function select(name) {
  await picker.click()
  await option(name).click()
  await page.getByRole('listbox').waitFor({ state: 'hidden' })
  assert.equal(await picker.textContent(), name)
}
const code = dialog.locator('.connection-code')
const owner = dialog.getByRole('combobox', { name: 'Доступ к библиотеке', exact: true })
const clientAccess = dialog.getByRole('combobox', { name: 'Права подключения', exact: true })
async function setOwner(mode) {
  await owner.selectOption(String(mode))
  await page.waitForFunction((mode) => {
    const field = document.querySelector('.agent-connect select')
    return field && !field.disabled && field.value === String(mode)
  }, mode)
  assert.equal((await db.rpc('state')).agentMode, mode)
}
const clipboard = () => page.evaluate(() => window.copiedText)
// Do not change the computer clipboard, including on an interactive machine.
await page.addInitScript(() => {
  window.copiedText = ''
  localStorage.setItem('polka.mcp.client.read', '1')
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
        '.settings, .settings-page, .agent-connect, .agent-connect label, .agent-picker, .client-snippet, .prompt-code, .connection-code, .client-target'
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className || el.tagName)
  )
  assert.deepEqual(overflow, [])
  const heights = await dialog
    .locator('.agent-connect select')
    .evaluateAll((fields) => fields.map((el) => el.getBoundingClientRect().height))
  const minimum = page.viewportSize().width <= 680 ? 42 : 38
  assert.ok(heights.length === 2 && heights.every((height) => height >= minimum), String(heights))
}
try {
  await db.rpc('previews', { done: false })
  const rev = (await db.rpc('state')).rev
  await page.goto(db.url)
  await button('Попробовать на примере Unreal Engine', page).waitFor()
  await page.keyboard.press('ControlOrMeta+,')
  await button('Агенты · MCP').click()
  const windows = await page.evaluate(() => /Win/.test(navigator.platform))
  await code.waitFor()
  await shot('desktop')
  assert.equal(await dialog.getByRole('switch').count(), 0)
  assert.equal(await dialog.locator('.client-snippet .snippet-copy').count(), 2)
  assert.equal(await picker.locator('.agent-icon').count(), 1)
  await picker.focus()
  await page.keyboard.press('Enter')
  await option('Codex').waitFor()
  assert.equal(await page.locator('.agent-option .agent-icon').count(), Object.keys(clients).length)
  assert.notEqual(
    await page.getByRole('listbox').evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgba(0, 0, 0, 0)'
  )
  await shot('picker')
  // Radix moves focus in a later task. Assert that the selected option really
  // changed before pressing Enter, including on a busy WebKit worker.
  await page.locator('.agent-option:focus').filter({ hasText: 'Codex' }).waitFor()
  await page.keyboard.press('ArrowDown')
  await page.locator('.agent-option:focus').filter({ hasText: 'Claude Code' }).waitFor()
  await page.keyboard.press('Enter')
  await page.getByRole('listbox').waitFor({ state: 'hidden' })
  assert.equal(await picker.textContent(), 'Claude Code')
  const config = { command: 'polka-server', windows, readOnly: false }
  for (const [client, label] of Object.entries(clients)) {
    await select(label)
    const expected = connectionFor(client, config)
    assert.equal(await code.textContent(), expected.text)
    if (expected.kind === 'command')
      assert.equal(await dialog.locator('.client-target span').first().textContent(), 'Пример команды')
    assert.ok(!expected.text.includes(db.key) && !expected.text.includes(db.clip))
    await button(expected.kind === 'command' ? 'Скопировать команду' : 'Скопировать JSON').click()
    assert.equal(await clipboard(), expected.text)
    await button('Скопировать промпт').click()
    const prompt = await clipboard()
    assert.equal(prompt, setupPrompt(client, config))
    assert.equal(await dialog.locator('.prompt-code').textContent(), prompt)
    assert.ok(prompt.includes(expected.text) && prompt.endsWith(checkPrompt()))
    assert.ok(!prompt.includes(db.key) && !prompt.includes(db.clip))
    const panel = await dialog.locator('.agent-connect').innerText()
    assert.doesNotMatch(panel, /--read-only|powershell|POLKA_DATA|\benv\b|укажи путь|профил/i)
    assert.ok(!panel.includes(db.base) && !panel.includes(db.root))
    assert.match(panel, /агенту на компьютере с библиотекой/)
    await fits()
  }
  await page.evaluate(() => {
    window.refuseCopy = true
  })
  await button('Скопировать промпт').click()
  const field = page.getByRole('textbox', { name: 'Скопируй выделенный текст' })
  await field.waitFor()
  assert.equal(await field.inputValue(), setupPrompt('json', config))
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
  assert.equal((await db.rpc('state')).rev, rev)
  // Changing the command does not change library access. A privileged
  // recipe is never inherited by a different client or persisted on reopen.
  assert.equal(await owner.inputValue(), '2')
  assert.equal(await clientAccess.locator('option').count(), 2)
  await clientAccess.selectOption('1')
  assert.deepEqual(JSON.parse(await code.textContent()).mcpServers.polka.args, ['--mcp', '--access', 'read'])
  assert.equal((await db.rpc('state')).rev, rev)
  await setOwner(4)
  await clientAccess.selectOption('4')
  assert.deepEqual(JSON.parse(await code.textContent()).mcpServers.polka.args, ['--mcp', '--access', 'full'])
  await button('Скопировать промпт').click()
  assert.equal(await clipboard(), setupPrompt('json', { ...config, access: 'full' }))
  await select('Claude Code')
  assert.equal(await clientAccess.inputValue(), '2')
  assert.ok(!(await code.textContent()).includes('--access'))
  await clientAccess.selectOption('3')
  assert.ok((await code.textContent()).endsWith('--mcp --access read_write'))
  assert.equal((await db.rpc('state')).agentMode, 4)
  await setOwner(1)
  assert.equal(await clientAccess.locator('option').count(), 1)
  assert.ok((await code.textContent()).endsWith('--mcp --access read'))
  await setOwner(0)
  assert.equal(await clientAccess.isDisabled(), true)
  await setOwner(2)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.keyboard.press('ControlOrMeta+,')
  await button('Агенты · MCP').click()
  await code.waitFor()
  assert.equal(await picker.textContent(), 'Claude Code')
  assert.ok((await code.textContent()).includes('claude mcp add'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 8500 })
  await shot('claude')
  for (const w of [320, 360, 390, 415, 417, 456, 540, 680, 681, 740, 1024, 1440]) {
    await page.setViewportSize({ width: w, height: 760 })
    await page.waitForTimeout(100)
    await code.waitFor()
    for (const name of ['Claude Desktop', 'VS Code', 'Claude Code']) {
      await select(name)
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
    'AGENTS UI PASS · 9 presets, command and prompt copy, keyboard, saved choice, owner and client limits, 12 widths, both themes'
  )
} catch (error) {
  await shot('error')
  throw error
} finally {
  await browser.close()
  await db.stop()
}
